import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROJECT_ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
export const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

export async function waitFor(check, { timeout = 5000, interval = 40, label = 'condition' } = {}) {
  const deadline = Date.now() + timeout;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(interval);
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`);
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mp4': 'video/mp4',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
};

export async function startFixtureServer() {
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url || '/', 'http://127.0.0.1');
      if (url.pathname === '/favicon.ico') {
        response.writeHead(204);
        response.end();
        return;
      }
      if (url.pathname === '/') {
        response.writeHead(302, { Location: '/tests/fixtures/demo.html' });
        response.end();
        return;
      }

      let relativePath = null;
      if (url.pathname === '/media/sintel-trailer.mp4') {
        relativePath = 'tests/fixtures/downloads/sintel-trailer.mp4';
      } else if (url.pathname.startsWith('/tests/fixtures/')) {
        relativePath = decodeURIComponent(url.pathname.slice(1));
      }
      if (!relativePath) {
        response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Not found');
        return;
      }

      const filePath = path.resolve(PROJECT_ROOT, relativePath);
      if (!filePath.startsWith(`${PROJECT_ROOT}${path.sep}`)) {
        response.writeHead(403);
        response.end('Forbidden');
        return;
      }

      const [data, fileStat] = await Promise.all([readFile(filePath), stat(filePath)]);
      const contentType = MIME_TYPES[path.extname(filePath)] || 'application/octet-stream';
      const baseHeaders = {
        'Content-Type': contentType,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store',
      };
      const range = request.headers.range;

      if (range && contentType.startsWith('video/')) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range);
        if (match) {
          let start;
          let end;
          if (match[1] === '') {
            const suffixLength = Number(match[2]);
            start = Math.max(0, fileStat.size - suffixLength);
            end = fileStat.size - 1;
          } else {
            start = Number(match[1]);
            end = match[2] === '' ? fileStat.size - 1 : Math.min(Number(match[2]), fileStat.size - 1);
          }
          if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && start <= end && start < fileStat.size) {
            const chunk = data.subarray(start, end + 1);
            response.writeHead(206, {
              ...baseHeaders,
              'Content-Range': `bytes ${start}-${end}/${fileStat.size}`,
              'Content-Length': String(chunk.length),
            });
            response.end(request.method === 'HEAD' ? undefined : chunk);
            return;
          }
          response.writeHead(416, { 'Content-Range': `bytes */${fileStat.size}` });
          response.end();
          return;
        }
      }

      response.writeHead(200, { ...baseHeaders, 'Content-Length': String(data.length) });
      response.end(request.method === 'HEAD' ? undefined : data);
    } catch (error) {
      response.writeHead(error && error.code === 'ENOENT' ? 404 : 500, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end(error && error.code === 'ENOENT' ? 'Not found' : `Server error: ${error.message}`);
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  return {
    server,
    port: address.port,
    origin: `http://127.0.0.1:${address.port}`,
    async close() {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

function findBrowserExecutable() {
  const candidates = [
    process.env.EDGE_PATH,
    process.env.CHROME_PATH,
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) throw new Error('No Chromium browser found. Set CHROME_PATH or EDGE_PATH.');
  return found;
}

export async function launchBrowser({ extensionPath, keepProfile = false } = {}) {
  const executable = findBrowserExecutable();
  const profileDir = await mkdtemp(path.join(os.tmpdir(), 'wheelseek-e2e-'));
  const args = [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`,
    `--disable-extensions-except=${extensionPath}`,
    `--load-extension=${extensionPath}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-default-apps',
    '--disable-sync',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--autoplay-policy=no-user-gesture-required',
    'about:blank',
  ];

  let stderr = '';
  const child = spawn(executable, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  child.stderr.on('data', (chunk) => {
    if (stderr.length < 60000) stderr += chunk.toString();
  });
  const earlyExit = new Promise((resolve) => {
    child.once('error', (error) => resolve({ error }));
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });

  const portFile = path.join(profileDir, 'DevToolsActivePort');
  let portData = null;
  try {
    await waitFor(
      async () => {
        const exited = await Promise.race([earlyExit, sleep(0).then(() => null)]);
        if (exited) {
          throw new Error(`Browser exited early: ${JSON.stringify(exited)}\n${stderr.slice(-3000)}`);
        }
        try {
          const content = await readFile(portFile, 'utf8');
          const [portLine, browserPath] = content.trim().split('\n');
          if (portLine && browserPath) {
            portData = { port: Number(portLine), browserPath };
            return true;
          }
        } catch (_error) {
          // DevToolsActivePort is written once the debugging endpoint is ready.
        }
        return false;
      },
      { timeout: 20000, interval: 100, label: 'DevToolsActivePort' },
    );
  } catch (error) {
    child.kill('SIGTERM');
    if (!keepProfile) await rm(profileDir, { recursive: true, force: true });
    throw error;
  }

  const { port, browserPath } = portData;
  const baseUrl = `http://127.0.0.1:${port}`;
  const browserWsUrl = `ws://127.0.0.1:${port}${browserPath}`;

  async function findExtensionId() {
    let found = null;
    await waitFor(
      async () => {
        for (const name of ['Secure Preferences', 'Preferences']) {
          try {
            const raw = await readFile(path.join(profileDir, 'Default', name), 'utf8');
            const parsed = JSON.parse(raw);
            const settings = parsed?.extensions?.settings || {};
            for (const [id, entry] of Object.entries(settings)) {
              if (entry && entry.path && path.resolve(entry.path) === path.resolve(extensionPath)) {
                found = id;
                return true;
              }
            }
          } catch (_error) {
            // The preferences files are created shortly after startup.
          }
        }
        return false;
      },
      { timeout: 10000, interval: 100, label: 'WheelSeek extension registration' },
    );
    return found;
  }

  let extensionId = null;
  try {
    extensionId = await findExtensionId();
  } catch (error) {
    child.kill('SIGTERM');
    if (!keepProfile) await rm(profileDir, { recursive: true, force: true });
    throw error;
  }

  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    child.kill('SIGTERM');
    await Promise.race([new Promise((resolve) => child.once('exit', resolve)), sleep(2500)]);
    if (child.exitCode === null) child.kill('SIGKILL');
    await sleep(100);
    if (!keepProfile) await rm(profileDir, { recursive: true, force: true });
  }

  return {
    executable,
    child,
    profileDir,
    port,
    baseUrl,
    browserWsUrl,
    extensionId,
    stderr: () => stderr,
    async close() {
      await close();
    },
  };
}

export class Cdp {
  constructor(webSocketUrl) {
    this.webSocketUrl = webSocketUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.closed = false;
    this.closeWaiters = [];
  }

  static async connect(webSocketUrl) {
    const client = new Cdp(webSocketUrl);
    client.ws = new WebSocket(webSocketUrl);
    await new Promise((resolve, reject) => {
      client.ws.addEventListener('open', resolve, { once: true });
      client.ws.addEventListener('error', () => reject(new Error(`WebSocket connection failed: ${webSocketUrl}`)), {
        once: true,
      });
    });
    client.ws.addEventListener('message', (event) => client.handleMessage(event));
    client.ws.addEventListener('close', () => {
      client.closed = true;
      for (const task of client.pending.values()) {
        task.reject(new Error('DevTools connection closed'));
      }
      client.pending.clear();
      for (const waiter of client.closeWaiters) waiter();
    });
    return client;
  }

  handleMessage(event) {
    let message;
    try {
      message = JSON.parse(String(event.data));
    } catch (_error) {
      return;
    }
    if (message.id) {
      const task = this.pending.get(message.id);
      if (!task) return;
      this.pending.delete(message.id);
      if (message.error) task.reject(new Error(`${task.method}: ${message.error.message || JSON.stringify(message.error)}`));
      else task.resolve(message.result);
      return;
    }
    if (!message.method) return;
    for (const listener of [...(this.listeners.get(message.method) || [])]) {
      try {
        listener(message.params, message.sessionId);
      } catch (error) {
        console.error(`CDP listener for ${message.method} failed`, error);
      }
    }
  }

  send(method, params = {}) {
    if (this.closed) return Promise.reject(new Error(`DevTools connection is closed (${method})`));
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, listener) {
    const list = this.listeners.get(method) || [];
    list.push(listener);
    this.listeners.set(method, list);
    return () => {
      const current = this.listeners.get(method) || [];
      const next = current.filter((candidate) => candidate !== listener);
      if (next.length) this.listeners.set(method, next);
      else this.listeners.delete(method);
    };
  }

  waitEvent(method, { predicate = null, timeout = 10000 } = {}) {
    return new Promise((resolve, reject) => {
      let unsubscribe = () => {};
      const timer = setTimeout(() => {
        unsubscribe();
        reject(new Error(`Timed out waiting for event ${method}`));
      }, timeout);
      unsubscribe = this.on(method, (params) => {
        if (predicate && !predicate(params)) return;
        clearTimeout(timer);
        unsubscribe();
        resolve(params);
      });
    });
  }

  async evaluate(expression, { awaitPromise = true, returnByValue = true, userGesture = false, contextId } = {}) {
    const params = { expression, awaitPromise, returnByValue, userGesture };
    if (contextId !== undefined) params.contextId = contextId;
    const response = await this.send('Runtime.evaluate', params);
    if (response.exceptionDetails) {
      const details = response.exceptionDetails;
      const description = details.exception?.description || details.text || JSON.stringify(details);
      throw new Error(`Evaluation failed: ${description}`);
    }
    return response.result?.value;
  }

  close() {
    if (!this.closed) {
      try {
        this.ws.close();
      } catch (_error) {
        // The socket may already be closed.
      }
    }
  }
}

export async function openPage(browser, { url = 'about:blank', width = 1200, height = 800 } = {}) {
  const response = await fetch(`${browser.baseUrl}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
  if (!response.ok) throw new Error(`Could not create page target: HTTP ${response.status}`);
  const target = await response.json();
  const cdp = await Cdp.connect(target.webSocketDebuggerUrl);
  const errors = [];

  cdp.on('Runtime.exceptionThrown', (params) => {
    const details = params?.exceptionDetails;
    errors.push(details?.exception?.description || details?.text || 'Uncaught page exception');
  });
  cdp.on('Runtime.consoleAPICalled', (params) => {
    if (params.type === 'error') {
      errors.push(params.args?.map((arg) => arg.value || arg.description || '').join(' ') || 'console.error');
    }
  });
  cdp.on('Log.entryAdded', (params) => {
    if (params.entry?.level === 'error') errors.push(params.entry.text || 'Log error');
  });

  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });

  return {
    id: target.id,
    target,
    cdp,
    errors,
    async navigate(nextUrl) {
      const loaded = cdp.waitEvent('Page.loadEventFired', { timeout: 20000 }).catch(() => null);
      await cdp.send('Page.navigate', { url: nextUrl });
      await loaded;
    },
    async setViewport(nextWidth, nextHeight) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: nextWidth,
        height: nextHeight,
        deviceScaleFactor: 1,
        mobile: false,
      });
    },
    async screenshot({ format = 'png', captureBeyondViewport = false, fromSurface = true } = {}) {
      const result = await cdp.send('Page.captureScreenshot', {
        format,
        fromSurface,
        captureBeyondViewport,
      });
      return Buffer.from(result.data, 'base64');
    },
    async close() {
      cdp.close();
      try {
        await fetch(`${browser.baseUrl}/json/close/${target.id}`);
      } catch (_error) {
        // Closing the browser soon afterwards makes this cleanup best-effort.
      }
    },
  };
}
