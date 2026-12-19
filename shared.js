(function initWheelSeekCore(root) {
  'use strict';

  const VERSION = '1.1.0';
  const UNITS = Object.freeze({ SECONDS: 'seconds', FRAMES: 'frames' });
  const MODIFIERS = Object.freeze({ NONE: 'none', ALT: 'alt', SHIFT: 'shift' });
  const DEFAULT_LANGUAGE = 'auto';
  const LANGUAGE_IDS = Object.freeze(['zh_CN', 'en', 'ja', 'ko', 'ru']);
  const LANGUAGE_NAMES = Object.freeze({
    zh_CN: '简体中文',
    en: 'English',
    ja: '日本語',
    ko: '한국어',
    ru: 'Русский',
  });
  const STANDARD_FRAME_RATES = Object.freeze([23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 120]);
  const LIMITS = Object.freeze({
    seconds: Object.freeze({ min: 0.1, max: 600 }),
    frames: Object.freeze({ min: 1, max: 600 }),
    frameRate: Object.freeze({ min: 1, max: 240 }),
  });
  const DEFAULTS = Object.freeze({
    enabled: true,
    language: DEFAULT_LANGUAGE,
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
      language:
        source.language === 'auto' || LANGUAGE_IDS.includes(source.language) ? source.language : defaults.language,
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

  function russianFrameWord(value) {
    const numeric = Math.abs(Number(value));
    if (!Number.isInteger(numeric)) return 'кадра';
    const lastTwo = numeric % 100;
    const last = numeric % 10;
    if (last === 1 && lastTwo !== 11) return 'кадр';
    if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return 'кадра';
    return 'кадров';
  }

  const MESSAGES = Object.freeze({
    zh_CN: Object.freeze({
      htmlLang: 'zh-CN',
      documentTitle: 'WheelSeek 滚轮快进',
      brandTagline: '滚轮快进 · 视频回退',
      enabled: '已开启',
      paused: '已暂停',
      enableAria: '启用滚轮快进',
      scopeTitle: '仅在视频上接管滚轮',
      scopeDescription: '指针进入视频画面，或视频全屏时生效',
      configLegend: 'WheelSeek 选项',
      stepTitle: '单次步进',
      modeGroupLabel: '步进单位',
      unitSeconds: '按秒',
      unitFrames: '按帧',
      stepperLabel: '调整单次步进',
      decrementLabel: '减小单次步进',
      incrementLabel: '增大单次步进',
      stepValueLabelSeconds: '单次步进秒数',
      stepValueLabelFrames: '单次步进帧数',
      unitSecondsShort: '秒',
      unitFramesShort: '帧',
      presetsLabel: '常用步长',
      frameRateTitle: '视频帧率',
      frameRateHelp: '决定一帧换算成多少秒',
      frameRateAria: '视频帧率',
      frameRateAuto: '自动识别（默认 30）',
      directionGroupLabel: '方向和触发方式',
      directionGroupAria: '向下滚动时快进还是快退',
      scrollDownTitle: '向下滚动',
      scrollDownDescription: '向上滚动自动反向',
      fastForward: '快进',
      rewind: '快退',
      modifierTitle: '触发按键',
      modifierDescription: '和滚轮一起按住',
      modifierAria: '触发滚轮控制需要按住的键',
      modifierNone: '无需按键',
      modifierAlt: '按住 Alt',
      modifierShift: '按住 Shift',
      pauseTitle: '按帧时暂停',
      pauseDescriptionOn: '步进后保持暂停',
      pauseDescriptionOff: '仅按帧时可用',
      toastTitle: '显示步进提示',
      toastDescription: '视频画面上方短暂提示',
      saveSaving: '正在保存…',
      saveSaved: '已保存',
      saveFailed: '保存失败，请重试',
      saveAutoSaved: '已自动保存',
      loadFailed: '读取失败，已使用默认值',
      saveIdle: '设置自动保存',
      resetTitle: '恢复所有选项的默认值',
      reset: '恢复默认',
      resetDone: '已恢复默认',
      languageLabel: '界面语言',
      languageAuto: '跟随浏览器',
      live: '直播',
      pausedSuffix: ' · 已暂停',
      amount(value, unit) {
        return unit === UNITS.FRAMES ? `${formatNumber(value)} 帧` : `${formatNumber(value)} 秒`;
      },
      stepHint(value, unit, frameRate) {
        if (unit === UNITS.SECONDS) return `每次滚动跳转 ${formatNumber(value)} 秒`;
        if (frameRate === 'auto') return `每次滚动跳转 ${formatNumber(value)} 帧（按自动帧率换算）`;
        return `每次滚动跳转 ${formatNumber(value)} 帧 · ${formatNumber(frameRate)} fps`;
      },
      presetAria(value, unit) {
        return `单次${unit === UNITS.FRAMES ? '步进' : '跳转'} ${formatNumber(value)} ${unit === UNITS.FRAMES ? '帧' : '秒'}`;
      },
    }),
    en: Object.freeze({
      htmlLang: 'en',
      documentTitle: 'WheelSeek — Scroll to seek',
      brandTagline: 'Wheel seek · video rewind',
      enabled: 'On',
      paused: 'Off',
      enableAria: 'Enable WheelSeek',
      scopeTitle: 'Wheel control only over video',
      scopeDescription: 'Works over the video picture or in fullscreen',
      configLegend: 'WheelSeek options',
      stepTitle: 'Step size',
      modeGroupLabel: 'Step unit',
      unitSeconds: 'Seconds',
      unitFrames: 'Frames',
      stepperLabel: 'Adjust step size',
      decrementLabel: 'Decrease step',
      incrementLabel: 'Increase step',
      stepValueLabelSeconds: 'Step size in seconds',
      stepValueLabelFrames: 'Step size in frames',
      unitSecondsShort: 's',
      unitFramesShort: 'frames',
      presetsLabel: 'Common steps',
      frameRateTitle: 'Video frame rate',
      frameRateHelp: 'Seconds per frame',
      frameRateAria: 'Video frame rate',
      frameRateAuto: 'Auto (30 fps)',
      directionGroupLabel: 'Direction and trigger',
      directionGroupAria: 'What scrolling down does',
      scrollDownTitle: 'Scroll down',
      scrollDownDescription: 'Scrolling up reverses direction',
      fastForward: 'Fast-forward',
      rewind: 'Rewind',
      modifierTitle: 'Trigger key',
      modifierDescription: 'Hold it with the wheel',
      modifierAria: 'Key to hold for wheel control',
      modifierNone: 'No modifier',
      modifierAlt: 'Hold Alt',
      modifierShift: 'Hold Shift',
      pauseTitle: 'Pause on frame step',
      pauseDescriptionOn: 'Stays paused after step',
      pauseDescriptionOff: 'Frames mode only',
      toastTitle: 'Show step toast',
      toastDescription: 'Brief toast over video',
      saveSaving: 'Saving…',
      saveSaved: 'Saved',
      saveFailed: 'Save failed. Try again.',
      saveAutoSaved: 'Saved automatically',
      loadFailed: 'Load failed. Using defaults.',
      saveIdle: 'Settings save automatically',
      resetTitle: 'Restore all options to their defaults',
      reset: 'Reset',
      resetDone: 'Defaults restored',
      languageLabel: 'Interface language',
      languageAuto: 'Auto (browser)',
      live: 'LIVE',
      pausedSuffix: ' · paused',
      amount(value, unit) {
        const numeric = formatNumber(value);
        if (unit === UNITS.FRAMES) return `${numeric} ${Number(value) === 1 ? 'frame' : 'frames'}`;
        return `${numeric} s`;
      },
      stepHint(value, unit, frameRate) {
        if (unit === UNITS.SECONDS) return `Each step: ${formatNumber(value)} s`;
        if (frameRate === 'auto') return `Each step: ${this.amount(value, unit)} · auto fps`;
        return `Each step: ${this.amount(value, unit)} · ${formatNumber(frameRate)} fps`;
      },
      presetAria(value, unit) {
        return `Set step to ${this.amount(value, unit)}`;
      },
    }),
    ja: Object.freeze({
      htmlLang: 'ja',
      documentTitle: 'WheelSeek — ホイールで動画シーク',
      brandTagline: 'ホイールでシーク · 動画を前後に',
      enabled: 'オン',
      paused: 'オフ',
      enableAria: 'WheelSeek を有効にする',
      scopeTitle: 'ホイール操作は動画の上だけ',
      scopeDescription: '動画上にポインターがあるとき、または全画面時に有効',
      configLegend: 'WheelSeek の設定',
      stepTitle: '1回のステップ',
      modeGroupLabel: 'ステップ単位',
      unitSeconds: '秒',
      unitFrames: 'フレーム',
      stepperLabel: 'ステップ量を調整',
      decrementLabel: 'ステップを減らす',
      incrementLabel: 'ステップを増やす',
      stepValueLabelSeconds: '1回のステップ（秒）',
      stepValueLabelFrames: '1回のステップ（フレーム）',
      unitSecondsShort: '秒',
      unitFramesShort: 'フレーム',
      presetsLabel: 'よく使うステップ',
      frameRateTitle: '動画のフレームレート',
      frameRateHelp: '1フレームの秒数',
      frameRateAria: '動画のフレームレート',
      frameRateAuto: '自動（既定 30）',
      directionGroupLabel: '方向と修飾キー',
      directionGroupAria: '下スクロール時の動作',
      scrollDownTitle: '下にスクロール',
      scrollDownDescription: '上スクロールは逆方向',
      fastForward: '早送り',
      rewind: '巻き戻し',
      modifierTitle: '修飾キー',
      modifierDescription: 'ホイールと一緒に押す',
      modifierAria: 'ホイール操作時に押すキー',
      modifierNone: 'なし',
      modifierAlt: 'Alt を押す',
      modifierShift: 'Shift を押す',
      pauseTitle: 'フレームで一時停止',
      pauseDescriptionOn: 'ステップ後も一時停止',
      pauseDescriptionOff: 'フレームモードのみ',
      toastTitle: 'ステップ通知を表示',
      toastDescription: '動画の上に短く表示',
      saveSaving: '保存中…',
      saveSaved: '保存しました',
      saveFailed: '保存に失敗しました',
      saveAutoSaved: '自動保存しました',
      loadFailed: '読み込めませんでした',
      saveIdle: '設定は自動保存',
      resetTitle: 'すべての設定を既定値に戻す',
      reset: '既定に戻す',
      resetDone: '既定値に戻しました',
      languageLabel: '表示言語',
      languageAuto: '自動（ブラウザー）',
      live: 'ライブ',
      pausedSuffix: ' · 一時停止',
      amount(value, unit) {
        return unit === UNITS.FRAMES ? `${formatNumber(value)} フレーム` : `${formatNumber(value)} 秒`;
      },
      stepHint(value, unit, frameRate) {
        if (unit === UNITS.SECONDS) return `1回: ${formatNumber(value)} 秒`;
        if (frameRate === 'auto') return `1回: ${this.amount(value, unit)} · 自動 fps`;
        return `1回: ${this.amount(value, unit)} · ${formatNumber(frameRate)} fps`;
      },
      presetAria(value, unit) {
        return `1回の移動量を ${this.amount(value, unit)} に設定`;
      },
    }),
    ko: Object.freeze({
      htmlLang: 'ko',
      documentTitle: 'WheelSeek — 휠로 동영상 탐색',
      brandTagline: '휠 탐색 · 영상 되감기',
      enabled: '켜짐',
      paused: '꺼짐',
      enableAria: 'WheelSeek 사용 설정',
      scopeTitle: '동영상 위에서만 휠 제어',
      scopeDescription: '포인터가 동영상 위에 있거나 전체 화면일 때 작동',
      configLegend: 'WheelSeek 옵션',
      stepTitle: '한 번 이동',
      modeGroupLabel: '이동 단위',
      unitSeconds: '초',
      unitFrames: '프레임',
      stepperLabel: '이동량 조절',
      decrementLabel: '이동량 줄이기',
      incrementLabel: '이동량 늘리기',
      stepValueLabelSeconds: '이동할 초',
      stepValueLabelFrames: '이동할 프레임',
      unitSecondsShort: '초',
      unitFramesShort: '프레임',
      presetsLabel: '자주 쓰는 이동량',
      frameRateTitle: '동영상 프레임 속도',
      frameRateHelp: '프레임당 초',
      frameRateAria: '동영상 프레임 속도',
      frameRateAuto: '자동(기본 30)',
      directionGroupLabel: '방향 및 보조 키',
      directionGroupAria: '아래로 스크롤할 때 동작',
      scrollDownTitle: '아래로 스크롤',
      scrollDownDescription: '위로 스크롤하면 반대 방향',
      fastForward: '빨리 감기',
      rewind: '되감기',
      modifierTitle: '보조 키',
      modifierDescription: '휠과 함께 누르기',
      modifierAria: '휠 제어 시 함께 누를 키',
      modifierNone: '사용 안 함',
      modifierAlt: 'Alt 누르기',
      modifierShift: 'Shift 누르기',
      pauseTitle: '프레임 이동 시 일시정지',
      pauseDescriptionOn: '이동 후에도 일시정지 유지',
      pauseDescriptionOff: '프레임 모드에서만 사용',
      toastTitle: '이동 알림 표시',
      toastDescription: '동영상 위에 잠시 표시',
      saveSaving: '저장 중…',
      saveSaved: '저장됨',
      saveFailed: '저장 실패',
      saveAutoSaved: '자동 저장됨',
      loadFailed: '불러오기 실패',
      saveIdle: '설정 자동 저장',
      resetTitle: '모든 옵션을 기본값으로 되돌리기',
      reset: '기본값',
      resetDone: '기본값으로 복원됨',
      languageLabel: '인터페이스 언어',
      languageAuto: '자동(브라우저)',
      live: '라이브',
      pausedSuffix: ' · 일시정지',
      amount(value, unit) {
        return unit === UNITS.FRAMES ? `${formatNumber(value)}프레임` : `${formatNumber(value)}초`;
      },
      stepHint(value, unit, frameRate) {
        if (unit === UNITS.SECONDS) return `스크롤할 때마다 ${formatNumber(value)}초 이동`;
        if (frameRate === 'auto') return `스크롤할 때마다 ${this.amount(value, unit)} · 프레임 속도 자동`;
        return `스크롤할 때마다 ${this.amount(value, unit)} · ${formatNumber(frameRate)} fps`;
      },
      presetAria(value, unit) {
        return `한 번에 ${this.amount(value, unit)} 이동하도록 설정`;
      },
    }),
    ru: Object.freeze({
      htmlLang: 'ru',
      documentTitle: 'WheelSeek — перемотка видео колесом',
      brandTagline: 'Перемотка видео колесом',
      enabled: 'Вкл.',
      paused: 'Выкл.',
      enableAria: 'Включить WheelSeek',
      scopeTitle: 'Колесо управляет только видео',
      scopeDescription: 'Работает над видео или в полноэкранном режиме',
      configLegend: 'Настройки WheelSeek',
      stepTitle: 'Размер шага',
      modeGroupLabel: 'Единица шага',
      unitSeconds: 'Секунды',
      unitFrames: 'Кадры',
      stepperLabel: 'Настроить размер шага',
      decrementLabel: 'Уменьшить шаг',
      incrementLabel: 'Увеличить шаг',
      stepValueLabelSeconds: 'Шаг в секундах',
      stepValueLabelFrames: 'Шаг в кадрах',
      unitSecondsShort: 'с',
      unitFramesShort: 'кадр',
      presetsLabel: 'Быстрые значения',
      frameRateTitle: 'Частота кадров',
      frameRateHelp: 'Секунд на кадр',
      frameRateAria: 'Частота кадров видео',
      frameRateAuto: 'Авто (30 fps)',
      directionGroupLabel: 'Направление и клавиша',
      directionGroupAria: 'Действие при прокрутке вниз',
      scrollDownTitle: 'Прокрутка вниз',
      scrollDownDescription: 'Вверх — в обратную сторону',
      fastForward: 'Вперёд',
      rewind: 'Назад',
      modifierTitle: 'Клавиша-модификатор',
      modifierDescription: 'Вместе с прокруткой',
      modifierAria: 'Клавиша для управления колесом',
      modifierNone: 'Без клавиши',
      modifierAlt: 'Удерживать Alt',
      modifierShift: 'Удерживать Shift',
      pauseTitle: 'Пауза на кадрах',
      pauseDescriptionOn: 'Остаётся на паузе',
      pauseDescriptionOff: 'Только для кадров',
      toastTitle: 'Уведомление о шаге',
      toastDescription: 'Кратко над видео',
      saveSaving: 'Сохранение…',
      saveSaved: 'Сохранено',
      saveFailed: 'Ошибка сохранения',
      saveAutoSaved: 'Сохранено автоматически',
      loadFailed: 'Ошибка загрузки',
      saveIdle: 'Настройки сохраняются автоматически',
      resetTitle: 'Вернуть все параметры к значениям по умолчанию',
      reset: 'Сбросить',
      resetDone: 'Настройки сброшены',
      languageLabel: 'Язык интерфейса',
      languageAuto: 'Авто (браузер)',
      live: 'эфир',
      pausedSuffix: ' · пауза',
      amount(value, unit) {
        if (unit === UNITS.FRAMES) return `${formatNumber(value)} ${russianFrameWord(value)}`;
        return `${formatNumber(value)} с`;
      },
      stepHint(value, unit, frameRate) {
        if (unit === UNITS.SECONDS) return `Шаг: ${formatNumber(value)} с`;
        if (frameRate === 'auto') return `Шаг: ${this.amount(value, unit)} · авто fps`;
        return `Шаг: ${this.amount(value, unit)} · ${formatNumber(frameRate)} fps`;
      },
      presetAria(value, unit) {
        return `Задать шаг: ${this.amount(value, unit)}`;
      },
    }),
  });

  function resolveLanguage(language, browserLanguage) {
    if (LANGUAGE_IDS.includes(language)) return language;
    const base = String(browserLanguage || '').trim().toLowerCase().split(/[-_]/)[0];
    if (base === 'zh') return 'zh_CN';
    if (LANGUAGE_IDS.includes(base)) return base;
    return 'en';
  }

  function getMessages(language) {
    const code = LANGUAGE_IDS.includes(language) ? language : 'en';
    return MESSAGES[code];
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

  function stepLabel(step, unit, language = 'zh_CN') {
    return getMessages(language).amount(step, unit);
  }

  const api = {
    VERSION,
    UNITS,
    MODIFIERS,
    DEFAULT_LANGUAGE,
    LANGUAGE_IDS,
    LANGUAGE_NAMES,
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
    resolveLanguage,
    getMessages,
  };

  root.WheelSeekCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
