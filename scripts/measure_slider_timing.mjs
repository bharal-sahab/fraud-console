/**
 * Measures slider-tick User Timing (`policy-update`) in Chromium against a
 * running Next server with the 250k artifact loaded. This is the same
 * User Timing track the Performance panel shows — not an architecture estimate.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const APP_URL = process.env.APP_URL ?? 'http://127.0.0.1:3001/';
const DEBUG_PORT = Number(process.env.CDP_PORT ?? 9229);
const TICKS = Number(process.env.SLIDER_TICKS ?? 40);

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
    this.socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data));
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
}

function launchChrome() {
  const userDataDir = mkdtempSync(join(tmpdir(), 'fraud-console-cdp-'));
  const child = spawn(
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
  return child;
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
    await cdp.send('Performance.enable');
    await cdp.send('Page.navigate', { url: APP_URL });
    await sleep(500);

    await cdp.evaluate(`
      new Promise((resolve, reject) => {
        const started = Date.now();
        const tick = () => {
          const ready = document.querySelector('[aria-label="Decline above"]');
          const alert = document.querySelector('[role="alert"]');
          if (ready) {
            const chartsReady = document.querySelectorAll('svg').length >= 2;
            if (chartsReady) {
              resolve(true);
              return;
            }
          }
          if (alert) {
            reject(new Error(alert.textContent || 'dataset error'));
            return;
          }
          if (Date.now() - started > 120000) {
            reject(new Error('timed out waiting for F1 slider after dataset load'));
            return;
          }
          setTimeout(tick, 250);
        };
        tick();
      })
    `);

    await cdp.evaluate(`
      performance.clearMarks();
      performance.clearMeasures();
      true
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

    console.error(`SLIDER_THUMB ${JSON.stringify(box)}`);

    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: box.x,
      y: box.y,
      button: 'left',
      buttons: 1,
      clickCount: 1,
    });

    for (let i = 0; i < TICKS; i += 1) {
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: box.x + (i + 1) * 3,
        y: box.y,
        button: 'left',
        buttons: 1,
      });
      await sleep(16);
    }

    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: box.x + TICKS * 3,
      y: box.y,
      button: 'left',
      buttons: 0,
      clickCount: 1,
    });

    await sleep(200);

    const after = await cdp.evaluate(`({
      inputs: [...document.querySelectorAll('input[type="number"]')].map((el) => el.value),
      svgCount: document.querySelectorAll('svg').length,
      markCount: performance.getEntriesByType('mark').length,
      measureCount: performance.getEntriesByType('measure').length,
      measureNames: performance.getEntriesByType('measure').map((entry) => entry.name),
    })`);
    console.error(`SLIDER_AFTER ${JSON.stringify(after)}`);

    const durations = await cdp.evaluate(`
      performance.getEntriesByName('policy-update', 'measure').map((entry) => entry.duration)
    `);

    if (!Array.isArray(durations) || durations.length === 0) {
      throw new Error('No policy-update User Timing measures recorded');
    }

    const sorted = [...durations].sort((a, b) => a - b);
    const summary = {
      n: sorted.length,
      p50_ms: Number(percentile(sorted, 50).toFixed(3)),
      p95_ms: Number(percentile(sorted, 95).toFixed(3)),
      max_ms: Number((sorted[sorted.length - 1] ?? 0).toFixed(3)),
      min_ms: Number((sorted[0] ?? 0).toFixed(3)),
    };

    console.log(`SLIDER_TIMING ${JSON.stringify(summary)}`);
    console.log(`SLIDER_TIMING_SAMPLES ${sorted.map((ms) => ms.toFixed(3)).join(',')}`);

    socket.close();
  } finally {
    chrome.kill('SIGKILL');
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
