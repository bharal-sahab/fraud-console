/**
 * Measures full frame time during a hard slider drag — rAF-to-rAF intervals
 * (presented-frame cadence, including React commit and chart paint), plus
 * Chrome trace DroppedFrame / DrawFrame events. Not the policy-update mark.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const APP_URL = process.env.APP_URL ?? 'http://127.0.0.1:3010/';
const DEBUG_PORT = Number(process.env.CDP_PORT ?? 9250);
const MOVES = Number(process.env.SLIDER_MOVES ?? 80);

function percentile(sorted, p) {
  if (sorted.length === 0) {
    return 0;
  }
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[index] ?? 0;
}

async function sleep(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForJson(url, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        return await response.json();
      }
    } catch {
      // Chrome is still starting.
    }
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CdpClient {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 0;
    this.pending = new Map();
    this.traceEvents = [];
    this.tracingComplete = null;
    this.socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data));
      if (message.method === 'Tracing.dataCollected' && Array.isArray(message.params?.value)) {
        this.traceEvents.push(...message.params.value);
        return;
      }
      if (message.method === 'Tracing.tracingComplete') {
        this.tracingComplete?.();
        return;
      }
      if (message.id === undefined) {
        return;
      }
      const waiter = this.pending.get(message.id);
      if (waiter === undefined) {
        return;
      }
      this.pending.delete(message.id);
      if (message.error) {
        waiter.reject(new Error(JSON.stringify(message.error)));
        return;
      }
      waiter.resolve(message.result);
    });
  }

  send(method, params = {}) {
    const id = (this.nextId += 1);
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      const text = result.exceptionDetails.text ?? 'Runtime.evaluate failed';
      throw new Error(text);
    }
    return result.result?.value;
  }

  waitForTracingComplete(timeoutMs) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Tracing.tracingComplete timed out')), timeoutMs);
      this.tracingComplete = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }
}

function launchChrome() {
  const userDataDir = mkdtempSync(join(tmpdir(), 'fraud-console-frame-'));
  return spawn(
    CHROME,
    [
      `--remote-debugging-port=${DEBUG_PORT}`,
      `--user-data-dir=${userDataDir}`,
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
}

function summarize(msList) {
  const sorted = [...msList].sort((a, b) => a - b);
  return {
    n: sorted.length,
    p50_ms: Number(percentile(sorted, 50).toFixed(3)),
    p95_ms: Number(percentile(sorted, 95).toFixed(3)),
    max_ms: Number((sorted[sorted.length - 1] ?? 0).toFixed(3)),
    min_ms: Number((sorted[0] ?? 0).toFixed(3)),
    dropped_over_16_67: sorted.filter((ms) => ms > 16.67).length,
    dropped_over_33_33: sorted.filter((ms) => ms > 33.33).length,
  };
}

async function main() {
  const chrome = launchChrome();
  try {
    const pages = await waitForJson(`http://127.0.0.1:${DEBUG_PORT}/json/list`, 20000);
    const pageTarget = Array.isArray(pages)
      ? pages.find((entry) => entry.type === 'page' && typeof entry.webSocketDebuggerUrl === 'string')
      : undefined;
    const wsUrl =
      typeof pageTarget?.webSocketDebuggerUrl === 'string'
        ? pageTarget.webSocketDebuggerUrl
        : undefined;
    if (wsUrl === undefined) {
      throw new Error(`Chrome did not expose a page debugger websocket: ${JSON.stringify(pages)}`);
    }

    const socket = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve);
      socket.addEventListener('error', () => reject(new Error('CDP websocket failed')));
    });

    const cdp = new CdpClient(socket);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Page.navigate', { url: APP_URL });
    await sleep(500);

    await cdp.evaluate(`
      new Promise((resolve, reject) => {
        const started = Date.now();
        const tick = () => {
          const ready = document.querySelector('[aria-label="Decline above"]');
          const alert = document.querySelector('[role="alert"]');
          if (ready && document.querySelectorAll('svg').length >= 2) {
            resolve(true);
            return;
          }
          if (alert) {
            reject(new Error(alert.textContent || 'dataset error'));
            return;
          }
          if (Date.now() - started > 120000) {
            reject(new Error('timed out waiting for console'));
            return;
          }
          setTimeout(tick, 250);
        };
        tick();
      })
    `);

    const box = await cdp.evaluate(`(() => {
      const thumb = document.querySelector('[role="slider"][aria-label="Decline above"]');
      if (!(thumb instanceof HTMLElement)) {
        throw new Error('decline thumb missing');
      }
      thumb.focus();
      const rect = thumb.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    })()`);

    await cdp.send('Tracing.start', {
      transferMode: 'ReportEvents',
      traceConfig: {
        recordMode: 'recordAsMuchAsPossible',
        includedCategories: [
          'devtools.timeline',
          'disabled-by-default-devtools.timeline',
          'disabled-by-default-devtools.timeline.frame',
          'blink.user_timing',
        ],
      },
    });

    await cdp.evaluate(`
      window.__frameDeltas = [];
      window.__rafStop = false;
      let last = performance.now();
      const loop = (now) => {
        window.__frameDeltas.push(now - last);
        last = now;
        if (!window.__rafStop) {
          requestAnimationFrame(loop);
        }
      };
      requestAnimationFrame(loop);
      true
    `);

    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: box.x,
      y: box.y,
      button: 'left',
      buttons: 1,
      clickCount: 1,
    });

    for (let i = 0; i < MOVES; i += 1) {
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: box.x + (i + 1) * 2,
        y: box.y,
        button: 'left',
        buttons: 1,
      });
    }

    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: box.x + MOVES * 2,
      y: box.y,
      button: 'left',
      buttons: 0,
      clickCount: 1,
    });

    await sleep(80);
    await cdp.evaluate(`window.__rafStop = true`);
    await sleep(40);

    const rAFDeltas = await cdp.evaluate(`window.__frameDeltas`);
    const after = await cdp.evaluate(`({
      inputs: [...document.querySelectorAll('input[type="number"]')].map((el) => el.value),
      svgCount: document.querySelectorAll('svg').length,
    })`);

    const tracingDone = cdp.waitForTracingComplete(15000);
    await cdp.send('Tracing.end');
    await tracingDone;

    const names = new Map();
    for (const event of cdp.traceEvents) {
      const name = event.name ?? 'unknown';
      names.set(name, (names.get(name) ?? 0) + 1);
    }

    const droppedFrameEvents = cdp.traceEvents.filter((event) => event.name === 'DroppedFrame');
    const drawFrames = cdp.traceEvents.filter((event) => event.name === 'DrawFrame');
    const mainFrames = cdp.traceEvents.filter((event) => event.name === 'BeginMainThreadFrame');
    const fireAnimation = cdp.traceEvents.filter(
      (event) => event.name === 'FireAnimationFrame' && typeof event.dur === 'number',
    );
    const fireDurations = fireAnimation.map((event) => event.dur / 1000);

    const dragRaf = Array.isArray(rAFDeltas) ? rAFDeltas.slice(1) : [];

    const summary = {
      after,
      rAF: summarize(dragRaf),
      fireAnimationFrame: fireDurations.length > 0 ? summarize(fireDurations) : null,
      trace: {
        eventCount: cdp.traceEvents.length,
        droppedFrameEvents: droppedFrameEvents.length,
        drawFrameEvents: drawFrames.length,
        beginMainThreadFrame: mainFrames.length,
        topNames: [...names.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 20),
      },
    };

    console.log(`FRAME_TIMING ${JSON.stringify(summary)}`);
    console.log(`RAF_SAMPLES ${dragRaf.map((ms) => Number(ms).toFixed(2)).join(',')}`);

    socket.close();
  } finally {
    chrome.kill('SIGKILL');
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
