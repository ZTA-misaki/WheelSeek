(function initWheelSeekContent() {
  'use strict';

  const Core = globalThis.WheelSeekCore;
  if (!Core || globalThis.__wheelSeekContentLoaded) return;
  globalThis.__wheelSeekContentLoaded = true;

  const FALLBACK_FPS = 30;
  const TOAST_VISIBLE_MS = 1100;
  const TOAST_EXIT_MS = 190;
  const browserLanguage =
    typeof chrome !== 'undefined' && chrome.i18n && typeof chrome.i18n.getUILanguage === 'function'
      ? chrome.i18n.getUILanguage()
      : typeof navigator !== 'undefined'
        ? navigator.language
        : 'en';

  let settings = Core.createDefaultSettings();
  let settingsLoaded = false;
  let gestureState = null;
  let lastActiveVideo = null;
  let toast = null;

  // Per-video frame anchors and frame-rate samples, kept off the page's own JS.
  const videoMeta = new WeakMap();

  function isVideoElement(node) {
    return Boolean(node) && node.nodeType === 1 && node.localName === 'video';
  }

  function isVisibleVideo(video) {
    if (!isVideoElement(video) || !video.isConnected) return false;
    const rect = video.getBoundingClientRect();
    if (rect.width < 32 || rect.height < 18) return false;
    if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= window.innerWidth || rect.top >= window.innerHeight) {
      return false;
    }
    const style = window.getComputedStyle(video);
    return style.display !== 'none' && style.visibility !== 'hidden' && style.visibility !== 'collapse' && Number(style.opacity) !== 0;
  }

  function getFullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }

  function videoFromEventPath(event) {
    if (typeof event.composedPath !== 'function') return null;
    for (const node of event.composedPath()) {
      if (isVideoElement(node) && isVisibleVideo(node)) return node;
    }
    return null;
  }

  function collectVideosDeep(root) {
    const found = new Set();
    const queue = [root];
    const seen = new Set();
    let visitedElements = 0;

    while (queue.length) {
      const scope = queue.shift();
      if (!scope || seen.has(scope)) continue;
      seen.add(scope);
      if (isVideoElement(scope)) found.add(scope);
      if (typeof scope.querySelectorAll !== 'function') continue;
      for (const video of scope.querySelectorAll('video')) found.add(video);
      for (const element of scope.querySelectorAll('*')) {
        if (++visitedElements > 6000) break;
        if (element.shadowRoot && !seen.has(element.shadowRoot)) queue.push(element.shadowRoot);
      }
      if (visitedElements > 6000) break;
    }
    return [...found];
  }

  function fullscreenVideo(fullscreen, event) {
    // The wheel may originate inside a shadow root that ordinary document
    // queries cannot see. The composed path still identifies its video.
    const fromPath = videoFromEventPath(event);
    if (fromPath) return fromPath;
    if (isVideoElement(fullscreen)) return isVisibleVideo(fullscreen) ? fullscreen : null;

    const candidates = collectVideosDeep(fullscreen).filter(isVisibleVideo);
    if (!candidates.length) return null;
    candidates.sort((a, b) => {
      const playingDifference = Number(Boolean(b.paused)) - Number(Boolean(a.paused));
      if (playingDifference) return playingDifference;
      const activeDifference = Number(b === lastActiveVideo) - Number(a === lastActiveVideo);
      if (activeDifference) return activeDifference;
      const aRect = a.getBoundingClientRect();
      const bRect = b.getBoundingClientRect();
      return bRect.width * bRect.height - aRect.width * aRect.height;
    });
    return candidates[0];
  }

  function pointHitsVideo(video, x, y) {
    const rect = video.getBoundingClientRect();
    return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
  }

  function elementsFromPointDeep(x, y) {
    if (typeof document.elementsFromPoint !== 'function') return [];
    const hits = Array.from(document.elementsFromPoint(x, y));
    for (let index = 0; index < hits.length && index < 240; index += 1) {
      const element = hits[index];
      const shadowRoot = element && element.shadowRoot;
      if (!shadowRoot || typeof shadowRoot.elementsFromPoint !== 'function') continue;
      const innerHits = Array.from(shadowRoot.elementsFromPoint(x, y));
      if (innerHits.length) hits.splice(index + 1, 0, ...innerHits);
    }
    return hits;
  }

  function findVideoAtPoint(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    const hits = elementsFromPointDeep(x, y);

    // elementsFromPoint preserves paint order, so the first video is the
    // topmost video actually present at the pointer (even under player UI).
    for (const element of hits) {
      if (isVideoElement(element) && isVisibleVideo(element) && pointHitsVideo(element, x, y)) return element;
    }

    // Fallback for videos inside an open shadow root when the browser did not
    // include shadow descendants in the hit list.
    const shadowRoots = new Set();
    for (const element of hits) {
      if (element && element.shadowRoot) shadowRoots.add(element.shadowRoot);
    }
    for (const root of shadowRoots) {
      for (const video of root.querySelectorAll('video')) {
        if (isVisibleVideo(video) && pointHitsVideo(video, x, y)) return video;
      }
    }

    for (const video of document.querySelectorAll('video')) {
      if (isVisibleVideo(video) && pointHitsVideo(video, x, y)) return video;
    }
    return null;
  }

  function resolveTargetVideo(event) {
    const fullscreen = getFullscreenElement();
    if (fullscreen) return fullscreenVideo(fullscreen, event);

    const fromPath = videoFromEventPath(event);
    if (fromPath) return fromPath;
    return findVideoAtPoint(Number(event.clientX), Number(event.clientY));
  }

  function getVideoMeta(video) {
    let meta = videoMeta.get(video);
    if (!meta) {
      meta = {
        fps: null,
        samples: [],
        lastMediaTime: null,
        lastPresentedFrames: null,
        framePts: null,
        observing: false,
      };
      videoMeta.set(video, meta);
    }
    return meta;
  }

  function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  function observeFrameRate(video) {
    if (typeof video.requestVideoFrameCallback !== 'function') return;
    const meta = getVideoMeta(video);
    if (meta.observing) return;

    const onFrame = (_now, frameInfo) => {
      meta.observing = false;
      if (!video.isConnected) return;

      const mediaTime = Number(frameInfo.mediaTime);
      const presentedFrames = Number(frameInfo.presentedFrames);
      if (Number.isFinite(mediaTime)) {
        // Anchor is valid only for the frame currently on screen. A seeking
        // event invalidates it until the destination frame is presented.
        meta.framePts = mediaTime;
        if (meta.lastMediaTime !== null && Number.isFinite(presentedFrames) && meta.lastPresentedFrames !== null) {
          const elapsed = mediaTime - meta.lastMediaTime;
          const frameCount = presentedFrames - meta.lastPresentedFrames;
          if (elapsed > 0.004 && elapsed < 0.2 && frameCount > 0 && frameCount <= 30) {
            const candidate = frameCount / elapsed;
            if (candidate >= 5 && candidate <= 240) {
              meta.samples.push(candidate);
              if (meta.samples.length > 7) meta.samples.shift();
              if (meta.samples.length >= 2) meta.fps = median(meta.samples);
            }
          }
        }
        meta.lastMediaTime = mediaTime;
      }
      meta.lastPresentedFrames = Number.isFinite(presentedFrames) ? presentedFrames : null;

      if (video.isConnected) {
        try {
          meta.observing = true;
          video.requestVideoFrameCallback(onFrame);
        } catch (_error) {
          meta.observing = false;
        }
      }
    };

    try {
      meta.observing = true;
      video.requestVideoFrameCallback(onFrame);
    } catch (_error) {
      meta.observing = false;
    }
  }

  function resolvedFps(video) {
    const meta = videoMeta.get(video);
    return Core.resolveFrameRate(settings.frameRate, meta && meta.fps ? meta.fps : FALLBACK_FPS);
  }

  function seekBounds(video) {
    if (Number.isFinite(video.duration) && video.duration > 0) {
      return { start: 0, end: video.duration };
    }
    try {
      const seekable = video.seekable;
      if (seekable && seekable.length > 0) {
        const current = Number(video.currentTime) || 0;
        return {
          start: Math.min(seekable.start(0), Math.max(0, current)),
          end: Math.max(seekable.end(seekable.length - 1), current),
        };
      }
    } catch (_error) {
      // A video without usable seekable ranges is handled as an open interval.
    }
    return { start: 0, end: Infinity };
  }

  function createToastController() {
    const host = document.createElement('wheelseek-toast');
    host.id = 'wheelseek-toast-host';
    host.setAttribute('popover', 'manual');
    host.style.cssText = [
      'position: fixed !important',
      'inset: auto !important',
      'top: max(18px, env(safe-area-inset-top)) !important',
      'left: 50% !important',
      'right: auto !important',
      'bottom: auto !important',
      'transform: translateX(-50%) !important',
      'margin: 0 !important',
      'padding: 0 !important',
      'border: 0 !important',
      'background: transparent !important',
      'width: max-content !important',
      'height: auto !important',
      'max-width: calc(100vw - 24px) !important',
      'overflow: visible !important',
      'pointer-events: none !important',
      'z-index: 2147483647 !important',
    ].join('; ');

    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      :host(:popover-open) { display: block; }
      .toast {
        box-sizing: border-box;
        display: flex;
        align-items: center;
        gap: 10px;
        max-width: 100%;
        padding: 9px 14px 9px 9px;
        border: 1px solid rgba(255, 255, 255, 0.14);
        border-radius: 16px;
        background: rgba(17, 22, 27, 0.95);
        box-shadow: 0 16px 40px rgba(0, 0, 0, 0.34), 0 2px 8px rgba(0, 0, 0, 0.22);
        color: #ffffff;
        font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
        line-height: 1.2;
        white-space: nowrap;
        opacity: 0;
        transform: translateY(-10px) scale(0.97);
        transition: opacity 160ms ease, transform 200ms cubic-bezier(0.2, 0.8, 0.2, 1);
      }
      .toast.is-visible { opacity: 1; transform: translateY(0) scale(1); }
      .icon {
        flex: none;
        display: grid;
        place-items: center;
        width: 32px;
        height: 32px;
        border-radius: 11px;
        background: linear-gradient(135deg, #ff7d4d, #ff4b32);
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.26);
      }
      .icon svg { display: block; width: 18px; height: 18px; fill: currentColor; }
      .icon.is-backward svg { transform: scaleX(-1); }
      .copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
      .title {
        overflow: hidden;
        font-size: 13px;
        font-weight: 650;
        letter-spacing: 0.01em;
        text-overflow: ellipsis;
      }
      .time {
        color: rgba(255, 255, 255, 0.58);
        font-size: 11.5px;
        font-variant-numeric: tabular-nums;
      }
    `;

    const toastElement = document.createElement('div');
    toastElement.className = 'toast';
    toastElement.setAttribute('role', 'status');
    toastElement.setAttribute('aria-live', 'polite');

    const icon = document.createElement('span');
    icon.className = 'icon';
    icon.setAttribute('aria-hidden', 'true');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute(
      'd',
      'M4.7 4.9c-.8-.45-1.7.12-1.7 1.02v12.16c0 .9 1 1.47 1.7 1.02l9.6-6.08c.67-.42.67-1.4 0-1.82L4.7 4.9Zm11.6-.7c0-.72.58-1.3 1.3-1.3s1.3.58 1.3 1.3v15.6c0 .72-.58 1.3-1.3 1.3s-1.3-.58-1.3-1.3V4.2Z'
    );
    svg.appendChild(path);
    icon.appendChild(svg);

    const copy = document.createElement('div');
    copy.className = 'copy';
    const title = document.createElement('div');
    title.className = 'title';
    const time = document.createElement('div');
    time.className = 'time';
    copy.append(title, time);
    toastElement.append(icon, copy);
    shadow.append(style, toastElement);
    (document.documentElement || document.body).appendChild(host);

    let visibleTimer = null;
    let exitTimer = null;
    let fallbackMode = false;

    function isOpen() {
      try {
        return host.matches(':popover-open');
      } catch (_error) {
        return false;
      }
    }

    function revealHost() {
      if (fallbackMode) {
        host.style.setProperty('display', 'block', 'important');
        return;
      }
      try {
        // Re-opening an already visible popover moves it to the end of the top
        // layer. Without this, a toast that was visible before entering
        // fullscreen would sit underneath the freshly promoted fullscreen
        // element until it had timed out once.
        if (isOpen()) host.hidePopover();
        host.showPopover();
      } catch (_error) {
        // Native video fullscreen can reject ordinary top-layer popovers.
        // Move the toast into the fullscreen container when that happens.
        fallbackMode = true;
        host.removeAttribute('popover');
        const fullscreen = getFullscreenElement();
        if (fullscreen && !isVideoElement(fullscreen)) fullscreen.appendChild(host);
        host.style.setProperty('display', 'block', 'important');
      }
    }

    function concealHost() {
      if (fallbackMode) {
        host.style.setProperty('display', 'none', 'important');
        return;
      }
      try {
        if (isOpen()) host.hidePopover();
      } catch (_error) {
        // Nothing to conceal if the browser already disposed the popover.
      }
    }

    function hideNow() {
      clearTimeout(visibleTimer);
      clearTimeout(exitTimer);
      toastElement.classList.remove('is-visible');
      concealHost();
    }

    function show(content) {
      clearTimeout(visibleTimer);
      clearTimeout(exitTimer);
      title.textContent = content.title;
      time.textContent = content.time;
      icon.classList.toggle('is-backward', !content.forward);
      revealHost();
      requestAnimationFrame(() => toastElement.classList.add('is-visible'));
      visibleTimer = window.setTimeout(() => {
        toastElement.classList.remove('is-visible');
        exitTimer = window.setTimeout(concealHost, TOAST_EXIT_MS);
      }, TOAST_VISIBLE_MS);
    }

    return { show, hideNow };
  }

  function showSeekToast(video, forward, targetTime, wasPlaying) {
    if (!toast) toast = createToastController();
    const messages = Core.getMessages(Core.resolveLanguage(settings.language, browserLanguage));
    const frames = settings.unit === Core.UNITS.FRAMES;
    const clockOptions = frames ? { milliseconds: true } : {};
    const currentLabel = Core.formatClock(targetTime, clockOptions);
    let durationLabel = messages.live;
    if (Number.isFinite(video.duration) && video.duration > 0) {
      durationLabel = Core.formatClock(video.duration, clockOptions);
    }
    const extra = frames && settings.pauseOnFrameStep && wasPlaying ? messages.pausedSuffix : '';
    const amount = messages.amount(frames ? settings.frames : settings.seconds, settings.unit);
    toast.show({
      title: `${forward ? messages.fastForward : messages.rewind} ${amount}`,
      time: `${currentLabel} / ${durationLabel}${extra}`,
      forward,
    });
  }

  function performStep(video, forward) {
    lastActiveVideo = video;
    const frames = settings.unit === Core.UNITS.FRAMES;
    const wasPlaying = !video.paused && !video.ended;

    if (frames) {
      observeFrameRate(video);
      if (settings.pauseOnFrameStep && !video.paused) {
        try {
          video.pause();
        } catch (_error) {
          // Some embedded players expose read-only media methods. The seek
          // below still works, and the following wheel event can try again.
        }
      }
    }

    const fps = frames ? resolvedFps(video) : FALLBACK_FPS;
    let targetTime;
    if (frames) {
      const meta = videoMeta.get(video);
      targetTime = Core.getFrameStepTarget(
        video.currentTime,
        meta ? meta.framePts : null,
        fps,
        settings.frames,
        forward,
      );
      targetTime = Core.clampPlaybackTime(targetTime, seekBounds(video));
    } else {
      targetTime = Core.getSeekTarget(video.currentTime, settings.seconds, forward ? 1 : -1, seekBounds(video));
    }

    try {
      video.currentTime = targetTime;
    } catch (_error) {
      return;
    }

    if (settings.showToast) showSeekToast(video, forward, targetTime, wasPlaying);
  }

  function onWheel(event) {
    if (!settingsLoaded || !settings.enabled) return;
    if (!Core.modifierMatches(event, settings.modifier)) return;

    const delta = Core.getWheelDelta(event);
    if (!delta) return;

    const video = resolveTargetVideo(event);
    if (!video) return;

    // From this point on the pointer is either over a video's playback area
    // or a video is fullscreen. WheelSeek owns this wheel event.
    event.preventDefault();
    event.stopImmediatePropagation();

    const decision = Core.nextWheelGesture(gestureState, {
      video,
      delta,
      deltaMode: Number(event.deltaMode) || 0,
      now: performance.now(),
    });
    gestureState = decision.state;
    if (!decision.shouldStep) return;

    const wantsForward = delta > 0;
    const forward = settings.invertDirection ? !wantsForward : wantsForward;
    performStep(video, forward);
  }

  window.addEventListener('wheel', onWheel, { capture: true, passive: false });

  // Our own seek also fires `seeking`; clearing the step anchor makes sure a
  // quick follow-up wheel cannot step relative to a frame that is already gone.
  // It is repopulated by requestVideoFrameCallback as soon as the new frame is
  // presented. Frame-rate samples are intentionally left alone.
  document.addEventListener(
    'seeking',
    (event) => {
      if (!isVideoElement(event.target)) return;
      const meta = videoMeta.get(event.target);
      if (meta) meta.framePts = null;
    },
    true,
  );
  document.addEventListener(
    'emptied',
    (event) => {
      if (!isVideoElement(event.target)) return;
      const meta = videoMeta.get(event.target);
      if (!meta) return;
      meta.fps = null;
      meta.samples = [];
      meta.lastMediaTime = null;
      meta.lastPresentedFrames = null;
      meta.framePts = null;
    },
    true,
  );

  // Learn a video's real frame rate while it plays, before the first frame
  // step. This is what makes the default "auto" mode accurate for ordinary
  // playback without waiting several steps to calibrate.
  document.addEventListener(
    'play',
    (event) => {
      if (isVideoElement(event.target)) observeFrameRate(event.target);
    },
    true,
  );
  const observePlayingVideos = () => {
    for (const video of document.querySelectorAll('video')) {
      if (!video.paused && !video.ended) observeFrameRate(video);
    }
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', observePlayingVideos, { once: true });
  } else {
    observePlayingVideos();
  }

  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
    chrome.storage.sync
      .get({ settings: Core.createDefaultSettings() })
      .then((stored) => {
        settings = Core.normalizeSettings(stored && stored.settings);
      })
      .catch(() => {
        // Defaults remain usable if storage is temporarily unavailable.
      })
      .finally(() => {
        settingsLoaded = true;
      });

    if (chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'sync' || !Object.prototype.hasOwnProperty.call(changes, 'settings')) return;
        settings = Core.normalizeSettings(changes.settings.newValue);
        settingsLoaded = true;
        gestureState = null;
        if ((!settings.enabled || !settings.showToast) && toast) toast.hideNow();
      });
    }
  } else {
    settingsLoaded = true;
  }
})();
