import { type Browser, chromium, type Page } from 'playwright-core';
import { CAPTURE_LIMITS, type CaptureFailure, type CaptureFrame, type CaptureReport, VIEWPORT } from '../modules/url-shortener/screenshot/protocol';

/**
 * The browser side of Batch 4.9, running only inside the isolated `browser` container (design §3). One capture
 * per call: a fresh, empty context, one viewport screenshot, hard limits, everything refused that a screenshot
 * does not need. It never accepts a proxy, a header or a script from the caller: only a URL.
 */

export interface BrowserOptions {
  executablePath: string;
  /** `http://<worker on browser_net>:<port>`: the egress proxy every request goes through. */
  proxyUrl: string;
  /** Chromium's own sandbox is on unless this is true (a recorded Builder's Call; design §3 row 6). */
  noSandbox: boolean;
  /** The browser process is restarted after this many captures (design §3 row 5). */
  maxJobsPerBrowser: number;
}

/**
 * Launch switches. The proxy switch plus `<-loopback>` sends even `localhost`/`127.0.0.1` through the proxy
 * (Chromium bypasses it for loopback otherwise), and the host-resolver rule makes any name the browser would
 * resolve itself fail, so a connection that skips the proxy has nowhere to go (design §3 row 3).
 */
export function launchArgs(options: Pick<BrowserOptions, 'proxyUrl' | 'noSandbox'>): string[] {
  const args = [
    `--proxy-server=${options.proxyUrl}`,
    '--proxy-bypass-list=<-loopback>',
    `--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE ${new URL(options.proxyUrl).hostname}`,
    // WebRTC may not open UDP paths around the proxy, and may not reveal local addresses.
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
    '--webrtc-ip-handling-policy=disable_non_proxied_udp',
    '--disable-quic',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-default-apps',
    '--disable-extensions',
    '--disable-sync',
    '--disable-breakpad',
    '--disable-client-side-phishing-detection',
    '--disable-domain-reliability',
    '--no-pings',
    '--no-first-run',
    '--no-default-browser-check',
    '--mute-audio',
    '--password-store=basic',
    '--use-mock-keychain',
    '--hide-scrollbars',
    '--disk-cache-size=1',
    '--js-flags=--max-old-space-size=384',
  ];
  if (options.noSandbox) args.push('--no-sandbox');
  return args;
}

/** Runs in every frame before any page script: no WebRTC objects at all (the launch switches still apply if this fails). */
const NO_WEBRTC_SCRIPT = `for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'RTCSessionDescription']) { try { Object.defineProperty(window, name, { value: undefined, configurable: false, writable: false }); } catch (e) {} }`;

const fail = (reason: CaptureFailure['reason'], message: string): CaptureFailure => ({ ok: false, reason, message });

function isHttp(url: string): boolean {
  return url.startsWith('http://') || url.startsWith('https://');
}

export class ScreenshotBrowser {
  private readonly options: BrowserOptions;
  private browser: Browser | null = null;
  private jobs = 0;
  private busy = false;

  constructor(options: BrowserOptions) {
    this.options = options;
  }

  get isBusy(): boolean {
    return this.busy;
  }

  private async ensureBrowser(): Promise<Browser> {
    if (this.browser?.isConnected()) return this.browser;
    const browser = await chromium.launch({
      executablePath: this.options.executablePath,
      headless: true,
      args: launchArgs(this.options),
      // The browser gets nothing from this process's environment (it holds the control secret).
      env: { HOME: '/tmp', LANG: 'C.UTF-8', PATH: '/usr/bin:/bin' },
      // Playwright's own default switches are kept except the ones that would loosen isolation.
      chromiumSandbox: !this.options.noSandbox,
      // Playwright turns Chromium's pop-up blocker off by default; a screenshot wants it on (and the managed policy agrees).
      ignoreDefaultArgs: ['--disable-popup-blocking'],
      timeout: 20_000,
    });
    browser.on('disconnected', () => {
      if (this.browser === browser) this.browser = null;
    });
    this.browser = browser;
    this.jobs = 0;
    return browser;
  }

  async close(): Promise<void> {
    const browser = this.browser;
    this.browser = null;
    await browser?.close().catch(() => undefined);
  }

  /** The version string of the browser, for the health check (launches it if needed). */
  async version(): Promise<string> {
    return (await this.ensureBrowser()).version();
  }

  /** One capture, killed at the job limit whatever it is doing (design §3 row 7). */
  async capture(url: string): Promise<CaptureReport> {
    if (url.length > CAPTURE_LIMITS.maxUrlLength || !isHttp(url)) return fail('bad-request', 'Only http(s) addresses can be captured.');
    if (this.busy) return fail('busy', 'The browser is working on another page.');
    this.busy = true;
    let killTimer: NodeJS.Timeout | undefined;
    try {
      const killed = new Promise<CaptureFailure>((resolve) => {
        killTimer = setTimeout(() => {
          // A stuck page can hold the whole browser: drop it, the next capture starts a clean one.
          void this.close();
          resolve(fail('timeout', 'The page took too long.'));
        }, CAPTURE_LIMITS.jobMs);
      });
      return await Promise.race([this.run(url), killed]);
    } catch (err) {
      await this.close();
      return fail('browser', err instanceof Error ? err.message.slice(0, 200) : 'The browser failed.');
    } finally {
      if (killTimer) clearTimeout(killTimer);
      this.busy = false;
      this.jobs += 1;
      if (this.jobs >= this.options.maxJobsPerBrowser) await this.close();
    }
  }

  private async run(url: string): Promise<CaptureReport> {
    const browser = await this.ensureBrowser();
    const major = browser.version().split('.')[0] ?? '140';
    // A fresh, empty context: no cookies, storage or cache from any earlier page.
    const context = await browser.newContext({
      viewport: { ...VIEWPORT },
      deviceScaleFactor: 1,
      acceptDownloads: false,
      serviceWorkers: 'block',
      permissions: [],
      locale: 'en-US',
      timezoneId: 'UTC',
      colorScheme: 'light',
      reducedMotion: 'reduce',
      javaScriptEnabled: true,
      bypassCSP: false,
      ignoreHTTPSErrors: false,
      // A plain desktop Chrome string: sites serve a bot wall to "HeadlessChrome" even when they would show the page.
      userAgent: `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`,
    });
    let popups = 0;
    let downloads = 0;
    const requestUrls: string[] = [];
    try {
      // No WebRTC objects at all, in every frame, before any page script runs (belt and braces with the launch switches).
      await context.addInitScript(NO_WEBRTC_SCRIPT);
      const page = await context.newPage();
      // Pop-ups, dialogs and downloads are closed or dismissed, never followed.
      context.on('page', (opened) => {
        if (opened === page) return;
        popups += 1;
        void opened.close().catch(() => undefined);
      });
      page.on('dialog', (dialog) => void dialog.dismiss().catch(() => undefined));
      page.on('download', () => {
        downloads += 1;
      });
      page.on('request', (request) => {
        const requested = request.url();
        if (isHttp(requested) && requestUrls.length < CAPTURE_LIMITS.maxRequestUrls) requestUrls.push(requested);
      });
      const crashed = new Promise<never>((_, reject) => page.once('crash', () => reject(new Error('The page crashed.'))));

      let response: Awaited<ReturnType<Page['goto']>>;
      try {
        response = await Promise.race([page.goto(url, { waitUntil: 'load', timeout: CAPTURE_LIMITS.navigationMs }), crashed]);
      } catch (err) {
        if (err instanceof Error && /timeout/i.test(err.message)) return fail('timeout', 'The page did not finish loading.');
        // A download makes `goto` throw "Download is starting": that is a refusal, not a page.
        if (downloads > 0) return fail('navigation', 'The address is a download.');
        return fail('navigation', err instanceof Error ? err.message.split('\n')[0]?.slice(0, 200) ?? 'Navigation failed.' : 'Navigation failed.');
      }
      // Let late content settle (fonts, lazy images), but never for long.
      await page.waitForLoadState('networkidle', { timeout: CAPTURE_LIMITS.settleMs }).catch(() => undefined);

      const frames: CaptureFrame[] = [];
      for (const frame of page.frames().slice(1, 1 + CAPTURE_LIMITS.maxFrames)) {
        try {
          const box = await (await frame.frameElement()).boundingBox();
          if (box) frames.push({ url: frame.url().slice(0, 512), width: Math.round(box.width), height: Math.round(box.height) });
        } catch {
          // a frame that is gone or cross-process without an element: ignored
        }
      }
      const title = (await page.title().catch(() => '')).slice(0, 300);
      const headers = response?.headers() ?? {};

      // CDP can encode WebP directly; try descending quality until it fits the size cap.
      const cdp = await context.newCDPSession(page);
      let webp: Buffer | null = null;
      for (const quality of [72, 55, 40]) {
        const shot = (await cdp.send('Page.captureScreenshot', { format: 'webp', quality, captureBeyondViewport: false })) as { data: string };
        const bytes = Buffer.from(shot.data, 'base64');
        if (bytes.length <= CAPTURE_LIMITS.maxWebpBytes) {
          webp = bytes;
          break;
        }
      }
      if (!webp) return fail('too-large', 'The screenshot is too large to keep.');

      return {
        ok: true,
        finalUrl: page.url(),
        status: response ? response.status() : null,
        title,
        cfMitigated: 'cf-mitigated' in headers,
        requestUrls,
        frames,
        popups,
        downloads,
        webp: webp.toString('base64'),
      };
    } finally {
      await context.close().catch(() => undefined);
    }
  }
}
