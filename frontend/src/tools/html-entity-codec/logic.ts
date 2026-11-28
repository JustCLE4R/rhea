export type EntityDirection = 'encode' | 'decode';

export interface EncodeOptions {
  /** Also encode every non-ASCII character. */
  encodeNonAscii: boolean;
  /** Prefer named entities (e.g. `&copy;`) over numeric ones where a name exists. */
  useNamed: boolean;
}

export interface EntityResult {
  output: string;
  /** Number of entities that were decoded or created. */
  count: number;
  /** Entities that could not be decoded (left unchanged). */
  unknown: string[];
}

export const DEFAULT_ENCODE_OPTIONS: EncodeOptions = { encodeNonAscii: false, useNamed: true };

// Latin-1 supplement names for U+00A0..U+00FF, in code point order.
const LATIN1 =
  'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml';

const GREEK_UPPER = 'Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa Lambda Mu Nu Xi Omicron Pi Rho';
const GREEK_UPPER_2 = 'Sigma Tau Upsilon Phi Chi Psi Omega';
const GREEK_LOWER = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigmaf sigma tau upsilon phi chi psi omega';

// Remaining HTML 4 entities as name:codepoint pairs.
const OTHERS =
  'quot:34 amp:38 apos:39 lt:60 gt:62 OElig:338 oelig:339 Scaron:352 scaron:353 Yuml:376 fnof:402 circ:710 tilde:732 thetasym:977 upsih:978 piv:982 ensp:8194 emsp:8195 thinsp:8201 zwnj:8204 zwj:8205 lrm:8206 rlm:8207 ndash:8211 mdash:8212 lsquo:8216 rsquo:8217 sbquo:8218 ldquo:8220 rdquo:8221 bdquo:8222 dagger:8224 Dagger:8225 bull:8226 hellip:8230 permil:8240 prime:8242 Prime:8243 lsaquo:8249 rsaquo:8250 oline:8254 frasl:8260 euro:8364 image:8465 weierp:8472 real:8476 trade:8482 alefsym:8501 larr:8592 uarr:8593 rarr:8594 darr:8595 harr:8596 crarr:8629 lArr:8656 uArr:8657 rArr:8658 dArr:8659 hArr:8660 forall:8704 part:8706 exist:8707 empty:8709 nabla:8711 isin:8712 notin:8713 ni:8715 prod:8719 sum:8721 minus:8722 lowast:8727 radic:8730 prop:8733 infin:8734 ang:8736 and:8743 or:8744 cap:8745 cup:8746 int:8747 there4:8756 sim:8764 cong:8773 asymp:8776 ne:8800 equiv:8801 le:8804 ge:8805 sub:8834 sup:8835 nsub:8836 sube:8838 supe:8839 oplus:8853 otimes:8855 perp:8869 sdot:8901 lceil:8968 rceil:8969 lfloor:8970 rfloor:8971 lang:9001 rang:9002 loz:9674 spades:9824 clubs:9827 hearts:9829 diams:9830';

function buildTables(): { byName: Map<string, number>; byCode: Map<number, string> } {
  const byName = new Map<string, number>();
  const add = (name: string, code: number) => byName.set(name, code);
  LATIN1.split(' ').forEach((name, i) => add(name, 0xa0 + i));
  GREEK_UPPER.split(' ').forEach((name, i) => add(name, 913 + i));
  GREEK_UPPER_2.split(' ').forEach((name, i) => add(name, 931 + i));
  GREEK_LOWER.split(' ').forEach((name, i) => add(name, 945 + i));
  for (const pair of OTHERS.split(' ')) {
    const [name = '', code = '0'] = pair.split(':');
    add(name, Number(code));
  }
  const byCode = new Map<number, string>();
  for (const [name, code] of byName) if (!byCode.has(code)) byCode.set(code, name);
  // `&apos;` is HTML5/XML only; old HTML parsers need the numeric form.
  byCode.delete(39);
  return { byName, byCode };
}

const { byName: NAMED_ENTITIES, byCode: ENTITY_NAMES } = buildTables();

/** Number of named entities supported (HTML 4 set + `apos`). */
export const NAMED_ENTITY_COUNT = NAMED_ENTITIES.size;

const ALWAYS_ESCAPED: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escapes text for HTML. Always escapes `& < > " '`; optionally every non-ASCII character. */
export function encodeEntities(text: string, options: EncodeOptions = DEFAULT_ENCODE_OPTIONS): EntityResult {
  let count = 0;
  let output = '';
  for (const char of text) {
    const fixed = ALWAYS_ESCAPED[char];
    if (fixed) {
      output += fixed;
      count += 1;
      continue;
    }
    const code = char.codePointAt(0) ?? 0;
    if (options.encodeNonAscii && code > 0x7e) {
      const name = options.useNamed ? ENTITY_NAMES.get(code) : undefined;
      output += name ? `&${name};` : `&#x${code.toString(16).toUpperCase()};`;
      count += 1;
    } else {
      output += char;
    }
  }
  return { output, count, unknown: [] };
}

const ENTITY_PATTERN = /&(#[xX][0-9a-fA-F]+|#[0-9]+|[A-Za-z][A-Za-z0-9]*);/g;

function isValidCodePoint(code: number): boolean {
  return Number.isInteger(code) && code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff);
}

/** Decodes named (HTML 4 set) and numeric entities. Unknown or invalid entities are left as-is. */
export function decodeEntities(text: string): EntityResult {
  let count = 0;
  const unknown = new Set<string>();
  const output = text.replace(ENTITY_PATTERN, (match, body: string) => {
    let code: number | undefined;
    if (body.startsWith('#x') || body.startsWith('#X')) code = Number.parseInt(body.slice(2), 16);
    else if (body.startsWith('#')) code = Number.parseInt(body.slice(1), 10);
    else code = NAMED_ENTITIES.get(body);
    if (code === undefined || !isValidCodePoint(code)) {
      unknown.add(match);
      return match;
    }
    count += 1;
    return String.fromCodePoint(code);
  });
  return { output, count, unknown: [...unknown] };
}

export function convertEntities(
  text: string,
  direction: EntityDirection,
  options: EncodeOptions = DEFAULT_ENCODE_OPTIONS,
): EntityResult {
  if (text === '') return { output: '', count: 0, unknown: [] };
  return direction === 'encode' ? encodeEntities(text, options) : decodeEntities(text);
}
