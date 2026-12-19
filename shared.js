(function initWheelSeekCore(root) {
  'use strict';

  const VERSION = '1.0.0';
  const UNITS = Object.freeze({ SECONDS: 'seconds', FRAMES: 'frames' });
  const MODIFIERS = Object.freeze({ NONE: 'none', ALT: 'alt', SHIFT: 'shift' });
  const STANDARD_FRAME_RATES = Object.freeze([23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 120]);
  const LIMITS = Object.freeze({
    seconds: Object.freeze({ min: 0.1, max: 600 }),
    frames: Object.freeze({ min: 1, max: 600 }),
    frameRate: Object.freeze({ min: 1, max: 240 }),
  });
  const DEFAULTS = Object.freeze({
    enabled: true,
    unit: 'seconds',
    seconds: 5,
    frames: 1,
    frameRate: 'auto',
    invertDirection: false,
    modifier: 'none',
    pauseOnFrameStep: true,
    showToast: true,
  });

  const GESTURE_GAP_MS = 160;
  const TRACKPAD_STEP_DISTANCE = 60;

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function createDefaultSettings() {
    return { ...DEFAULTS };
  }

  function normalizeSettings(input) {
    const source = input && typeof input === 'object' ? input : {};
    const defaults = createDefaultSettings();
    const secondsValue = Number(source.seconds);
    const framesValue = Number(source.frames);
    const seconds = Number.isFinite(secondsValue)
      ? Math.round(clamp(secondsValue, LIMITS.seconds.min, LIMITS.seconds.max) * 100) / 100
      : defaults.seconds;
    const frames = Number.isFinite(framesValue)
      ? Math.round(clamp(framesValue, LIMITS.frames.min, LIMITS.frames.max))
      : defaults.frames;

    let frameRate = 'auto';
    if (source.frameRate !== 'auto') {
      const numericRate = Number(source.frameRate);
      if (Number.isFinite(numericRate) && numericRate >= LIMITS.frameRate.min && numericRate <= LIMITS.frameRate.max) {
        frameRate = Math.round(numericRate * 1000) / 1000;
      }
    }

    return {
      enabled: typeof source.enabled === 'boolean' ? source.enabled : defaults.enabled,
      unit: source.unit === UNITS.FRAMES ? UNITS.FRAMES : source.unit === UNITS.SECONDS ? UNITS.SECONDS : defaults.unit,
      seconds,
      frames,
      frameRate,
      invertDirection: typeof source.invertDirection === 'boolean' ? source.invertDirection : defaults.invertDirection,
      modifier: Object.values(MODIFIERS).includes(source.modifier) ? source.modifier : defaults.modifier,
      pauseOnFrameStep:
        typeof source.pauseOnFrameStep === 'boolean' ? source.pauseOnFrameStep : defaults.pauseOnFrameStep,
      showToast: typeof source.showToast === 'boolean' ? source.showToast : defaults.showToast,
    };
  }

  function snapFrameRate(value, candidates = STANDARD_FRAME_RATES) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric <= 0) return null;
    let nearest = null;
    let nearestDistance = Infinity;
    for (const candidate of candidates) {
      const distance = Math.abs(candidate - numeric);
      if (distance < nearestDistance) {
        nearest = candidate;
        nearestDistance = distance;
      }
    }
    if (nearest !== null && nearestDistance / nearest <= 0.02) return nearest;
    return Math.round(numeric * 100) / 100;
  }

  function resolveFrameRate(frameRateSetting, detectedFps) {
    if (frameRateSetting !== 'auto') {
      const numeric = Number(frameRateSetting);
      if (Number.isFinite(numeric) && numeric >= LIMITS.frameRate.min && numeric <= LIMITS.frameRate.max) {
        return numeric;
      }
    }
    const detected = Number(detectedFps);
    if (Number.isFinite(detected) && detected >= LIMITS.frameRate.min && detected <= LIMITS.frameRate.max) {
      return snapFrameRate(detected) ?? 30;
    }
    return 30;
  }

  function seekDeltaSeconds(settings, fps) {
    const normalized = normalizeSettings(settings);
    if (normalized.unit === UNITS.FRAMES) {
      const resolvedFps = resolveFrameRate(normalized.frameRate, fps);
      return normalized.frames / resolvedFps;
    }
    return normalized.seconds;
  }

  function getStepValue(settings, unit = settings.unit) {
    return unit === UNITS.FRAMES ? settings.frames : settings.seconds;
  }

  function getStepLimit(unit) {
    return unit === UNITS.FRAMES ? LIMITS.frames : LIMITS.seconds;
  }

  function clampPlaybackTime(value, bounds = {}) {
    const numeric = Number(value);
    const safe = Number.isFinite(numeric) ? numeric : 0;
    const start = Number.isFinite(Number(bounds.start)) ? Number(bounds.start) : 0;
    const rawEnd = Number(bounds.end);
    const end = Number.isFinite(rawEnd) ? Math.max(start, rawEnd) : Infinity;
    return clamp(safe, start, end);
  }

  function getSeekTarget(currentTime, deltaSeconds, direction, bounds = {}) {
    const now = Number.isFinite(Number(currentTime)) ? Number(currentTime) : 0;
    const delta = Math.abs(Number(deltaSeconds));
    const sign = direction < 0 ? -1 : 1;
    const candidate = now + sign * (Number.isFinite(delta) ? delta : 0);
    return clampPlaybackTime(candidate, bounds);
  }

  /**
   * HTMLVideoElement reports time in microseconds and may round a seek just
   * below a frame boundary, leaving the previous frame on screen. Anchor the
   * step to the actually presented frame and keep the seek point safely inside
   * the destination frame. Without an anchor, nudge forward by a fraction of
   * a frame so frame boundaries never round onto the preceding frame.
   */
  function getFrameStepTarget(currentTime, anchorPts, fps, frameCount, forward) {
    const now = Number(currentTime);
    const frameRate = Number(fps);
    if (!Number.isFinite(now) || !Number.isFinite(frameRate) || frameRate <= 0) return now;

    const frameDuration = 1 / frameRate;
    const epsilon = Math.min(0.0005, frameDuration * 0.05);
    const count = Math.max(0, Number.isFinite(Number(frameCount)) ? Number(frameCount) : 0);
    const direction = forward ? 1 : -1;
    const anchor = Number(anchorPts);
    const offset = now - anchor;

    if (Number.isFinite(anchor) && offset >= -0.001 && offset < frameDuration) {
      const safeOffset = clamp(offset, epsilon, Math.max(epsilon, frameDuration - epsilon));
      return anchor + direction * count * frameDuration + safeOffset;
    }
    return now + direction * count * frameDuration + epsilon;
  }

  function getWheelDelta(eventLike) {
    const deltaX = Number(eventLike && eventLike.deltaX) || 0;
    const deltaY = Number(eventLike && eventLike.deltaY) || 0;
    return Math.abs(deltaY) >= Math.abs(deltaX) ? deltaY : deltaX;
  }

  function modifierMatches(eventLike, modifier) {
    const event = eventLike || {};
    const alt = Boolean(event.altKey);
    const shift = Boolean(event.shiftKey);
    const ctrl = Boolean(event.ctrlKey);
    const meta = Boolean(event.metaKey);
    if (ctrl || meta) return false;
    if (modifier === MODIFIERS.ALT) return alt && !shift;
    if (modifier === MODIFIERS.SHIFT) return shift && !alt;
    return modifier === MODIFIERS.NONE && !alt && !shift;
  }

  function nextWheelGesture(previous, sample) {
    const { video, delta, deltaMode = 0, now } = sample;
    if (!Number.isFinite(delta) || delta === 0) return { state: previous, shouldStep: false };

    const sign = delta > 0 ? 1 : -1;
    let state;
    if (!previous || previous.video !== video || previous.sign !== sign || now - previous.lastEventAt > GESTURE_GAP_MS) {
      state = { video, sign, distance: 0, lastEventAt: now, steppedInGesture: false };
    } else {
      state = { ...previous, lastEventAt: now };
    }

    // A regular mouse wheel arrives as a large pixel delta or as line/page deltas.
    // A precision touchpad arrives as a stream of tiny pixel deltas.
    const discrete = deltaMode !== 0 || Math.abs(delta) >= TRACKPAD_STEP_DISTANCE;
    if (discrete) {
      return { state: { ...state, distance: 0, steppedInGesture: true }, shouldStep: true };
    }
    if (state.steppedInGesture) return { state, shouldStep: false };

    const distance = state.distance + Math.abs(delta);
    if (distance >= TRACKPAD_STEP_DISTANCE) {
      return { state: { ...state, distance: 0, steppedInGesture: true }, shouldStep: true };
    }
    return { state: { ...state, distance }, shouldStep: false };
  }

  function formatNumber(value) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return '0';
    return numeric.toFixed(2).replace(/\.?0+$/, '');
  }

  function pad2(value) {
    return String(value).padStart(2, '0');
  }

  function formatClock(totalSeconds, options = {}) {
    const numeric = Number(totalSeconds);
    const safe = Number.isFinite(numeric) ? Math.max(0, numeric) : 0;
    const totalMilliseconds = Math.floor(safe * 1000 + 0.0001);
    const wholeSeconds = Math.floor(totalMilliseconds / 1000);
    const hours = Math.floor(wholeSeconds / 3600);
    const minutes = Math.floor((wholeSeconds % 3600) / 60);
    const seconds = wholeSeconds % 60;
    const base = hours > 0 ? `${hours}:${pad2(minutes)}:${pad2(seconds)}` : `${pad2(minutes)}:${pad2(seconds)}`;
    if (!options.milliseconds) return base;
    return `${base}.${String(totalMilliseconds % 1000).padStart(3, '0')}`;
  }

  function stepLabel(step, unit) {
    return unit === UNITS.FRAMES ? `${step} 帧` : `${formatNumber(step)} 秒`;
  }

  const api = {
    VERSION,
    UNITS,
    MODIFIERS,
    STANDARD_FRAME_RATES,
    LIMITS,
    DEFAULTS,
    GESTURE_GAP_MS,
    TRACKPAD_STEP_DISTANCE,
    clamp,
    createDefaultSettings,
    normalizeSettings,
    snapFrameRate,
    resolveFrameRate,
    seekDeltaSeconds,
    getStepValue,
    getStepLimit,
    clampPlaybackTime,
    getSeekTarget,
    getFrameStepTarget,
    getWheelDelta,
    modifierMatches,
    nextWheelGesture,
    formatNumber,
    formatClock,
    stepLabel,
  };

  root.WheelSeekCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
