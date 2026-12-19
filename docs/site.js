(() => {
  "use strict";

  const root = document.documentElement;
  const isEnglish = String(root.lang || "").toLowerCase().startsWith("en");
  const words = isEnglish
    ? {
        loading: "Loading",
        playing: "Playing",
        paused: "Paused",
        ended: "Ended",
        live: "Live",
        playDemo: "Play demo",
        pauseDemo: "Pause demo",
        atEnd: "At the end",
        atStart: "At the start",
        menuOpen: "Open menu",
        menuClose: "Close menu",
        switchDark: "Switch to dark theme",
        switchLight: "Switch to light theme",
        step: (direction, seconds) => `${direction > 0 ? "Fast-forward" : "Rewind"} ${seconds}s`,
      }
    : {
        loading: "读取中",
        playing: "播放中",
        paused: "已暂停",
        ended: "已结束",
        live: "直播",
        playDemo: "播放演示",
        pauseDemo: "暂停演示",
        atEnd: "已到结尾",
        atStart: "已到开头",
        menuOpen: "打开菜单",
        menuClose: "关闭菜单",
        switchDark: "切换为暗色主题",
        switchLight: "切换为明亮主题",
        step: (direction, seconds) => `${direction > 0 ? "快进" : "快退"} ${seconds} 秒`,
      };
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  const themeToggles = [...document.querySelectorAll("[data-theme-toggle]")];
  const previewButtons = [...document.querySelectorAll("[data-popup-theme]")];
  const previewShots = [...document.querySelectorAll("[data-popup-shot]")];
  let popupTheme = root.dataset.theme === "dark" ? "dark" : "light";

  function setPopupTheme(theme, animate = true) {
    if (theme !== "light" && theme !== "dark") return;
    const changed = popupTheme !== theme;
    popupTheme = theme;

    for (const button of previewButtons) {
      button.setAttribute("aria-pressed", String(button.dataset.popupTheme === theme));
    }
    for (const shot of previewShots) {
      const active = shot.dataset.popupShot === theme;
      if (shot.hidden === !active) continue;
      shot.hidden = !active;
      if (active && changed && animate && typeof shot.animate === "function") {
        shot.animate(
          [
            { opacity: 0, transform: "translateY(5px)" },
            { opacity: 1, transform: "translateY(0)" },
          ],
          { duration: 260, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)" },
        );
      }
    }
  }

  function applyTheme(theme, { persist = true, syncPreview = true } = {}) {
    const next = theme === "dark" ? "dark" : "light";
    root.dataset.theme = next;
    if (themeMeta) themeMeta.setAttribute("content", next === "dark" ? "#0b0f12" : "#f4f0e7");
    for (const toggle of themeToggles) {
      const label = next === "dark" ? words.switchLight : words.switchDark;
      toggle.setAttribute("aria-label", label);
      toggle.setAttribute("title", label);
    }
    if (persist) {
      try {
        localStorage.setItem("wheelseek-theme", next);
      } catch (_) {
        // The toggle still works for this page view when storage is unavailable.
      }
    }
    if (syncPreview) setPopupTheme(next, false);
  }

  function readSavedTheme() {
    try {
      const saved = localStorage.getItem("wheelseek-theme");
      return saved === "light" || saved === "dark" ? saved : null;
    } catch (_) {
      return null;
    }
  }

  applyTheme(root.dataset.theme === "dark" ? "dark" : "light", { persist: false, syncPreview: false });
  setPopupTheme(popupTheme, false);

  for (const toggle of themeToggles) {
    toggle.addEventListener("click", () => {
      applyTheme(root.dataset.theme === "dark" ? "light" : "dark");
    });
  }

  for (const button of previewButtons) {
    button.addEventListener("click", () => setPopupTheme(button.dataset.popupTheme));
  }

  const colorScheme = window.matchMedia("(prefers-color-scheme: dark)");
  const handleSystemTheme = (event) => {
    if (!readSavedTheme()) applyTheme(event.matches ? "dark" : "light", { persist: false });
  };
  if (typeof colorScheme.addEventListener === "function") colorScheme.addEventListener("change", handleSystemTheme);
  else if (typeof colorScheme.addListener === "function") colorScheme.addListener(handleSystemTheme);

  const header = document.querySelector("[data-header]");
  if (header) {
    const syncHeader = () => header.classList.toggle("is-scrolled", window.scrollY > 8);
    window.addEventListener("scroll", syncHeader, { passive: true });
    syncHeader();

    const menuToggle = header.querySelector("[data-menu-toggle]");
    const menu = menuToggle ? document.getElementById(menuToggle.getAttribute("aria-controls") || "") : null;
    if (menuToggle && menu) {
      const setMenu = (open) => {
        header.classList.toggle("is-menu-open", open);
        menuToggle.setAttribute("aria-expanded", String(open));
        menuToggle.setAttribute("aria-label", open ? words.menuClose : words.menuOpen);
      };
      menuToggle.addEventListener("click", () => setMenu(menuToggle.getAttribute("aria-expanded") !== "true"));
      menu.addEventListener("click", (event) => {
        if (event.target.closest("a")) setMenu(false);
      });
      document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && menuToggle.getAttribute("aria-expanded") === "true") {
          setMenu(false);
          menuToggle.focus();
        }
      });
      document.addEventListener("click", (event) => {
        if (menuToggle.getAttribute("aria-expanded") === "true" && !header.contains(event.target)) setMenu(false);
      });
      const wideScreen = window.matchMedia("(min-width: 761px)");
      const closeOnWide = (event) => {
        if (event.matches) setMenu(false);
      };
      if (typeof wideScreen.addEventListener === "function") wideScreen.addEventListener("change", closeOnWide);
      else if (typeof wideScreen.addListener === "function") wideScreen.addListener(closeOnWide);
    }
  }

  const tryVideo = document.querySelector("[data-try-video]");
  if (tryVideo) {
    const timeLabel = document.querySelector("[data-try-time]");
    const durationLabel = document.querySelector("[data-try-duration]");
    const stateLabel = document.querySelector("[data-try-state]");
    const formatTryTime = (value) => {
      const safe = Number.isFinite(value) ? Math.max(0, value) : 0;
      return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(Math.floor(safe % 60)).padStart(2, "0")}.${String(
        Math.floor((safe % 1) * 1000),
      ).padStart(3, "0")}`;
    };
    const paintTryVideo = () => {
      if (timeLabel) timeLabel.textContent = formatTryTime(tryVideo.currentTime);
      if (durationLabel) {
        durationLabel.textContent = Number.isFinite(tryVideo.duration) ? formatTryTime(tryVideo.duration) : words.live;
      }
      if (stateLabel) {
        stateLabel.textContent =
          tryVideo.readyState < 1 ? words.loading : tryVideo.ended ? words.ended : tryVideo.paused ? words.paused : words.playing;
        stateLabel.classList.toggle("is-playing", !tryVideo.paused && !tryVideo.ended);
      }
    };
    for (const eventName of ["timeupdate", "seeked", "loadedmetadata", "durationchange", "play", "pause", "ended"]) {
      tryVideo.addEventListener(eventName, paintTryVideo);
    }
    paintTryVideo();
  }

  const player = document.querySelector("[data-demo-player]");
  if (!player) return;

  const range = player.querySelector("[data-demo-range]");
  const clock = player.querySelector("[data-demo-time]");
  const playButton = player.querySelector("[data-demo-play]");
  const toast = player.querySelector("[data-demo-toast]");
  const toastTitle = player.querySelector("[data-demo-toast-title]");
  const toastTime = player.querySelector("[data-demo-toast-time]");
  if (!range || !clock || !playButton || !toast) return;

  const DURATION = Number(range.max) || 52.2;
  const STEP = 5;
  let time = Number(range.value) || 12;
  let playing = false;
  let rafId = 0;
  let lastFrame = 0;
  let toastTimer = 0;
  let gesture = null;

  function formatTime(seconds) {
    const safe = Math.max(0, Math.min(DURATION, seconds));
    return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(Math.floor(safe % 60)).padStart(2, "0")}`;
  }

  function render() {
    const progress = Math.max(0, Math.min(1, time / DURATION));
    player.style.setProperty("--p", progress.toFixed(4));
    range.value = String(time);
    range.style.setProperty("--pct", `${(progress * 100).toFixed(2)}%`);
    clock.textContent = formatTime(time);
    range.setAttribute("aria-valuetext", `${formatTime(time)} / ${formatTime(DURATION)}`);
  }

  function showToast(title, subtitle) {
    if (!toastTitle || !toastTime) return;
    toastTitle.textContent = title;
    toastTime.textContent = subtitle;
    toast.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), 1250);
  }

  function markInteraction() {
    player.classList.add("has-interacted");
  }

  function stopPlayback() {
    playing = false;
    lastFrame = 0;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    playButton.dataset.playing = "false";
    playButton.setAttribute("aria-label", words.playDemo);
  }

  function frame(timestamp) {
    if (!playing) return;
    if (!lastFrame) lastFrame = timestamp;
    const delta = Math.min(0.06, (timestamp - lastFrame) / 1000);
    lastFrame = timestamp;
    time = Math.min(DURATION, time + delta);
    render();
    if (time >= DURATION - 0.0001) {
    stopPlayback();
      showToast(words.atEnd, `${formatTime(time)} / ${formatTime(DURATION)}`);
      return;
    }
    rafId = requestAnimationFrame(frame);
  }

  function togglePlayback() {
    markInteraction();
    if (playing) {
      stopPlayback();
      return;
    }
    if (time >= DURATION - 0.01) {
      time = 0;
      render();
    }
    playing = true;
    lastFrame = 0;
    playButton.dataset.playing = "true";
    playButton.setAttribute("aria-label", words.pauseDemo);
    rafId = requestAnimationFrame(frame);
  }

  function seekTo(nextTime, direction = 0) {
    const clamped = Math.max(0, Math.min(DURATION, nextTime));
    const moved = Math.abs(clamped - time) > 0.0001;
    time = clamped;
    render();
    if (!direction) return;
    if (!moved) {
      showToast(direction > 0 ? words.atEnd : words.atStart, `${formatTime(time)} / ${formatTime(DURATION)}`);
    } else {
      showToast(
        words.step(direction, STEP),
        `${formatTime(time)} / ${formatTime(DURATION)}`,
      );
    }
  }

  function step(direction) {
    markInteraction();
    seekTo(time + direction * STEP, direction);
  }

  playButton.addEventListener("click", togglePlayback);
  for (const button of player.querySelectorAll("[data-demo-step]")) {
    button.addEventListener("click", () => step(Number(button.dataset.demoStep) || 1));
  }

  range.addEventListener("input", () => {
    markInteraction();
    time = Number(range.value);
    render();
  });

  player.addEventListener(
    "wheel",
    (event) => {
      if (event.ctrlKey || event.metaKey) return;
      const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
      if (!delta) return;
      event.preventDefault();

      const now = performance.now();
      const sign = delta > 0 ? 1 : -1;
      if (!gesture || gesture.sign !== sign || now - gesture.lastAt > 160) {
        gesture = { sign, distance: 0, stepped: false, lastAt: now };
      } else {
        gesture.lastAt = now;
      }

      const discrete = event.deltaMode !== 0 || Math.abs(delta) >= 60;
      let shouldStep = false;
      if (discrete) {
        gesture.distance = 0;
        gesture.stepped = true;
        shouldStep = true;
      } else if (!gesture.stepped) {
        gesture.distance += Math.abs(delta);
        if (gesture.distance >= 60) {
          gesture.distance = 0;
          gesture.stepped = true;
          shouldStep = true;
        }
      }
      if (shouldStep) step(sign);
    },
    { passive: false },
  );

  player.addEventListener("keydown", (event) => {
    if (event.target !== player) return;
    const key = event.key;
    let handled = true;

    if (key === "ArrowDown" || key === "ArrowRight" || key === "PageDown") step(1);
    else if (key === "ArrowUp" || key === "ArrowLeft" || key === "PageUp") step(-1);
    else if (key === "Home") {
      markInteraction();
      seekTo(0);
    } else if (key === "End") {
      markInteraction();
      seekTo(DURATION);
    } else if (key === " " || key === "Spacebar") togglePlayback();
    else handled = false;

    if (handled) event.preventDefault();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopPlayback();
  });

  render();
})();
