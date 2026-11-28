import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { HighlightStyle, bracketMatching, syntaxHighlighting } from '@codemirror/language';
import { Compartment, EditorState, StateEffect, StateField, type Extension } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  drawSelection,
  highlightSpecialChars,
  keymap,
  lineNumbers as cmLineNumbers,
  placeholder as cmPlaceholder,
} from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';
import type { CodeLanguage, SqlEditorDialect } from './code-languages';
import { loadLanguageExtension } from './language-loaders';

export interface CodeEditorInnerProps {
  id: string;
  label: string;
  value: string;
  onChange?: (value: string) => void;
  language: CodeLanguage;
  sqlDialect?: SqlEditorDialect;
  readOnly: boolean;
  placeholder?: string;
  minHeight?: string;
  maxHeight?: string;
  minHeightClassName?: string;
  lineNumbers: boolean;
  wordWrap: boolean;
  hasError: boolean;
  errorId?: string;
  errorLine?: number;
}

const syntaxHighlightStyle = HighlightStyle.define([
  {
    tag: [tags.keyword, tags.controlKeyword, tags.moduleKeyword, tags.operatorKeyword, tags.definitionKeyword],
    color: 'var(--syntax-keyword)',
    fontWeight: '500',
  },
  {
    tag: [tags.tagName, tags.heading],
    color: 'var(--syntax-tag)',
    fontWeight: '500',
  },
  {
    tag: [tags.propertyName, tags.attributeName, tags.definition(tags.variableName)],
    color: 'var(--syntax-property)',
  },
  {
    tag: [tags.string, tags.special(tags.string), tags.attributeValue],
    color: 'var(--syntax-string)',
  },
  {
    tag: [tags.number, tags.integer, tags.float],
    color: 'var(--syntax-number)',
  },
  {
    tag: [tags.bool, tags.null, tags.atom, tags.typeName, tags.className, tags.namespace],
    color: 'var(--syntax-constant)',
  },
  {
    tag: [tags.function(tags.variableName), tags.special(tags.variableName)],
    color: 'var(--syntax-function)',
  },
  {
    tag: [tags.comment, tags.lineComment, tags.blockComment, tags.docComment],
    color: 'var(--syntax-comment)',
    fontStyle: 'italic',
  },
  {
    tag: [
      tags.operator,
      tags.punctuation,
      tags.separator,
      tags.brace,
      tags.squareBracket,
      tags.paren,
      tags.angleBracket,
    ],
    color: 'var(--syntax-operator)',
  },
  {
    tag: tags.strong,
    fontWeight: '700',
  },
  {
    tag: tags.emphasis,
    fontStyle: 'italic',
  },
  {
    tag: tags.invalid,
    color: 'var(--syntax-invalid)',
    textDecoration: 'underline wavy var(--syntax-invalid)',
  },
]);

const baseTheme = EditorView.theme({
  '&': {
    fontSize: '13px',
    fontFamily: 'var(--font-mono)',
    backgroundColor: 'transparent',
    color: 'var(--foreground)',
  },
  '&.cm-focused': {
    outline: 'none',
  },
  '.cm-scroller': {
    fontFamily: 'var(--font-mono)',
    lineHeight: '1.625',
    overflow: 'auto',
  },
  '.cm-content': {
    padding: '8px 0',
    caretColor: 'var(--foreground)',
  },
  '.cm-line': {
    padding: '0 12px',
  },
  '.cm-gutters': {
    backgroundColor: 'transparent',
    color: 'var(--muted-foreground)',
    borderRight: '1px solid var(--border)',
    userSelect: 'none',
  },
  '.cm-lineNumbers .cm-gutterElement': {
    padding: '0 8px 0 10px',
    minWidth: '2.25rem',
    fontSize: '12px',
  },
  '.cm-placeholder': {
    color: 'var(--muted-foreground)',
    fontStyle: 'normal',
  },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
    {
      backgroundColor: 'color-mix(in oklab, var(--primary) 18%, transparent)',
    },
  '.cm-cursor, .cm-dropCursor': {
    borderLeftColor: 'var(--foreground)',
  },
  '.cm-matchingBracket': {
    backgroundColor: 'color-mix(in oklab, var(--ring) 28%, transparent)',
    outline: '1px solid color-mix(in oklab, var(--ring) 50%, transparent)',
    borderRadius: '2px',
  },
  '.cm-error-line': {
    backgroundColor: 'color-mix(in oklab, var(--destructive) 14%, transparent)',
    boxShadow: 'inset 3px 0 0 var(--destructive)',
  },
});

const setErrorLineEffect = StateEffect.define<number | undefined>();

const errorLineField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decorations, tr) {
    let next = decorations.map(tr.changes);
    for (const effect of tr.effects) {
      if (effect.is(setErrorLineEffect)) {
        const lineNum = effect.value;
        if (lineNum !== undefined && lineNum >= 1 && lineNum <= tr.state.doc.lines) {
          const line = tr.state.doc.line(lineNum);
          next = Decoration.set([
            Decoration.line({ attributes: { class: 'cm-error-line' } }).range(line.from),
          ]);
        } else {
          next = Decoration.none;
        }
      }
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

function buildContentAttrs(
  id: string,
  label: string,
  readOnly: boolean,
  hasError: boolean,
  errorId?: string,
): Extension {
  const attrs: Record<string, string> = {
    id,
    'aria-label': label,
    spellcheck: 'false',
    autocapitalize: 'off',
    autocomplete: 'off',
    autocorrect: 'off',
  };
  if (readOnly) attrs['aria-readonly'] = 'true';
  if (hasError) {
    attrs['aria-invalid'] = 'true';
    if (errorId) attrs['aria-describedby'] = errorId;
  }
  return EditorView.contentAttributes.of(attrs);
}

function buildSizeTheme(minHeight?: string, maxHeight?: string): Extension {
  return EditorView.theme({
    '&': {
      ...(minHeight ? { minHeight } : {}),
      ...(maxHeight ? { maxHeight } : {}),
    },
    '.cm-scroller': {
      ...(minHeight ? { minHeight } : {}),
      ...(maxHeight ? { maxHeight } : {}),
    },
  });
}

function isDocumentDark(): boolean {
  return typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
}

export default function CodeEditorInner({
  id,
  label,
  value,
  onChange,
  language,
  sqlDialect = 'postgresql',
  readOnly,
  placeholder = '',
  minHeight,
  maxHeight,
  minHeightClassName = 'min-h-72',
  lineNumbers,
  wordWrap,
  hasError,
  errorId,
  errorLine,
}: CodeEditorInnerProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const syncingExternalRef = useRef(false);

  const languageComp = useRef(new Compartment());
  const editableComp = useRef(new Compartment());
  const lineNumbersComp = useRef(new Compartment());
  const wrapComp = useRef(new Compartment());
  const placeholderComp = useRef(new Compartment());
  const attrsComp = useRef(new Compartment());
  const sizeComp = useRef(new Compartment());
  const darkComp = useRef(new Compartment());

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // Mount CodeMirror once per component lifecycle.
  useEffect(() => {
    const parent = hostRef.current;
    if (!parent) return undefined;

    const state = EditorState.create({
      doc: value,
      extensions: [
        highlightSpecialChars(),
        history(),
        drawSelection(),
        bracketMatching(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        syntaxHighlighting(syntaxHighlightStyle),
        baseTheme,
        errorLineField,
        darkComp.current.of(EditorView.darkTheme.of(isDocumentDark())),
        languageComp.current.of([]),
        editableComp.current.of([
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly),
        ]),
        lineNumbersComp.current.of(lineNumbers ? cmLineNumbers() : []),
        wrapComp.current.of(wordWrap ? EditorView.lineWrapping : []),
        placeholderComp.current.of(placeholder ? cmPlaceholder(placeholder) : []),
        attrsComp.current.of(buildContentAttrs(id, label, readOnly, hasError, errorId)),
        sizeComp.current.of(buildSizeTheme(minHeight, maxHeight)),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !syncingExternalRef.current) {
            onChangeRef.current?.(update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent });
    viewRef.current = view;

    // Watch `html.dark` class toggles so CodeMirror's internal dark flag stays synchronized.
    const observer = new MutationObserver(() => {
      view.dispatch({
        effects: darkComp.current.reconfigure(EditorView.darkTheme.of(isDocumentDark())),
      });
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });

    return () => {
      observer.disconnect();
      view.destroy();
      viewRef.current = null;
    };
    // Initial configuration is updated via compartments in dedicated effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Synchronize external `value` changes (e.g. Load sample, Clear, Reset, Swap, live output).
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current === value) return;
    syncingExternalRef.current = true;
    view.dispatch({
      changes: { from: 0, to: current.length, insert: value },
    });
    syncingExternalRef.current = false;
  }, [value]);

  // Dynamically load only the active language grammar.
  useEffect(() => {
    let cancelled = false;
    void loadLanguageExtension(language, sqlDialect).then((ext) => {
      if (cancelled || !viewRef.current) return;
      viewRef.current.dispatch({
        effects: languageComp.current.reconfigure(ext),
      });
    });
    return () => {
      cancelled = true;
    };
  }, [language, sqlDialect]);

  // Reconfigure editable / readOnly state.
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: editableComp.current.reconfigure([
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
      ]),
    });
  }, [readOnly]);

  // Reconfigure line numbers.
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: lineNumbersComp.current.reconfigure(lineNumbers ? cmLineNumbers() : []),
    });
  }, [lineNumbers]);

  // Reconfigure word wrapping.
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: wrapComp.current.reconfigure(wordWrap ? EditorView.lineWrapping : []),
    });
  }, [wordWrap]);

  // Reconfigure placeholder.
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: placeholderComp.current.reconfigure(placeholder ? cmPlaceholder(placeholder) : []),
    });
  }, [placeholder]);

  // Reconfigure ARIA & id attributes.
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: attrsComp.current.reconfigure(
        buildContentAttrs(id, label, readOnly, hasError, errorId),
      ),
    });
  }, [id, label, readOnly, hasError, errorId]);

  // Reconfigure explicit CSS minHeight / maxHeight.
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: sizeComp.current.reconfigure(buildSizeTheme(minHeight, maxHeight)),
    });
  }, [minHeight, maxHeight]);

  // Highlight `errorLine` whenever the error location or document changes.
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: setErrorLineEffect.of(errorLine),
    });
  }, [errorLine, value]);

  return (
    <div
      ref={hostRef}
      data-language={language}
      className={cn(
        'overflow-hidden rounded-md border bg-transparent shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 dark:bg-input/30 [&_.cm-editor]:h-full [&_.cm-scroller]:h-full',
        readOnly && 'bg-muted/40 dark:bg-muted/30',
        hasError && 'border-destructive focus-within:border-destructive focus-within:ring-destructive/20 dark:focus-within:ring-destructive/40',
        !minHeight && minHeightClassName,
      )}
    />
  );
}
