import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const Core = require('../shared.js');

test('defaults match the documented first-run experience', () => {
  assert.deepEqual(Core.createDefaultSettings(), {
    enabled: true,
    language: 'auto',
    unit: 'seconds',
    seconds: 5,
    frames: 1,
    frameRate: 'auto',
    invertDirection: false,
    modifier: 'none',
    pauseOnFrameStep: true,
    showToast: true,
  });
  assert.notEqual(Core.createDefaultSettings(), Core.createDefaultSettings());
});

test('normalizeSettings repairs invalid storage and clamps values', () => {
  assert.deepEqual(
    Core.normalizeSettings({
      enabled: false,
      unit: 'frames',
      seconds: 9999,
      frames: 2.6,
      frameRate: 29.97,
      invertDirection: true,
      modifier: 'alt',
      pauseOnFrameStep: false,
      showToast: false,
      language: 'ja',
    }),
    {
      enabled: false,
      unit: 'frames',
      seconds: 600,
      frames: 3,
      frameRate: 29.97,
      invertDirection: true,
      modifier: 'alt',
      pauseOnFrameStep: false,
      showToast: false,
      language: 'ja',
    },
  );

  const repaired = Core.normalizeSettings({
    enabled: 'no',
    unit: 'minutes',
    seconds: -4,
    frames: 0,
    frameRate: 'cinema',
    modifier: 'ctrl',
  });
  assert.equal(repaired.enabled, true);
  assert.equal(repaired.unit, 'seconds');
  assert.equal(repaired.seconds, 0.1);
  assert.equal(repaired.frames, 1);
  assert.equal(repaired.frameRate, 'auto');
  assert.equal(repaired.language, 'auto');
  assert.equal(repaired.modifier, 'none');
  assert.deepEqual(Core.normalizeSettings(null), Core.createDefaultSettings());
  assert.deepEqual(Core.normalizeSettings(repaired), repaired);
});

test('language resolution handles explicit choices, browser locales, and fallbacks', () => {
  assert.equal(Core.resolveLanguage('auto', 'zh-Hans-CN'), 'zh_CN');
  assert.equal(Core.resolveLanguage('auto', 'zh-Hant-TW'), 'zh_CN');
  assert.equal(Core.resolveLanguage('auto', 'en-GB'), 'en');
  assert.equal(Core.resolveLanguage('auto', 'ja-JP'), 'ja');
  assert.equal(Core.resolveLanguage('auto', 'ko-KR'), 'ko');
  assert.equal(Core.resolveLanguage('auto', 'ru-RU'), 'ru');
  assert.equal(Core.resolveLanguage('auto', 'fr-FR'), 'en');
  assert.equal(Core.resolveLanguage('en', 'ja-JP'), 'en');
  assert.equal(Core.resolveLanguage('ru', 'zh-CN'), 'ru');
  assert.equal(Core.resolveLanguage('invalid', 'ko-KR'), 'ko');
});

test('all five interface languages provide matching message sets and natural amounts', () => {
  const keys = Object.keys(Core.getMessages('zh_CN')).sort();
  for (const language of Core.LANGUAGE_IDS) {
    const messages = Core.getMessages(language);
    assert.deepEqual(Object.keys(messages).sort(), keys, `${language} message keys`);
    for (const key of keys) {
      assert.ok(['string', 'function'].includes(typeof messages[key]), `${language}.${key} type`);
    }
  }
  assert.equal(Core.getMessages('en').amount(5, 'seconds'), '5 s');
  assert.equal(Core.getMessages('en').amount(1, 'frames'), '1 frame');
  assert.equal(Core.getMessages('en').amount(5, 'frames'), '5 frames');
  assert.equal(Core.getMessages('ru').amount(1, 'frames'), '1 кадр');
  assert.equal(Core.getMessages('ru').amount(2, 'frames'), '2 кадра');
  assert.equal(Core.getMessages('ru').amount(5, 'frames'), '5 кадров');
  assert.equal(Core.getMessages('ru').amount(21, 'frames'), '21 кадр');
  assert.equal(Core.getMessages('ru').amount(11, 'frames'), '11 кадров');
  assert.equal(Core.getMessages('ja').amount(5, 'seconds'), '5 秒');
  assert.equal(Core.getMessages('ko').amount(1, 'frames'), '1프레임');
});

test('manifest and all browser-locale description overrides are complete', () => {
  const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
  assert.equal(manifest.default_locale, 'zh_CN');
  assert.equal(manifest.name, '__MSG_extName__');
  assert.equal(manifest.description, '__MSG_extDescription__');
  assert.equal(manifest.action.default_title, '__MSG_actionTitle__');
  for (const language of Core.LANGUAGE_IDS) {
    const messages = JSON.parse(
      readFileSync(new URL(`../_locales/${language}/messages.json`, import.meta.url), 'utf8'),
    );
    for (const key of ['extName', 'extDescription', 'actionTitle']) {
      assert.ok(messages[key] && typeof messages[key].message === 'string', `${language}.${key}`);
    }
    assert.ok(messages.extName.message.length <= 45, `${language} extension name is too long`);
    assert.ok(messages.extDescription.message.length <= 132, `${language} extension description is too long`);
  }
});

test('frame rate snapping and resolution handle automatic and manual modes', () => {
  assert.equal(Core.snapFrameRate(29.9703), 29.97);
  assert.equal(Core.snapFrameRate(24.01), 24);
  assert.equal(Core.snapFrameRate(30.6), 30.6);
  assert.equal(Core.snapFrameRate(0), null);
  assert.equal(Core.snapFrameRate('nope'), null);

  assert.equal(Core.resolveFrameRate('auto', null), 30);
  assert.equal(Core.resolveFrameRate('auto', 29.9702), 29.97);
  assert.equal(Core.resolveFrameRate(60, 23.976), 60);
  assert.equal(Core.resolveFrameRate(999, null), 30);
  assert.equal(Core.resolveFrameRate('auto', 0), 30);
});

test('seconds and frames convert to the expected seek distance', () => {
  const base = Core.createDefaultSettings();
  assert.equal(Core.seekDeltaSeconds({ ...base, seconds: 2.5 }, 24), 2.5);
  assert.equal(Core.seekDeltaSeconds({ ...base, unit: 'frames', frames: 3, frameRate: 24 }, 60), 0.125);
  assert.equal(Core.seekDeltaSeconds({ ...base, unit: 'frames', frames: 2, frameRate: 'auto' }, 25), 0.08);
  assert.equal(Core.seekDeltaSeconds({ ...base, unit: 'frames', frames: 2, frameRate: 'auto' }, null), 2 / 30);
  assert.equal(Core.getStepValue({ ...base, frames: 7 }, 'frames'), 7);
  assert.equal(Core.getStepLimit('seconds').max, 600);
});

test('seek targets move in either direction and clamp to playback bounds', () => {
  assert.equal(Core.getSeekTarget(10, 5, 1, { start: 0, end: 30 }), 15);
  assert.equal(Core.getSeekTarget(10, 5, -1, { start: 0, end: 30 }), 5);
  assert.equal(Core.getSeekTarget(1, 5, -1, { start: 0, end: 30 }), 0);
  assert.equal(Core.getSeekTarget(28, 5, 1, { start: 0, end: 30 }), 30);
  assert.equal(Core.getSeekTarget(10, 5, 1, {}), 15);
  assert.equal(Core.getSeekTarget(10, 5, 1, { start: 3, end: Infinity }), 15);
  assert.equal(Core.getSeekTarget(Number.NaN, 5, 1, { start: 0, end: 30 }), 5);
  assert.equal(Core.getSeekTarget(10, -5, 1, { start: 0, end: 30 }), 15);
});

test('frame step targets stay inside the destination frame and keep time deltas accurate', () => {
  const fps = 24;
  const frame = 1 / fps;
  const epsilon = Math.min(0.0005, frame * 0.05);

  // Boundary-aligned start: nudge forward so Chrome does not round back to
  // the frame that was already visible.
  const forward = Core.getFrameStepTarget(10, 10, fps, 1, true);
  assert.ok(forward > 10 + frame && forward < 10 + frame * 2, `unexpected forward target ${forward}`);
  assert.ok(Math.abs(forward - (10 + frame)) <= epsilon + 1e-12);

  // Step from a point 3ms inside a frame and preserve that safe offset.
  const inside = 10 + frame + 0.003;
  const next = Core.getFrameStepTarget(inside, 10 + frame, fps, 5, true);
  assert.ok(Math.abs(next - (inside + 5 * frame)) < 1e-9);
  assert.ok(next > 10 + 6 * frame && next < 10 + 7 * frame);
  const previous = Core.getFrameStepTarget(inside, 10 + frame, fps, 5, false);
  assert.ok(Math.abs(previous - (inside - 5 * frame)) < 1e-9);
  assert.ok(previous > 5 * frame - 1e-9);

  // A target near the end of a frame is clamped inward to avoid crossing the
  // next boundary when the browser rounds the seek time.
  const nearEnd = Core.getFrameStepTarget(10 + frame - 0.00001, 10, fps, 1, true);
  assert.ok(nearEnd < 10 + 2 * frame, 'target must not cross into the following frame');
  assert.ok(nearEnd > 10 + frame, 'target must still land inside the intended frame');

  // Stale or unrelated anchors fall back to a tiny forward nudge.
  const fallbackForward = Core.getFrameStepTarget(20.5, 10, fps, 2, true);
  assert.ok(Math.abs(fallbackForward - (20.5 + 2 * frame + epsilon)) < 1e-9);
  const fallbackBackward = Core.getFrameStepTarget(20.5, null, fps, 2, false);
  assert.ok(Math.abs(fallbackBackward - (20.5 - 2 * frame + epsilon)) < 1e-9);
  assert.equal(Core.getFrameStepTarget(Number.NaN, 10, fps, 1, true), Number.NaN);
  assert.equal(Core.getFrameStepTarget(10, 10, 0, 1, true), 10);
});

test('clampPlaybackTime handles finite and open-ended ranges', () => {
  assert.equal(Core.clampPlaybackTime(-1, { start: 0, end: 30 }), 0);
  assert.equal(Core.clampPlaybackTime(40, { start: 0, end: 30 }), 30);
  assert.equal(Core.clampPlaybackTime(40, { start: 2, end: 30 }), 30);
  assert.equal(Core.clampPlaybackTime(40, { start: 2, end: Infinity }), 40);
  assert.equal(Core.clampPlaybackTime(Number.NaN, { start: 2, end: 30 }), 2);
});

test('clock formatting stays stable across minute and hour boundaries', () => {
  assert.equal(Core.formatClock(0), '00:00');
  assert.equal(Core.formatClock(65.9), '01:05');
  assert.equal(Core.formatClock(3599.999), '59:59');
  assert.equal(Core.formatClock(3600), '1:00:00');
  assert.equal(Core.formatClock(3661.25, { milliseconds: true }), '1:01:01.250');
  assert.equal(Core.formatClock(1.005, { milliseconds: true }), '00:01.005');
  assert.equal(Core.formatClock(-10), '00:00');
  assert.equal(Core.formatClock(Number.NaN), '00:00');
  assert.equal(Core.formatNumber(0.5), '0.5');
  assert.equal(Core.formatNumber(5.0), '5');
  assert.equal(Core.formatNumber(29.97), '29.97');
  assert.equal(Core.stepLabel(1, 'frames'), '1 帧');
  assert.equal(Core.stepLabel(0.25, 'seconds'), '0.25 秒');
});

test('wheel delta chooses the dominant axis and modifier matching is strict', () => {
  assert.equal(Core.getWheelDelta({ deltaX: 0, deltaY: 100 }), 100);
  assert.equal(Core.getWheelDelta({ deltaX: -30, deltaY: 10 }), -30);
  assert.equal(Core.getWheelDelta({}), 0);

  assert.equal(Core.modifierMatches({}, 'none'), true);
  assert.equal(Core.modifierMatches({ altKey: true }, 'none'), false);
  assert.equal(Core.modifierMatches({ shiftKey: true }, 'none'), false);
  assert.equal(Core.modifierMatches({ ctrlKey: true }, 'none'), false);
  assert.equal(Core.modifierMatches({ metaKey: true }, 'none'), false);
  assert.equal(Core.modifierMatches({ altKey: true }, 'alt'), true);
  assert.equal(Core.modifierMatches({ altKey: true, shiftKey: true }, 'alt'), false);
  assert.equal(Core.modifierMatches({ altKey: true, ctrlKey: true }, 'alt'), false);
  assert.equal(Core.modifierMatches({ shiftKey: true }, 'shift'), true);
  assert.equal(Core.modifierMatches({ shiftKey: true, altKey: true }, 'shift'), false);
  assert.equal(Core.modifierMatches({ shiftKey: true, ctrlKey: true }, 'shift'), false);
  assert.equal(Core.modifierMatches({}, 'shift'), false);
});

test('mouse-wheel notches produce one step each, including rapid notches', () => {
  const video = {};
  const first = Core.nextWheelGesture(null, { video, delta: 100, deltaMode: 0, now: 1000 });
  assert.equal(first.shouldStep, true);
  const second = Core.nextWheelGesture(first.state, { video, delta: 120, deltaMode: 0, now: 1030 });
  assert.equal(second.shouldStep, true);
  const line = Core.nextWheelGesture(second.state, { video, delta: 3, deltaMode: 1, now: 1045 });
  assert.equal(line.shouldStep, true);
});

test('precision touchpad streams accumulate into one step per gesture', () => {
  const video = {};
  let result = { state: null, shouldStep: false };
  result = Core.nextWheelGesture(result.state, { video, delta: 20, deltaMode: 0, now: 1000 });
  assert.equal(result.shouldStep, false);
  result = Core.nextWheelGesture(result.state, { video, delta: 20, deltaMode: 0, now: 1016 });
  assert.equal(result.shouldStep, false);
  result = Core.nextWheelGesture(result.state, { video, delta: 20, deltaMode: 0, now: 1032 });
  assert.equal(result.shouldStep, true);
  result = Core.nextWheelGesture(result.state, { video, delta: 35, deltaMode: 0, now: 1048 });
  assert.equal(result.shouldStep, false);
  result = Core.nextWheelGesture(result.state, { video, delta: 35, deltaMode: 0, now: 1064 });
  assert.equal(result.shouldStep, false);

  // A quiet gap starts a fresh gesture.
  result = Core.nextWheelGesture(result.state, { video, delta: 25, deltaMode: 0, now: 1300 });
  assert.equal(result.shouldStep, false);
  result = Core.nextWheelGesture(result.state, { video, delta: 35, deltaMode: 0, now: 1320 });
  assert.equal(result.shouldStep, true);
});

test('gesture state resets when direction, video, or wheel input changes', () => {
  const a = {};
  const b = {};
  let result = Core.nextWheelGesture(null, { video: a, delta: 30, deltaMode: 0, now: 1000 });
  result = Core.nextWheelGesture(result.state, { video: a, delta: 30, deltaMode: 0, now: 1010 });
  assert.equal(result.shouldStep, true);
  assert.equal(result.state.video, a);

  result = Core.nextWheelGesture(result.state, { video: b, delta: 30, deltaMode: 0, now: 1015 });
  assert.equal(result.shouldStep, false);
  assert.equal(result.state.video, b);
  assert.equal(result.state.distance, 30);

  result = Core.nextWheelGesture(result.state, { video: b, delta: -60, deltaMode: 0, now: 1020 });
  assert.equal(result.shouldStep, true);
  assert.equal(result.state.sign, -1);

  const zero = Core.nextWheelGesture(result.state, { video: b, delta: 0, deltaMode: 0, now: 1025 });
  assert.equal(zero.shouldStep, false);
  assert.equal(zero.state, result.state);
});
