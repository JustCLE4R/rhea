import { CheckCircle2, Download, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { downloadText } from '@/lib/download';
import { formatBytes, formatNumber, getTextStats } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  MAX_SCRATCHPAD_BYTES,
  MAX_SCRATCHPAD_TABS,
  SCRATCHPAD_STORAGE_KEY,
  buildExportFileName,
  countNoteWords,
  createDefaultScratchpadState,
  loadScratchpadState,
  saveScratchpadState,
  type ScratchpadMode,
  type ScratchpadState,
  type ScratchpadTab,
} from './logic';
import { toolMeta } from './meta';

const MODE_OPTIONS: readonly { value: ScratchpadMode; label: string }[] = [
  { value: 'markdown', label: 'Markdown' },
  { value: 'plain', label: 'Plain Text' },
];

function getBrowserStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export default function LocalScratchpadTool() {
  const titleId = useId();
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const [state, setState] = useState<ScratchpadState>(() =>
    loadScratchpadState(getBrowserStorage()),
  );
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(
    () => () => {
      clearTimeout(saveTimerRef.current);
    },
    [],
  );

  const activeTab: ScratchpadTab =
    state.tabs.find((t) => t.id === state.activeTabId) ??
    state.tabs[0] ??
    createDefaultScratchpadState().tabs[0] as ScratchpadTab;

  const totalBytesUsed = useMemo(
    () => new TextEncoder().encode(JSON.stringify(state)).byteLength,
    [state],
  );

  const noteStats = useMemo(() => {
    const base = getTextStats(activeTab.content);
    const words = countNoteWords(activeTab.content);
    return { ...base, words };
  }, [activeTab.content]);

  function commitState(next: ScratchpadState) {
    setState(next);
    setSaveStatus('saving');
    clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      const outcome = saveScratchpadState(next, getBrowserStorage());
      if (outcome.error) {
        setSaveStatus('error');
        setSaveError(outcome.error);
      } else {
        setSaveStatus('saved');
        setSaveError(null);
      }
    }, 180);
  }

  function updateActiveTab(patch: Partial<ScratchpadTab>) {
    const nowIso = new Date().toISOString();
    commitState({
      ...state,
      tabs: state.tabs.map((tab) =>
        tab.id === activeTab.id ? { ...tab, ...patch, updatedAt: nowIso } : tab,
      ),
    });
  }

  function handleAddTab() {
    if (state.tabs.length >= MAX_SCRATCHPAD_TABS) return;
    const id = crypto.randomUUID();
    const newTab: ScratchpadTab = {
      id,
      title: `Note ${state.tabs.length + 1}`,
      mode: 'markdown',
      content: '',
      updatedAt: new Date().toISOString(),
    };
    commitState({
      ...state,
      activeTabId: id,
      tabs: [...state.tabs, newTab],
    });
  }

  function handleDeleteTab(id: string) {
    if (state.tabs.length <= 1) return;
    const remaining = state.tabs.filter((t) => t.id !== id);
    const nextActive =
      state.activeTabId === id ? (remaining[0]?.id ?? state.activeTabId) : state.activeTabId;
    commitState({
      ...state,
      activeTabId: nextActive,
      tabs: remaining,
    });
  }

  function handleResetScratchpad() {
    clearTimeout(saveTimerRef.current);
    const fresh = createDefaultScratchpadState();
    setState(fresh);
    const outcome = saveScratchpadState(fresh, getBrowserStorage());
    setSaveError(outcome.error);
    setSaveStatus(outcome.error ? 'error' : 'saved');
  }

  const exportFileName = buildExportFileName(activeTab.title, activeTab.mode);
  const exportMime = activeTab.mode === 'markdown' ? 'text/markdown' : 'text/plain';

  return (
    <ToolPageShell meta={toolMeta} onReset={handleResetScratchpad}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 shrink-0 text-success" aria-hidden />
            <span>
              Notes are saved strictly in this browser’s{' '}
              <code className="font-mono">{SCRATCHPAD_STORAGE_KEY}</code> localStorage and never
              sent anywhere.
            </span>
          </div>

          <div className="flex items-center gap-2" role="status" aria-live="polite">
            {saveStatus === 'saved' && (
              <span className="flex items-center gap-1 text-success">
                <CheckCircle2 className="size-3.5" aria-hidden />
                Auto-saved
              </span>
            )}
            {saveStatus === 'saving' && <span>Saving…</span>}
            <Badge variant="outline" className="font-mono text-[11px]">
              {formatBytes(totalBytesUsed)} / {formatBytes(MAX_SCRATCHPAD_BYTES)}
            </Badge>
          </div>
        </div>

        {saveError && (
          <div
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
          >
            {saveError}
          </div>
        )}

        {/* Tab Strip */}
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border bg-card p-2">
          {state.tabs.map((tab) => {
            const isActive = tab.id === activeTab.id;
            return (
              <div
                key={tab.id}
                className={cn(
                  'flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs transition-colors',
                  isActive
                    ? 'border-primary bg-primary/10 font-semibold text-foreground'
                    : 'border-transparent bg-muted/40 text-muted-foreground hover:text-foreground',
                )}
              >
                <button
                  type="button"
                  onClick={() => setState((prev) => ({ ...prev, activeTabId: tab.id }))}
                  className="max-w-40 cursor-pointer truncate text-left outline-none focus-visible:underline"
                >
                  {tab.title}
                </button>
                {state.tabs.length > 1 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => handleDeleteTab(tab.id)}
                    aria-label={`Close tab ${tab.title}`}
                    className="size-5"
                  >
                    <Trash2 className="size-3" aria-hidden />
                  </Button>
                )}
              </div>
            );
          })}

          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={state.tabs.length >= MAX_SCRATCHPAD_TABS}
            onClick={handleAddTab}
          >
            <Plus aria-hidden />
            New tab
          </Button>
        </div>

        {/* Active Tab Toolbar */}
        <OptionsBar className="justify-between">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <Label htmlFor={titleId} className="text-sm text-muted-foreground">
                Tab title
              </Label>
              <Input
                id={titleId}
                maxLength={80}
                value={activeTab.title}
                onChange={(e) => updateActiveTab({ title: e.target.value || 'Untitled' })}
                className="h-8 w-48"
              />
            </div>

            <SelectOption
              label="Syntax"
              value={activeTab.mode}
              options={MODE_OPTIONS}
              onValueChange={(mode) => updateActiveTab({ mode })}
              triggerClassName="w-36"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs text-muted-foreground tabular-nums">
              {formatNumber(noteStats.words)} words · {formatNumber(noteStats.chars)} chars ·{' '}
              {formatNumber(noteStats.lines)} lines
            </span>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!activeTab.content}
              onClick={() => downloadText(activeTab.content, exportFileName, exportMime)}
            >
              <Download aria-hidden />
              Export {activeTab.mode === 'markdown' ? '.md' : '.txt'}
            </Button>
          </div>
        </OptionsBar>

        {/* Editor */}
        {activeTab.mode === 'markdown' ? (
          <CodeEditor
            label={activeTab.title}
            language="markdown"
            value={activeTab.content}
            onChange={(content) => updateActiveTab({ content })}
            minHeight="24rem"
            downloadFileName={exportFileName}
            downloadMimeType="text/markdown"
          />
        ) : (
          <CodeTextarea
            label={activeTab.title}
            value={activeTab.content}
            onChange={(content) => updateActiveTab({ content })}
            placeholder="Write plain text notes here…"
            minHeightClassName="min-h-96"
            downloadFileName={exportFileName}
          />
        )}
      </div>
    </ToolPageShell>
  );
}
