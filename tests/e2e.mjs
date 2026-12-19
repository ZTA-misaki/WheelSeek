import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  PROJECT_ROOT,
  launchBrowser,
  openPage,
  sleep,
  startFixtureServer,
  waitFor,
} from './support/harness.mjs';

const require = createRequire(import.meta.url);
const Core = require('../shared.js');

const DOCS_ROOT = path.join(PROJECT_ROOT, 'docs');
const ARTIFACTS_ROOT = path.join(PROJECT_ROOT, 'tests', 'artifacts');
const EXTENSION_DIR = process.env.WHEELSEEK_EXTENSION_DIR
  ? path.resolve(process.env.WHEELSEEK_EXTENSION_DIR)
  : PROJECT_ROOT;
const defaults = Core.createDefaultSettings();

let server;
let browser;
let page;
let popup;
let storageSettings = Core.createDefaultSettings();
let browserVersion = null;
let currentScenario = 'setup';
const outcomes = [];
const startedAt = new Date();

function scenarioLog(name) {
  currentScenario = name;
  console.log(`\n▶ ${name}`);
}

async function runScenario(name, body) {
  scenarioLog(name);
  const started = Date.now();
  try {
    await body();
    outcomes.push({ name, ok: true, durationMs: Date.now() - started });
    console.log(`  ✓ pass (${Date.now() - started} ms)`);
  } catch (error) {
    outcomes.push({
      name,
      ok: false,
      durationMs: Date.now() - started,
      error: error.stack || String(error),
    });
    throw error;
  }
}

function pointInRect(point, rect, padding = 0) {
  return (
    point.x >= rect.left + padding &&
    point.x <= rect.left + rect.width - padding &&
    point.y >= rect.top + padding &&
    point.y <= rect.top + rect.height - padding
  );
}

function centerOf(rect) {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

async function getPageState() {
  return page.cdp.evaluate('window.__state()');
}

async function elementRect(selector) {
  const rect = await page.cdp.evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (!element) return null;
    const box = element.getBoundingClientRect();
    return { left: box.left, top: box.top, width: box.width, height: box.height };
  })()`);
  assert.ok(rect, `element not found: ${selector}`);
  return rect;
}

async function wheelAt(x, y, deltaY = 100, { modifiers = 0 } = {}) {
  await page.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await page.cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseWheel',
    x,
    y,
    deltaX: 0,
    deltaY,
    modifiers,
    pointerType: 'mouse',
  });
}

async function clickAt(x, y) {
  await page.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await page.cdp.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x,
    y,
    button: 'left',
    buttons: 1,
    clickCount: 1,
  });
  await page.cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x,
    y,
    button: 'left',
    buttons: 0,
    clickCount: 1,
  });
}

async function setSettings(overrides = {}) {
  storageSettings = Core.normalizeSettings({ ...defaults, ...overrides });
  await popup.cdp.evaluate(
    `chrome.storage.sync.set({ settings: ${JSON.stringify(storageSettings)} }).then(() => true)`,
  );
  await sleep(140);
  return storageSettings;
}

async function prepareVideo(time = 10) {
  await page.cdp.evaluate(`(async () => {
    if (document.fullscreenElement) {
      try { await document.exitFullscreen(); } catch (_error) {}
    }
    window.__video.pause();
    window.scrollTo(0, 0);
    return await window.__seekTo(${Number(time)});
  })()`);
  await sleep(100);
  const state = await getPageState();
  assert.equal(state.fullscreen, false, 'fullscreen should be off after prepareVideo');
  assert.ok(Math.abs(state.scrollY) < 2, `scrollY should be reset, got ${state.scrollY}`);
  assert.ok(Math.abs(state.currentTime - time) < 0.003, `currentTime should be ${time}, got ${state.currentTime}`);
  assert.equal(state.paused, true, 'video should be paused after prepareVideo');
  return state;
}

async function waitForCurrentTime(expected, tolerance = 0.02, timeout = 1800) {
  return waitFor(
    async () => {
      const state = await getPageState();
      return Math.abs(state.currentTime - expected) <= tolerance ? state : null;
    },
    { timeout, label: `currentTime ≈ ${expected}` },
  );
}

async function waitForToastVisible() {
  return waitFor(
    async () => {
      const state = await getPageState();
      return state.toast && state.toast.open && state.toast.visible ? state : null;
    },
    { timeout: 1500, label: 'seek toast visible' },
  );
}

async function waitForToastClosed() {
  return waitFor(
    async () => {
      const state = await getPageState();
      return !state.toast || !state.toast.open ? state : null;
    },
    { timeout: 3500, label: 'seek toast closed' },
  );
}

async function popupUi() {
  return popup.cdp.evaluate(`(() => {
    const q = (selector) => document.querySelector(selector);
    const pressed = (selector) => q(selector).getAttribute('aria-pressed') === 'true';
    return {
      documentLang: document.documentElement.lang,
      documentTitle: document.title,
      language: q('#language').value,
      enabled: q('#enabledToggle').checked,
      masterText: q('#masterText').textContent,
      configDisabled: q('#configFieldset').disabled,
      unit: pressed('#unitFrames') ? 'frames' : 'seconds',
      stepValue: q('#stepValue').value,
      stepUnit: q('#stepUnit').textContent,
      stepValueLabel: q('#stepValueLabel').textContent,
      stepInvalid: q('#stepValue').getAttribute('aria-invalid') === 'true',
      frameHidden: q('#frameOptions').hidden,
      frameRate: q('#frameRate').value,
      modifier: q('#modifier').value,
      dirBackward: pressed('#dirBackward'),
      pauseChecked: q('#pauseOnFrameStep').checked,
      pauseDisabled: q('#pauseOnFrameStep').disabled,
      pauseUnavailable: q('#pauseOption').classList.contains('is-unavailable'),
      toastChecked: q('#showToast').checked,
      hint: q('#stepHint').textContent,
      saveState: q('#saveState').dataset.state,
      saveText: q('#saveText').textContent,
      resetText: q('#resetButton').textContent,
      presets: [...document.querySelectorAll('.preset-button')].map((button) => ({
        value: button.dataset.value,
        label: button.textContent,
        active: button.classList.contains('is-active'),
      })),
      contentHeight: Math.ceil(q('.app').getBoundingClientRect().height),
      height: document.documentElement.scrollHeight,
      width: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
    };
  })()`);
}

async function readPopupSettings() {
  return popup.cdp.evaluate('chrome.storage.sync.get("settings").then((result) => result.settings)');
}

async function waitForSaved() {
  await waitFor(
    async () => {
      const result = await popup.cdp.evaluate(
        '({ state: document.getElementById("saveState").dataset.state, text: document.getElementById("saveText").textContent })',
      );
      return result.state === 'saved' ? result : null;
    },
    { timeout: 2500, label: 'popup save status' },
  );
  return readPopupSettings();
}

async function popupClick(selector) {
  await popup.cdp.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
}

async function popupSetSelect(selector, value) {
  await popup.cdp.evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    element.value = ${JSON.stringify(String(value))};
    element.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
}

async function popupSetInput(selector, value) {
  await popup.cdp.evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    element.value = ${JSON.stringify(String(value))};
    element.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
}

async function popupBlur(selector) {
  await popup.cdp.evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    element.focus();
    element.blur();
  })()`);
}

async function waitForPopupReady() {
  await waitFor(
    async () => {
      const ready = await popup.cdp.evaluate(`(() => {
        const status = document.getElementById('saveState');
        return Boolean(
          status &&
          ['saved', 'error'].includes(status.dataset.state) &&
          document.querySelectorAll('.preset-button').length === 5
        );
      })()`);
      return ready;
    },
    { timeout: 5000, label: 'popup ready' },
  );
}

async function reloadPopup() {
  const loaded = popup.cdp.waitEvent('Page.loadEventFired', { timeout: 15000 }).catch(() => null);
  await popup.cdp.send('Page.reload', { ignoreCache: true });
  await loaded;
  await waitForPopupReady();
}

async function capturePopup(fileName, height) {
  await popup.cdp.evaluate('document.fonts.ready.then(() => true)');
  await sleep(80);
  await popup.setViewport(384, height);
  await sleep(100);
  const screenshot = await popup.screenshot();
  await writeFile(path.join(DOCS_ROOT, fileName), screenshot);
  await popup.setViewport(384, 600);
  await sleep(80);
}

async function assertPopupErrorsAreClear() {
  assert.deepEqual(popup.errors, [], `popup console errors: ${popup.errors.join('\n')}`);
}

async function main() {
  await mkdir(DOCS_ROOT, { recursive: true });
  await mkdir(ARTIFACTS_ROOT, { recursive: true });

  server = await startFixtureServer();
  browser = await launchBrowser({ extensionPath: EXTENSION_DIR });
  console.log(`Extension directory: ${EXTENSION_DIR}`);
  const versionInfo = await (await fetch(`${browser.baseUrl}/json/version`)).json();
  browserVersion = versionInfo.Browser || 'unknown Chromium version';
  console.log(`Browser: ${browserVersion} (${browser.executable})`);
  console.log(`Extension ID: ${browser.extensionId}`);
  console.log(`Fixture origin: ${server.origin}`);

  popup = await openPage(browser, {
    url: `chrome-extension://${browser.extensionId}/popup.html`,
    width: 384,
    height: 600,
  });
  await waitForPopupReady();

  page = await openPage(browser, { width: 1200, height: 800 });
  await page.cdp.send('Page.bringToFront');
  await page.cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await page.navigate(`${server.origin}/tests/fixtures/demo.html`);
  await waitFor(
    async () =>
      page.cdp.evaluate(
        "Boolean(window.__video && window.__ready && window.__state && document.readyState === 'complete')",
      ),
    { timeout: 15000, label: 'test video page' },
  );
  await page.cdp.evaluate('window.__ready');
  await waitFor(async () => (await getPageState()).readyState >= 2, { timeout: 10000, label: 'video readyState' });

  await runScenario('01 · fixture and initial video state', async () => {
    const state = await getPageState();
    assert.equal(await page.cdp.evaluate('document.title'), 'WheelSeek 测试视频');
    assert.ok(state.duration > 52 && state.duration < 53, `unexpected duration: ${state.duration}`);
    assert.equal(state.paused, true);
    assert.ok(state.rect.width > 700, `video should be large enough to hit, got ${state.rect.width}`);
    assert.ok(state.rect.height > 350);
    assert.equal(state.fullscreen, false);
    assert.equal(state.scrollY, 0);
    const prepared = await prepareVideo(10);
    assert.ok(prepared.frame.mediaTime !== null, 'requestVideoFrameCallback should deliver a frame after a seek');
  });

  await runScenario('02 · default seconds mode steps 5s forward and back', async () => {
    await setSettings();
    const prepared = await prepareVideo(10);
    const point = centerOf(prepared.rect);
    await wheelAt(point.x, point.y, 100);
    let state = await waitForCurrentTime(15, 0.01);
    state = await waitForToastVisible();
    assert.equal(state.toast.open, true);
    assert.equal(state.toast.title, '快进 5 秒');
    assert.ok(state.toast.time.startsWith('00:15 / 00:52'), `unexpected toast time: ${state.toast.time}`);
    assert.ok(Math.abs(state.scrollY) < 1, 'wheel over video must not scroll the page');
    assert.equal(state.pageWheelEvents, 0, 'page-level wheel listeners must not see a consumed event');

    await wheelAt(point.x, point.y, -100);
    state = await waitForCurrentTime(10, 0.01);
    await waitFor(
      async () => {
        const latest = await getPageState();
        return latest.toast && latest.toast.title === '快退 5 秒' ? latest : null;
      },
      { timeout: 1200, label: 'backward toast text' },
    );
    assert.equal((await getPageState()).toast.title, '快退 5 秒');
    assert.ok(Math.abs((await getPageState()).scrollY) < 1);
    await waitForToastClosed();
  });

  await runScenario('03 · pointer outside the video keeps native page scrolling', async () => {
    const prepared = await prepareVideo(10);
    const side = centerOf(await elementRect('#sidePanel'));
    assert.equal(pointInRect(side, prepared.rect), false, 'side panel should be outside the video rect');
    await wheelAt(side.x, side.y, 120);
    const scrolled = await waitFor(
      async () => {
        const state = await getPageState();
        return state.scrollY > 5 ? state : null;
      },
      { timeout: 1800, label: 'native page scroll outside video' },
    );
    assert.ok(Math.abs(scrolled.currentTime - 10) < 0.02, 'time must not change outside the video');
    assert.equal(scrolled.scrollY > 5, true);
    assert.ok(scrolled.pageWheelEvents > 0, 'page wheel listener should still run outside the video');
    await prepareVideo(10);
  });

  await runScenario('04 · overlay controls inside the video area still seek', async () => {
    const prepared = await prepareVideo(10);
    const button = centerOf(await elementRect('#fullscreenButton'));
    assert.equal(pointInRect(button, prepared.rect), true, 'overlay button should cover the video rect');
    await wheelAt(button.x, button.y, 100);
    const state = await waitForCurrentTime(15, 0.01);
    assert.ok(Math.abs(state.scrollY) < 1, 'overlay wheel should be consumed by WheelSeek');
    assert.equal((await getPageState()).toast.title, '快进 5 秒');
  });

  await runScenario('05 · custom seconds, reversed direction, and setting updates', async () => {
    await setSettings({ seconds: 2.5, invertDirection: true });
    const prepared = await prepareVideo(20);
    const point = centerOf(prepared.rect);
    await wheelAt(point.x, point.y, 100);
    let state = await waitForCurrentTime(17.5, 0.01);
    state = await waitForToastVisible();
    assert.equal(state.toast.title, '快退 2.5 秒');
    await wheelAt(point.x, point.y, -100);
    state = await waitForCurrentTime(20, 0.01);
    assert.equal((await getPageState()).toast.title, '快进 2.5 秒');
    assert.ok(Math.abs(state.scrollY) < 1);
  });

  await runScenario('06 · Alt and Shift modifier gates with passive wheel pass-through', async () => {
    await setSettings({ modifier: 'alt' });
    let prepared = await prepareVideo(10);
    let point = centerOf(prepared.rect);
    await wheelAt(point.x, point.y, 100, { modifiers: 0 });
    const passive = await waitFor(
      async () => {
        const state = await getPageState();
        return state.scrollY > 5 ? state : null;
      },
      { timeout: 1800, label: 'plain wheel outside modifier should scroll' },
    );
    assert.ok(Math.abs(passive.currentTime - 10) < 0.02, 'plain wheel must not seek when Alt is required');

    prepared = await prepareVideo(10);
    point = centerOf(prepared.rect);
    await wheelAt(point.x, point.y, 100, { modifiers: 1 });
    const state = await waitForCurrentTime(15, 0.01);
    assert.ok(Math.abs(state.scrollY) < 1, 'Alt + wheel over video should be consumed');

    await setSettings({ modifier: 'shift' });
    prepared = await prepareVideo(12);
    point = centerOf(prepared.rect);
    await wheelAt(point.x, point.y, 100, { modifiers: 8 });
    const shifted = await waitForCurrentTime(17, 0.02);
    assert.ok(Math.abs(shifted.scrollY) < 1, 'Shift + wheel over video should be consumed');
    assert.equal((await getPageState()).toast.title, '快进 5 秒');
  });

  await runScenario('07 · disabled master switch leaves wheels untouched', async () => {
    await setSettings({ enabled: false });
    const prepared = await prepareVideo(10);
    const point = centerOf(prepared.rect);
    await wheelAt(point.x, point.y, 120);
    const state = await waitFor(
      async () => {
        const current = await getPageState();
        return current.scrollY > 5 ? current : null;
      },
      { timeout: 1800, label: 'disabled WheelSeek native scroll' },
    );
    assert.ok(Math.abs(state.currentTime - 10) < 0.02);
    await setSettings();
  });

  await runScenario('08 · paused frame stepping advances one frame at 24 fps', async () => {
    await setSettings({ unit: 'frames', frames: 1, frameRate: 24, pauseOnFrameStep: true });
    const prepared = await prepareVideo(10);
    const point = centerOf(prepared.rect);
    const beforeFrame = prepared.frame.mediaTime;
    const endLabel = Core.formatClock(prepared.duration, { milliseconds: true });
    assert.ok(Number.isFinite(beforeFrame), 'missing starting frame timestamp');
    await wheelAt(point.x, point.y, 100);
    let state = await waitForCurrentTime(10 + 1 / 24, 0.012);
    state = await waitFor(
      async () => {
        const current = await getPageState();
        return current.frame.mediaTime !== beforeFrame ? current : null;
      },
      { timeout: 1200, label: 'first stepped frame presentation' },
    );
    const forwardDelta = state.frame.mediaTime - beforeFrame;
    assert.ok(Math.abs(forwardDelta - 1 / 24) < 0.003, `one-frame delta was ${forwardDelta}`);
    assert.equal(state.paused, true);
    assert.equal(state.toast.open, true);
    assert.equal(state.toast.title, '快进 1 帧');
    assert.ok(state.toast.time.startsWith('00:10.0'), `unexpected frame toast time ${state.toast.time}`);
    assert.ok(state.toast.time.includes(`/ ${endLabel}`), `unexpected duration label in ${state.toast.time}`);
    assert.ok(Math.abs(state.scrollY) < 1);

    const beforeBack = state.frame.mediaTime;
    await wheelAt(point.x, point.y, -100);
    state = await waitForCurrentTime(10, 0.012);
    state = await waitFor(
      async () => {
        const current = await getPageState();
        return current.frame.mediaTime !== beforeBack ? current : null;
      },
      { timeout: 1200, label: 'backward frame presentation' },
    );
    const backwardDelta = beforeBack - state.frame.mediaTime;
    assert.ok(Math.abs(backwardDelta - 1 / 24) < 0.003, `backward one-frame delta was ${backwardDelta}`);
    assert.equal(state.toast.title, '快退 1 帧');
  });

  await runScenario('09 · multi-frame step and 24 fps remains frame-accurate', async () => {
    await setSettings({ unit: 'frames', frames: 5, frameRate: 24, pauseOnFrameStep: true });
    const prepared = await prepareVideo(12.345);
    const point = centerOf(prepared.rect);
    const beforeFrame = prepared.frame.mediaTime;
    await wheelAt(point.x, point.y, 100);
    await waitForCurrentTime(12.345 + 5 / 24, 0.02);
    const state = await waitFor(
      async () => {
        const current = await getPageState();
        return current.frame.mediaTime !== beforeFrame ? current : null;
      },
      { timeout: 1200, label: 'five-frame step frame presentation' },
    );
    const delta = state.frame.mediaTime - beforeFrame;
    assert.ok(Math.abs(delta - 5 / 24) < 0.004, `five-frame delta was ${delta}`);
    assert.equal(state.toast.title, '快进 5 帧');
  });

  await runScenario('10 · frame step auto-pauses a playing video', async () => {
    await setSettings({ unit: 'frames', frames: 1, frameRate: 24, pauseOnFrameStep: true });
    const prepared = await prepareVideo(10);
    const point = centerOf(prepared.rect);
    await page.cdp.evaluate('window.__play()');
    await waitFor(
      async () => {
        const state = await getPageState();
        return !state.paused && state.currentTime > 10.05 ? state : null;
      },
      { timeout: 2500, label: 'video playback before frame wheel' },
    );
    const before = await getPageState();
    await wheelAt(point.x, point.y, 100);
    const after = await waitFor(
      async () => {
        const state = await getPageState();
        return state.paused ? state : null;
      },
      { timeout: 1800, label: 'auto-pause after frame step' },
    );
    assert.ok(after.currentTime > before.currentTime, 'automatic pause must still step forward');
    assert.ok(after.currentTime - before.currentTime < 0.3, 'frame step should occur close to the wheel gesture');
    assert.ok(after.toast.time.includes('已暂停'), `toast should mention pause: ${after.toast.time}`);
  });

  await runScenario('11 · frame auto-pause can be disabled', async () => {
    await setSettings({ unit: 'frames', frames: 1, frameRate: 24, pauseOnFrameStep: false });
    const prepared = await prepareVideo(10);
    const point = centerOf(prepared.rect);
    await page.cdp.evaluate('window.__play()');
    await waitFor(
      async () => {
        const state = await getPageState();
        return !state.paused && state.currentTime > 10.05 ? state : null;
      },
      { timeout: 2500, label: 'playing before non-pausing frame step' },
    );
    const before = await getPageState();
    await wheelAt(point.x, point.y, 100);
    const after = await waitFor(
      async () => {
        const state = await getPageState();
        return state.currentTime > before.currentTime + 0.03 ? state : null;
      },
      { timeout: 1200, label: 'playing frame step' },
    );
    assert.equal(after.paused, false, 'pauseOnFrameStep=false must keep playback running');
    await page.cdp.evaluate('window.__pause()');
  });

  await runScenario('12 · container fullscreen takes over wheels outside the video rectangle', async () => {
    await setSettings();
    await prepareVideo(10);
    const fullscreenButton = centerOf(await elementRect('#fullscreenButton'));
    await clickAt(fullscreenButton.x, fullscreenButton.y);
    let state = await waitFor(
      async () => {
        const current = await getPageState();
        return current.fullscreen && current.fullscreenId === 'player' ? current : null;
      },
      { timeout: 2500, label: 'container fullscreen' },
    );
    await sleep(200);
    const layout = await page.cdp.evaluate(`(() => {
      const read = (selector) => {
        const r = document.querySelector(selector).getBoundingClientRect();
        return { left: r.left, top: r.top, width: r.width, height: r.height };
      };
      return {
        player: read('#player'), video: read('#mainVideo'), voidArea: read('#fsVoid'),
        innerWidth: window.innerWidth, innerHeight: window.innerHeight,
      };
    })()`);
    assert.ok(layout.player.width > 1000, `fullscreen player width: ${layout.player.width}`);
    assert.ok(layout.player.height > 600, `fullscreen player height: ${layout.player.height}`);
    assert.ok(layout.voidArea.width > 100, `fullscreen void width: ${layout.voidArea.width}`);
    const voidPoint = centerOf(layout.voidArea);
    assert.equal(pointInRect(voidPoint, layout.video), false, 'fullscreen void should be outside the video rect');
    await wheelAt(voidPoint.x, voidPoint.y, 100);
    state = await waitForCurrentTime(15, 0.01);
    assert.ok(Math.abs(state.scrollY) < 1);
    state = await waitForToastVisible();
    assert.equal(state.toast.title, '快进 5 秒');
    await writeFile(path.join(ARTIFACTS_ROOT, 'fullscreen-toast.png'), await page.screenshot());
    await page.cdp.evaluate('document.exitFullscreen()');
    await waitFor(
      async () => {
        const current = await getPageState();
        return !current.fullscreen ? current : null;
      },
      { timeout: 2500, label: 'exit container fullscreen' },
    );
  });

  await runScenario('13 · native video fullscreen also steps and shows feedback', async () => {
    await setSettings();
    const prepared = await prepareVideo(10);
    const nativeFullscreenButton = centerOf(await elementRect('#nativeFullscreenButton'));
    await clickAt(nativeFullscreenButton.x, nativeFullscreenButton.y);
    await waitFor(
      async () => {
        const current = await getPageState();
        return current.fullscreen && current.fullscreenId === 'mainVideo' ? current : null;
      },
      { timeout: 2500, label: 'native video fullscreen' },
    );
    await sleep(200);
    const rect = await getPageState().then((state) => state.rect);
    const point = centerOf(rect);
    await wheelAt(point.x, point.y, 100);
    const state = await waitForCurrentTime(15, 0.01);
    assert.ok(state.fullscreen, 'video should still be fullscreen');
    const toastState = await waitForToastVisible();
    assert.equal(toastState.toast.title, '快进 5 秒');
    await writeFile(path.join(ARTIFACTS_ROOT, 'native-fullscreen-toast.png'), await page.screenshot());
    await page.cdp.evaluate('document.exitFullscreen()');
    await waitFor(
      async () => {
        const current = await getPageState();
        return !current.fullscreen ? current : null;
      },
      { timeout: 2500, label: 'exit native fullscreen' },
    );
    void prepared;
  });

  await runScenario('14 · automatic frame rate is learned from playback', async () => {
    await setSettings({ unit: 'frames', frames: 1, frameRate: 'auto', pauseOnFrameStep: true });
    await page.navigate(`${server.origin}/tests/fixtures/demo.html?auto-fps=1`);
    await waitFor(
      async () =>
        page.cdp.evaluate(
          "Boolean(window.__video && window.__ready && window.__state && document.readyState === 'complete')",
        ),
      { timeout: 15000, label: 'auto-FPS fixture page' },
    );
    await page.cdp.evaluate('window.__ready');
    await waitFor(async () => (await getPageState()).readyState >= 2, { timeout: 10000, label: 'auto-FPS video ready' });
    await prepareVideo(10);
    await page.cdp.evaluate('window.__play()');
    await waitFor(
      async () => {
        const state = await getPageState();
        return !state.paused && state.currentTime > 10.4 ? state : null;
      },
      { timeout: 3000, label: 'playback before auto-FPS step' },
    );
    await page.cdp.evaluate('window.__pause()');
    await sleep(100);
    const state = await getPageState();
    const anchorPts = state.frame.mediaTime;
    assert.ok(Number.isFinite(anchorPts), 'playback should have delivered a frame timestamp');

    // Start exactly at a known frame boundary. With no learned FPS the 30 fps
    // fallback would stay on this frame, so advancing proves auto-detection
    // measured the real 24 fps stream during playback.
    await page.cdp.evaluate(`window.__seekTo(${anchorPts})`);
    await waitFor(
      async () => {
        const current = await getPageState();
        return Math.abs(current.currentTime - anchorPts) < 0.002 &&
          Math.abs(current.frame.mediaTime - anchorPts) < 0.002
          ? current
          : null;
      },
      { timeout: 1500, label: 'seek to measured frame boundary' },
    );
    const before = await getPageState();
    const point = centerOf(before.rect);
    await wheelAt(point.x, point.y, 100);
    const after = await waitFor(
      async () => {
        const current = await getPageState();
        return current.paused && current.frame.mediaTime > before.frame.mediaTime + 0.02 ? current : null;
      },
      { timeout: 1500, label: 'auto-FPS single-frame step' },
    );
    const frameDelta = after.frame.mediaTime - before.frame.mediaTime;
    assert.ok(Math.abs(frameDelta - 1 / 24) < 0.003, `auto-FPS single frame step was ${frameDelta}`);
    assert.equal(after.toast.title, '快进 1 帧');
  });

  await runScenario('15 · iframe videos are controlled inside the frame only', async () => {
    await setSettings();
    await page.navigate(`${server.origin}/tests/fixtures/iframe-host.html`);
    await waitFor(
      async () =>
        page.cdp.evaluate(`(() => {
          try {
            const frame = document.getElementById('videoFrame');
            const video = frame && frame.contentWindow && frame.contentWindow.__video;
            return Boolean(frame && video && video.readyState >= 2 && frame.contentWindow.__state);
          } catch (_error) { return false; }
        })()`),
      { timeout: 10000, label: 'iframe video loaded' },
    );
    await page.cdp.evaluate('document.getElementById("videoFrame").contentWindow.__seekTo(10)');
    const iframeRect = await elementRect('#videoFrame');
    const iframePoint = centerOf(iframeRect);
    await wheelAt(iframePoint.x, iframePoint.y, 100);
    await waitFor(
      async () =>
        page.cdp.evaluate(`(() => {
          const frame = document.getElementById('videoFrame');
          return Math.abs(frame.contentWindow.__state().currentTime - 15) < 0.02;
        })()`),
      { timeout: 1800, label: 'iframe video seek by 5s' },
    );
    assert.equal(await page.cdp.evaluate('window.scrollY'), 0);

    const outerPoint = { x: 180, y: 640 };
    await wheelAt(outerPoint.x, outerPoint.y, 120);
    const afterOutsideScroll = await waitFor(
      async () => {
        const scrollY = await page.cdp.evaluate('window.scrollY');
        return scrollY > 5 ? scrollY : null;
      },
      { timeout: 1800, label: 'scroll outside iframe' },
    );
    assert.ok(afterOutsideScroll > 5);
    const iframeTime = await page.cdp.evaluate(
      'document.getElementById("videoFrame").contentWindow.__state().currentTime',
    );
    assert.ok(Math.abs(iframeTime - 15) < 0.02, 'scrolling outside iframe must not seek iframe video');
  });

  await runScenario('16 · popup defaults render without overflow in seconds mode', async () => {
    await popup.cdp.send('Page.bringToFront');
    await popup.cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await popup.cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: 'light' }],
    });
    await setSettings();
    await reloadPopup();
    const ui = await popupUi();
    assert.equal(ui.enabled, true);
    assert.equal(ui.masterText, '已开启');
    assert.equal(ui.configDisabled, false);
    assert.equal(ui.unit, 'seconds');
    assert.equal(ui.stepValue, '5');
    assert.equal(ui.stepUnit, '秒');
    assert.equal(ui.frameHidden, true);
    assert.equal(ui.pauseDisabled, true);
    assert.equal(ui.pauseUnavailable, true);
    assert.equal(ui.pauseChecked, true);
    assert.equal(ui.toastChecked, true);
    assert.equal(ui.dirBackward, false);
    assert.equal(ui.modifier, 'none');
    assert.deepEqual(
      ui.presets.map((preset) => preset.value),
      ['1', '3', '5', '10', '30'],
    );
    assert.equal(ui.presets.find((preset) => preset.active)?.value, '5');
    assert.equal(ui.width, 384);
    assert.ok(ui.contentHeight <= 600, `popup should fit Chrome's 600px limit, got ${ui.contentHeight}`);
    assert.ok(ui.innerHeight >= ui.contentHeight, 'seconds popup should not need scrolling');
    await assertPopupErrorsAreClear();
    await popup.cdp.evaluate('document.fonts.ready.then(() => true)');
    await capturePopup('popup-light.png', ui.contentHeight);
  });

  await runScenario('17 · popup frame mode shows FPS controls and fits in the dark theme', async () => {
    await popupClick('#unitFrames');
    await waitForSaved();
    const ui = await popupUi();
    assert.equal(ui.unit, 'frames');
    assert.equal(ui.stepValue, '1');
    assert.equal(ui.stepUnit, '帧');
    assert.equal(ui.frameHidden, false);
    assert.equal(ui.frameRate, 'auto');
    assert.equal(ui.pauseDisabled, false);
    assert.equal(ui.pauseUnavailable, false);
    assert.match(ui.hint, /1 帧/);
    assert.match(ui.hint, /自动帧率/);
    assert.equal(ui.saveState, 'saved');
    assert.equal(ui.saveText, '已保存');
    assert.deepEqual(
      ui.presets.map((preset) => preset.value),
      ['1', '5', '10', '30', '60'],
    );
    assert.ok(ui.contentHeight <= 600, `frame-mode popup should fit Chrome's 600px limit, got ${ui.contentHeight}`);
    assert.ok(ui.innerHeight >= ui.contentHeight, 'frame-mode popup should not need scrolling');
    const stored = await readPopupSettings();
    assert.equal(stored.unit, 'frames');
    assert.equal(stored.frames, 1);

    await popup.cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: 'dark' }],
    });
    await sleep(100);
    await capturePopup('popup-dark.png', ui.contentHeight);
    await assertPopupErrorsAreClear();
  });

  await runScenario('18 · popup controls update values and persist every change', async () => {
    await popupClick('.preset-button[data-value="10"]');
    await waitForSaved();
    let ui = await popupUi();
    let stored = await readPopupSettings();
    assert.equal(ui.stepValue, '10');
    assert.equal(ui.presets.find((preset) => preset.active)?.value, '10');
    assert.match(ui.hint, /10 帧/);
    assert.equal(stored.frames, 10);

    await popupSetSelect('#frameRate', '24');
    await waitForSaved();
    ui = await popupUi();
    stored = await readPopupSettings();
    assert.equal(ui.frameRate, '24');
    assert.match(ui.hint, /24 fps/);
    assert.equal(stored.frameRate, 24);

    await popupClick('#dirBackward');
    await waitForSaved();
    ui = await popupUi();
    stored = await readPopupSettings();
    assert.equal(ui.dirBackward, true);
    assert.equal(stored.invertDirection, true);
    await popupClick('#dirForward');
    await waitForSaved();
    assert.equal((await popupUi()).dirBackward, false);

    await popupSetSelect('#modifier', 'alt');
    await waitForSaved();
    ui = await popupUi();
    assert.equal(ui.modifier, 'alt');
    assert.equal((await readPopupSettings()).modifier, 'alt');

    await popupClick('#pauseOnFrameStep');
    await waitForSaved();
    assert.equal((await popupUi()).pauseChecked, false);
    assert.equal((await readPopupSettings()).pauseOnFrameStep, false);
    await popupClick('#showToast');
    await waitForSaved();
    assert.equal((await popupUi()).toastChecked, false);
    assert.equal((await readPopupSettings()).showToast, false);

    await popupClick('#unitSeconds');
    await waitForSaved();
    ui = await popupUi();
    stored = await readPopupSettings();
    assert.equal(ui.unit, 'seconds');
    assert.equal(ui.stepValue, '5');
    assert.equal(ui.stepUnit, '秒');
    assert.equal(ui.frameHidden, true);
    assert.equal(ui.pauseDisabled, true);
    assert.equal(ui.pauseUnavailable, true);
    assert.equal(stored.unit, 'seconds');
    assert.ok(ui.contentHeight <= 600);
  });

  await runScenario('19 · numeric input validates, clamps on blur, and steppers work', async () => {
    await popupSetInput('#stepValue', '2.5');
    await waitForSaved();
    let ui = await popupUi();
    assert.equal(ui.stepValue, '2.5');
    assert.equal(ui.stepInvalid, false);
    assert.equal((await readPopupSettings()).seconds, 2.5);
    assert.equal(ui.presets.find((preset) => preset.active)?.value, undefined);

    await popupSetInput('#stepValue', '0');
    ui = await popupUi();
    assert.equal(ui.stepInvalid, true);
    assert.equal((await readPopupSettings()).seconds, 2.5, 'invalid input must not be persisted');
    await popupBlur('#stepValue');
    await waitForSaved();
    ui = await popupUi();
    assert.equal(ui.stepValue, '0.1');
    assert.equal(ui.stepInvalid, false);
    assert.equal((await readPopupSettings()).seconds, 0.1);

    await popupSetInput('#stepValue', '999');
    await popupBlur('#stepValue');
    await waitForSaved();
    ui = await popupUi();
    assert.equal(ui.stepValue, '600');
    assert.equal((await readPopupSettings()).seconds, 600);

    await popupSetInput('#stepValue', '');
    await popupBlur('#stepValue');
    ui = await popupUi();
    assert.equal(ui.stepValue, '600');

    await popupSetInput('#stepValue', '5');
    await waitForSaved();
    await popupClick('#increment');
    await waitForSaved();
    assert.equal((await popupUi()).stepValue, '6');
    await popupClick('#decrement');
    await waitForSaved();
    ui = await popupUi();
    assert.equal(ui.stepValue, '5');
    assert.equal(ui.presets.find((preset) => preset.active)?.value, '5');
  });

  await runScenario('20 · master switch disables configuration and reset restores defaults', async () => {
    await popupClick('#enabledToggle');
    await waitForSaved();
    let ui = await popupUi();
    assert.equal(ui.enabled, false);
    assert.equal(ui.masterText, '已暂停');
    assert.equal(ui.configDisabled, true);
    assert.equal((await readPopupSettings()).enabled, false);
    await popupClick('#enabledToggle');
    await waitForSaved();
    ui = await popupUi();
    assert.equal(ui.enabled, true);
    assert.equal(ui.masterText, '已开启');
    assert.equal(ui.configDisabled, false);

    await popupClick('#resetButton');
    await waitForSaved();
    ui = await popupUi();
    const stored = await readPopupSettings();
    assert.deepEqual(stored, defaults);
    assert.equal(ui.unit, 'seconds');
    assert.equal(ui.stepValue, '5');
    assert.equal(ui.frameHidden, true);
    assert.equal(ui.pauseChecked, true);
    assert.equal(ui.toastChecked, true);
    assert.equal(ui.dirBackward, false);
    assert.equal(ui.modifier, 'none');
    assert.equal(ui.enabled, true);
    assert.equal(ui.resetText, '已恢复默认');
  });

  await runScenario('21 · popup state survives a reload and input labels are present', async () => {
    await popupClick('#unitFrames');
    await waitForSaved();
    await popupClick('.preset-button[data-value="30"]');
    await waitForSaved();
    await reloadPopup();
    let ui = await popupUi();
    assert.equal(ui.unit, 'frames');
    assert.equal(ui.stepValue, '30');
    assert.equal(ui.stepUnit, '帧');
    assert.equal(ui.frameHidden, false);
    assert.equal(ui.frameRate, 'auto');
    assert.equal(ui.pauseDisabled, false);
    assert.equal(ui.toastChecked, true);

    const unnamed = await popup.cdp.evaluate(`(() => {
      const candidates = [...document.querySelectorAll('button, select, input:not([type="hidden"])')];
      return candidates.filter((element) => {
        if (element.getAttribute('aria-label') || element.getAttribute('aria-labelledby')) return false;
        if (element.closest('label')) return false;
        if (element.tagName === 'BUTTON' && (element.textContent.trim() || element.title)) return false;
        return true;
      }).map((element) => element.id || element.outerHTML.slice(0, 100));
    })()`);
    assert.deepEqual(unnamed, [], `interactive controls without accessible names: ${unnamed.join(', ')}`);
    assert.ok(ui.contentHeight <= 600);
    await assertPopupErrorsAreClear();
    await setSettings();
    await reloadPopup();
    await assertPopupErrorsAreClear();
  });

  await runScenario('22 · five interface languages switch, persist, and fit in the popup', async () => {
    await popup.cdp.send('Page.bringToFront');
    await popup.cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    const browserUiLanguage = await popup.cdp.evaluate('chrome.i18n.getUILanguage()');
    const choices = ['en', 'ja', 'ko', 'ru', 'zh_CN', 'auto'];

    for (const choice of choices) {
      const code = Core.resolveLanguage(choice, browserUiLanguage);
      const messages = Core.getMessages(code);
      await popupSetSelect('#language', choice);
      await waitForSaved();
      await sleep(60);
      const ui = await popupUi();
      assert.equal(ui.language, choice);
      assert.equal(ui.documentLang, messages.htmlLang);
      assert.equal(ui.documentTitle, messages.documentTitle);
      assert.equal(ui.masterText, messages.enabled);
      assert.equal(ui.stepUnit, messages.unitSecondsShort);
      assert.equal(ui.stepValueLabel, messages.stepValueLabelSeconds);
      assert.equal(ui.hint, messages.stepHint(5, 'seconds', 'auto'));
      assert.equal(ui.resetText, messages.reset);
      assert.equal(ui.saveText, messages.saveSaved);
      assert.equal(ui.width, 384);
      assert.ok(ui.contentHeight <= 600, `${choice} seconds popup is too tall: ${ui.contentHeight}`);
      assert.ok(ui.innerHeight >= ui.contentHeight, `${choice} seconds popup needs scrolling`);
      const translated = await popup.cdp.evaluate(`(() => ({
        texts: Object.fromEntries([...document.querySelectorAll('[data-i18n]')].map((el) => [el.getAttribute('data-i18n'), el.textContent])),
        arias: Object.fromEntries([...document.querySelectorAll('[data-i18n-aria-label]')].map((el) => [el.getAttribute('data-i18n-aria-label'), el.getAttribute('aria-label')])),
        titles: Object.fromEntries([...document.querySelectorAll('[data-i18n-title]')].map((el) => [el.getAttribute('data-i18n-title'), el.title])),
      }))()`);
      for (const [key, value] of Object.entries(translated.texts)) {
        assert.equal(value, messages[key], `${choice} data-i18n "${key}"`);
      }
      for (const [key, value] of Object.entries(translated.arias)) {
        assert.equal(value, messages[key], `${choice} aria-label "${key}"`);
      }
      for (const [key, value] of Object.entries(translated.titles)) {
        assert.equal(value, messages[key], `${choice} title "${key}"`);
      }
    }

    await popupSetSelect('#language', 'ja');
    await waitForSaved();
    await reloadPopup();
    let ui = await popupUi();
    assert.equal(ui.language, 'ja');
    assert.equal(ui.documentLang, 'ja');
    assert.equal(ui.documentTitle, Core.getMessages('ja').documentTitle);
    assert.equal(ui.saveText, Core.getMessages('ja').saveAutoSaved);

    await popupClick('#unitFrames');
    await waitForSaved();
    for (const choice of ['auto', 'zh_CN', 'en', 'ja', 'ko', 'ru']) {
      const code = Core.resolveLanguage(choice, browserUiLanguage);
      const messages = Core.getMessages(code);
      await popupSetSelect('#language', choice);
      await waitForSaved();
      await sleep(60);
      ui = await popupUi();
      assert.equal(ui.language, choice);
      assert.equal(ui.stepUnit, messages.unitFramesShort);
      assert.equal(ui.stepValueLabel, messages.stepValueLabelFrames);
      assert.equal(ui.hint, messages.stepHint(1, 'frames', 'auto'));
      assert.equal(ui.width, 384);
      assert.ok(ui.contentHeight <= 600, `${choice} frames popup is too tall: ${ui.contentHeight}`);
      assert.ok(ui.innerHeight >= ui.contentHeight, `${choice} frames popup needs scrolling`);
    }

    // Mirror the Chinese docs screenshots with an English UI pair for the English site and README.
    await setSettings({ language: 'en' });
    await reloadPopup();
    await popup.cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: 'light' }],
    });
    ui = await popupUi();
    assert.equal(ui.unit, 'seconds');
    assert.equal(ui.language, 'en');
    await capturePopup('en/popup-light.png', ui.contentHeight);
    await popupClick('#unitFrames');
    await waitForSaved();
    await popup.cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: 'dark' }],
    });
    ui = await popupUi();
    await capturePopup('en/popup-dark.png', ui.contentHeight);

    await page.navigate(`${server.origin}/tests/fixtures/demo.html`);
    await waitFor(
      async () =>
        page.cdp.evaluate(
          "Boolean(window.__video && window.__ready && window.__state && document.readyState === 'complete')",
        ),
      { timeout: 15000, label: 'demo page after language switch' },
    );
    await page.cdp.evaluate('window.__ready');
    await waitFor(async () => (await getPageState()).readyState >= 2, { timeout: 10000, label: 'video ready after language switch' });
    await page.cdp.send('Page.bringToFront');
    await page.cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    for (const language of ['en', 'ja', 'ko', 'ru']) {
      const messages = Core.getMessages(language);
      await setSettings({ language });
      const prepared = await prepareVideo(10);
      const point = centerOf(prepared.rect);
      await wheelAt(point.x, point.y, 100);
      const state = await waitForToastVisible();
      assert.equal(state.toast.title, `${messages.fastForward} ${messages.amount(5, 'seconds')}`);
      await waitForToastClosed();
    }

    const koreanMessages = Core.getMessages('ko');
    await setSettings({ language: 'ko', unit: 'frames', frames: 1, frameRate: 24, pauseOnFrameStep: true });
    const preparedK = await prepareVideo(10);
    await page.cdp.evaluate('window.__video.play()');
    await sleep(80);
    const pointK = centerOf(preparedK.rect);
    await wheelAt(pointK.x, pointK.y, 100);
    const koreanToast = await waitForToastVisible();
    assert.equal(koreanToast.toast.title, `${koreanMessages.fastForward} ${koreanMessages.amount(1, 'frames')}`);
    assert.ok(koreanToast.toast.time.includes(koreanMessages.pausedSuffix.trim()), 'localized pause suffix');
    await waitForToastClosed();

    await setSettings();
    await popup.cdp.send('Page.bringToFront');
    await reloadPopup();
    ui = await popupUi();
    assert.equal(ui.language, 'auto');
    assert.equal(ui.documentLang, Core.getMessages(Core.resolveLanguage('auto', browserUiLanguage)).htmlLang);
    await assertPopupErrorsAreClear();
  });

  await runScenario('23 · no unexpected console errors during the run', async () => {
    assert.deepEqual(page.errors, [], `page console errors: ${page.errors.join('\n')}`);
    assert.deepEqual(popup.errors, [], `popup console errors: ${popup.errors.join('\n')}`);
  });
}

let failure = null;
try {
  await main();
} catch (error) {
  failure = error;
  console.error(`\n✖ FAILED in: ${currentScenario}`);
  console.error(error.stack || String(error));
  try {
    if (page) {
      const state = await getPageState();
      console.error('Page state at failure:', JSON.stringify(state, null, 2));
      const shot = await page.screenshot();
      await writeFile(path.join(ARTIFACTS_ROOT, 'failure-page.png'), shot);
    }
  } catch (captureError) {
    console.error('Could not capture page failure state:', captureError.message);
  }
  try {
    if (popup) {
      const ui = await popupUi();
      console.error('Popup state at failure:', JSON.stringify(ui, null, 2));
      const shot = await popup.screenshot();
      await writeFile(path.join(ARTIFACTS_ROOT, 'failure-popup.png'), shot);
    }
  } catch (captureError) {
    console.error('Could not capture popup failure state:', captureError.message);
  }
  try {
    if (browser) {
      console.error('Browser stderr tail:', browser.stderr().slice(-2500));
    }
  } catch (_error) {
    // Ignore diagnostic failures.
  }
} finally {
  try {
    if (page) await page.close();
  } catch (_error) {
    // Best-effort cleanup.
  }
  try {
    if (popup) await popup.close();
  } catch (_error) {
    // Best-effort cleanup.
  }
  try {
    if (browser) await browser.close();
  } catch (_error) {
    // Best-effort cleanup.
  }
  try {
    if (server) await server.close();
  } catch (_error) {
    // Best-effort cleanup.
  }

  const report = {
    generatedAt: startedAt.toISOString(),
    durationMs: Date.now() - startedAt.getTime(),
    extensionVersion: Core.VERSION,
    kind: 'local headless Chromium E2E via Chrome DevTools Protocol',
    node: process.version,
    extensionDirectory: EXTENSION_DIR,
    browser: browser ? { product: browserVersion, executable: browser.executable } : null,
    passed: outcomes.filter((outcome) => outcome.ok).length,
    failed: outcomes.filter((outcome) => !outcome.ok).length,
    outcomes,
  };
  try {
    await mkdir(ARTIFACTS_ROOT, { recursive: true });
    await writeFile(path.join(ARTIFACTS_ROOT, 'WheelSeek-e2e-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  } catch (error) {
    console.error('Could not write E2E report:', error.message);
  }
  console.log(
    `\n${failure ? 'FAILED' : 'PASSED'} — ${report.passed}/${outcomes.length} scenarios in ${(report.durationMs / 1000).toFixed(1)}s`,
  );
  if (failure) process.exitCode = 1;
}
