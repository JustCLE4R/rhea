/**
 * Pure, bounded TypeScript User-Agent parser (Browser, Engine, OS, Device, CPU).
 * Avoids complex backtracking regexes (ReDoS-safe). No React, no DOM, never throws.
 */

export type DeviceCategory =
  | 'Desktop'
  | 'Mobile'
  | 'Tablet'
  | 'Bot / Crawler'
  | 'CLI / HTTP Client'
  | 'Unknown';

export interface ParsedUserAgent {
  raw: string;
  browser: { name: string; version: string };
  engine: { name: string; version: string };
  os: { name: string; version: string };
  deviceType: DeviceCategory;
  cpuArch: string;
}

export interface UserAgentResult {
  data: ParsedUserAgent | null;
  error: string | null;
}

export const SAMPLE_USER_AGENTS: readonly { label: string; ua: string }[] = [
  {
    label: 'Chrome · Windows 11',
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
  },
  {
    label: 'Safari · iPhone iOS 18',
    ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1',
  },
  {
    label: 'Firefox · Linux x86_64',
    ua: 'Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:136.0) Gecko/20100101 Firefox/136.0',
  },
  {
    label: 'Googlebot Crawler',
    ua: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  },
  {
    label: 'curl CLI',
    ua: 'curl/8.11.1',
  },
];

function extractTokenVersion(ua: string, prefix: string): string {
  const idx = ua.indexOf(prefix);
  if (idx === -1) return '';
  const rest = ua.slice(idx + prefix.length);
  const m = /^([0-9]+(?:\.[0-9_]+)*)/.exec(rest);
  return m?.[1]?.replace(/_/g, '.') ?? '';
}

function detectBot(ua: string): { name: string; version: string } | null {
  const bots: readonly [string, string][] = [
    ['Googlebot/', 'Googlebot'],
    ['bingbot/', 'Bingbot'],
    ['DuckDuckBot/', 'DuckDuckBot'],
    ['GPTBot/', 'OpenAI GPTBot'],
    ['ClaudeBot/', 'Anthropic ClaudeBot'],
    ['Applebot/', 'Applebot'],
    ['Slackbot-LinkExpanding ', 'Slackbot'],
    ['Discordbot/', 'Discordbot'],
    ['Twitterbot/', 'Twitterbot'],
    ['AhrefsBot/', 'AhrefsBot'],
  ];

  for (const [token, label] of bots) {
    if (ua.includes(token)) {
      return { name: label, version: extractTokenVersion(ua, token) };
    }
  }
  if (/\b(?:bot|crawler|spider)\b/i.test(ua)) {
    return { name: 'Generic Bot / Crawler', version: '' };
  }
  return null;
}

function detectCli(ua: string): { name: string; version: string } | null {
  const clients: readonly [string, string][] = [
    ['curl/', 'curl'],
    ['Wget/', 'GNU Wget'],
    ['PostmanRuntime/', 'Postman'],
    ['insomnia/', 'Insomnia'],
    ['python-requests/', 'Python Requests'],
    ['python-httpx/', 'Python HTTPX'],
    ['Go-http-client/', 'Go net/http'],
    ['undici', 'Node.js Undici'],
  ];
  for (const [token, label] of clients) {
    if (ua.includes(token)) {
      return { name: label, version: extractTokenVersion(ua, token) };
    }
  }
  return null;
}

function detectBrowser(ua: string): { name: string; version: string } {
  const orderedTokens: readonly [string, string][] = [
    ['Edg/', 'Microsoft Edge'],
    ['EdgiOS/', 'Microsoft Edge (iOS)'],
    ['EdgA/', 'Microsoft Edge (Android)'],
    ['OPR/', 'Opera'],
    ['Vivaldi/', 'Vivaldi'],
    ['SamsungBrowser/', 'Samsung Internet'],
    ['YaBrowser/', 'Yandex Browser'],
    ['FxiOS/', 'Firefox (iOS)'],
    ['Firefox/', 'Firefox'],
    ['CriOS/', 'Chrome (iOS)'],
    ['HeadlessChrome/', 'Headless Chrome'],
    ['Chrome/', 'Chrome'],
  ];

  for (const [token, name] of orderedTokens) {
    if (ua.includes(token)) {
      return { name, version: extractTokenVersion(ua, token) };
    }
  }

  if (ua.includes('Safari/') && ua.includes('Version/')) {
    return { name: 'Safari', version: extractTokenVersion(ua, 'Version/') };
  }
  if (ua.includes('MSIE ')) {
    return { name: 'Internet Explorer', version: extractTokenVersion(ua, 'MSIE ') };
  }
  if (ua.includes('Trident/') && ua.includes('rv:')) {
    return { name: 'Internet Explorer', version: extractTokenVersion(ua, 'rv:') };
  }

  return { name: 'Unknown', version: '' };
}

function detectEngine(ua: string, isCliOrBot: boolean): { name: string; version: string } {
  if (ua.includes('AppleWebKit/')) {
    const wkVer = extractTokenVersion(ua, 'AppleWebKit/');
    if (ua.includes('Chrome/') || ua.includes('Chromium/') || ua.includes('Edg/') || ua.includes('OPR/')) {
      return { name: 'Blink', version: extractTokenVersion(ua, 'Chrome/') || wkVer };
    }
    return { name: 'WebKit', version: wkVer };
  }
  if (ua.includes('Gecko/') && ua.includes('rv:')) {
    return { name: 'Gecko', version: extractTokenVersion(ua, 'rv:') };
  }
  if (ua.includes('Trident/')) {
    return { name: 'Trident', version: extractTokenVersion(ua, 'Trident/') };
  }
  if (ua.includes('EdgeHTML/')) {
    return { name: 'EdgeHTML', version: extractTokenVersion(ua, 'EdgeHTML/') };
  }
  if (isCliOrBot) {
    return { name: 'Non-Browser / Headless', version: '' };
  }
  return { name: 'Unknown', version: '' };
}

function detectOs(ua: string): { name: string; version: string } {
  if (ua.includes('Windows NT 10.0')) return { name: 'Windows', version: '10 / 11' };
  if (ua.includes('Windows NT 6.3')) return { name: 'Windows', version: '8.1' };
  if (ua.includes('Windows NT 6.1')) return { name: 'Windows', version: '7' };
  if (ua.includes('Windows NT ')) {
    return { name: 'Windows', version: extractTokenVersion(ua, 'Windows NT ') };
  }

  if (ua.includes('iPhone') || ua.includes('iPod')) {
    const m = /OS ([0-9_]+) like Mac OS X/.exec(ua);
    return { name: 'iOS', version: m?.[1]?.replace(/_/g, '.') ?? '' };
  }
  if (ua.includes('iPad')) {
    const m = /OS ([0-9_]+) like Mac OS X/.exec(ua);
    return { name: 'iPadOS', version: m?.[1]?.replace(/_/g, '.') ?? '' };
  }
  if (ua.includes('Android ')) {
    return { name: 'Android', version: extractTokenVersion(ua, 'Android ') };
  }
  if (ua.includes('CrOS ')) {
    return { name: 'ChromeOS', version: '' };
  }
  if (ua.includes('Mac OS X ')) {
    const m = /Mac OS X ([0-9_.]+)/.exec(ua);
    return { name: 'macOS', version: m?.[1]?.replace(/_/g, '.') ?? '' };
  }
  if (ua.includes('Ubuntu')) return { name: 'Ubuntu Linux', version: '' };
  if (ua.includes('Linux')) return { name: 'Linux', version: '' };
  if (ua.includes('FreeBSD')) return { name: 'FreeBSD', version: '' };

  return { name: 'Unknown', version: '' };
}

function detectCpuArch(ua: string): string {
  const lower = ua.toLowerCase();
  if (lower.includes('aarch64') || lower.includes('arm64')) return 'ARM64 (64-bit)';
  if (lower.includes('x86_64') || lower.includes('win64') || lower.includes('x64') || lower.includes('amd64') || lower.includes('wow64')) {
    return 'x86_64 (64-bit)';
  }
  if (lower.includes('iphone') || lower.includes('ipad')) return 'ARM64 (Apple Silicon)';
  if (lower.includes('arm')) return 'ARM';
  if (lower.includes('i686') || lower.includes('i386')) return 'x86 (32-bit)';
  return 'Unspecified';
}

/** Parses a User-Agent string locally. Returns `{ data: null, error: null }` on blank input. */
export function parseUserAgent(rawInput: string): UserAgentResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { data: null, error: null };
  }
  if (trimmed.length > 2048) {
    return {
      data: null,
      error: 'User-Agent string exceeds 2,048 characters. Paste a single User-Agent header value.',
    };
  }

  const bot = detectBot(trimmed);
  const cli = bot ? null : detectCli(trimmed);
  const browser = bot ?? cli ?? detectBrowser(trimmed);
  const engine = detectEngine(trimmed, Boolean(bot || cli));
  const os = detectOs(trimmed);
  const cpuArch = detectCpuArch(trimmed);

  let deviceType: DeviceCategory = 'Desktop';
  if (bot) {
    deviceType = 'Bot / Crawler';
  } else if (cli) {
    deviceType = 'CLI / HTTP Client';
  } else if (/iPad|Tablet|PlayBook|Silk/i.test(trimmed) || (trimmed.includes('Android') && !trimmed.includes('Mobile'))) {
    deviceType = 'Tablet';
  } else if (/Mobile|iPhone|iPod|Android|IEMobile|Opera Mini/i.test(trimmed)) {
    deviceType = 'Mobile';
  } else if (os.name === 'Unknown' && browser.name === 'Unknown') {
    deviceType = 'Unknown';
  }

  return {
    data: {
      raw: trimmed,
      browser,
      engine,
      os,
      deviceType,
      cpuArch,
    },
    error: null,
  };
}
