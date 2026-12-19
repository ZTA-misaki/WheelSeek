(function initWheelSeekPopup() {
  'use strict';

  const Core = globalThis.WheelSeekCore;
  if (!Core) throw new Error('WheelSeek shared core did not load');

  const browserLanguage =
    typeof chrome !== 'undefined' && chrome.i18n && typeof chrome.i18n.getUILanguage === 'function'
      ? chrome.i18n.getUILanguage()
      : navigator.language;
  const PRESETS = Object.freeze({
    seconds: Object.freeze([1, 3, 5, 10, 30]),
    frames: Object.freeze([1, 5, 10, 30, 60]),
  });

  const els = {
    master: document.getElementById('masterControl'),
    masterText: document.getElementById('masterText'),
    enabledToggle: document.getElementById('enabledToggle'),
    configFieldset: document.getElementById('configFieldset'),
    unitSeconds: document.getElementById('unitSeconds'),
    unitFrames: document.getElementById('unitFrames'),
    stepHint: document.getElementById('stepHint'),
    decrement: document.getElementById('decrement'),
    increment: document.getElementById('increment'),
    stepValue: document.getElementById('stepValue'),
    stepValueLabel: document.getElementById('stepValueLabel'),
    stepUnit: document.getElementById('stepUnit'),
    presets: document.getElementById('presets'),
    frameOptions: document.getElementById('frameOptions'),
    frameRate: document.getElementById('frameRate'),
    dirForward: document.getElementById('dirForward'),
    dirBackward: document.getElementById('dirBackward'),
    modifier: document.getElementById('modifier'),
    pauseOption: document.getElementById('pauseOption'),
    pauseOnFrameStep: document.getElementById('pauseOnFrameStep'),
    pauseDesc: document.getElementById('pauseDesc'),
    showToast: document.getElementById('showToast'),
    languageSelect: document.getElementById('language'),
    saveState: document.getElementById('saveState'),
    saveText: document.getElementById('saveText'),
    resetButton: document.getElementById('resetButton'),
  };

  let state = Core.createDefaultSettings();
  let messages = Core.getMessages(Core.resolveLanguage(state.language, browserLanguage));
  let saveStateKind = 'idle';
  let saveMessageKey = 'saveIdle';
  let revision = 0;
  let saveQueue = Promise.resolve();
  let resetFeedbackTimer = null;

  function setSaveStatus(kind, messageKey) {
    saveStateKind = kind;
    saveMessageKey = messageKey;
    els.saveState.dataset.state = kind;
    els.saveText.textContent = messages[messageKey];
  }

  function refreshSaveStatus() {
    els.saveState.dataset.state = saveStateKind;
    els.saveText.textContent = messages[saveMessageKey];
  }

  function applyTranslations() {
    document.documentElement.lang = messages.htmlLang;
    document.title = messages.documentTitle;
    for (const element of document.querySelectorAll('[data-i18n]')) {
      const value = messages[element.getAttribute('data-i18n')];
      if (typeof value === 'string') element.textContent = value;
    }
    for (const element of document.querySelectorAll('[data-i18n-aria-label]')) {
      const value = messages[element.getAttribute('data-i18n-aria-label')];
      if (typeof value === 'string') element.setAttribute('aria-label', value);
    }
    for (const element of document.querySelectorAll('[data-i18n-title]')) {
      const value = messages[element.getAttribute('data-i18n-title')];
      if (typeof value === 'string') element.title = value;
    }
  }

  function queueSave() {
    const snapshot = Core.normalizeSettings(state);
    const revisionAtRequest = revision;
    setSaveStatus('saving', 'saveSaving');

    saveQueue = saveQueue
      .then(async () => {
        await chrome.storage.sync.set({ settings: snapshot });
        if (revisionAtRequest === revision) setSaveStatus('saved', 'saveSaved');
      })
      .catch((error) => {
        console.error('WheelSeek: failed to save settings', error);
        if (revisionAtRequest === revision) setSaveStatus('error', 'saveFailed');
      });
  }

  function applyChange(patch, options = {}) {
    state = Core.normalizeSettings({ ...state, ...patch });
    revision += 1;
    render({ skipStepValue: Boolean(options.skipStepValue) });
    queueSave();
  }

  function isFrames() {
    return state.unit === Core.UNITS.FRAMES;
  }

  function setPressed(button, pressed) {
    button.classList.toggle('is-active', pressed);
    button.setAttribute('aria-pressed', String(pressed));
  }

  function updateFrameRateSelect() {
    const wanted = String(state.frameRate);
    const hasOption = Array.from(els.frameRate.options).some((option) => option.value === wanted);
    if (!hasOption) {
      const option = document.createElement('option');
      option.value = wanted;
      option.textContent = `${Core.formatNumber(state.frameRate)} fps`;
      els.frameRate.appendChild(option);
    }
    els.frameRate.value = wanted;
  }

  function updatePresets() {
    const unit = state.unit;
    const currentValue = Core.getStepValue(state);
    const fragment = document.createDocumentFragment();

    for (const value of PRESETS[unit]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'preset-button';
      button.dataset.value = String(value);
      button.textContent = messages.amount(value, unit);
      button.setAttribute('aria-label', messages.presetAria(value, unit));
      setPressed(button, value === currentValue);
      fragment.appendChild(button);
    }
    els.presets.replaceChildren(fragment);
  }

  function render(options = {}) {
    messages = Core.getMessages(Core.resolveLanguage(state.language, browserLanguage));
    applyTranslations();
    const frames = isFrames();
    const valueKey = frames ? 'frames' : 'seconds';
    const currentValue = state[valueKey];
    const limit = Core.getStepLimit(state.unit);
    const enabled = state.enabled;

    els.enabledToggle.checked = enabled;
    els.master.classList.toggle('is-on', enabled);
    els.masterText.textContent = enabled ? messages.enabled : messages.paused;
    els.configFieldset.disabled = !enabled;

    setPressed(els.unitSeconds, !frames);
    setPressed(els.unitFrames, frames);

    els.stepValueLabel.textContent = frames ? messages.stepValueLabelFrames : messages.stepValueLabelSeconds;
    els.stepValue.min = String(limit.min);
    els.stepValue.max = String(limit.max);
    els.stepValue.step = frames ? '1' : '0.1';
    els.stepValue.inputMode = frames ? 'numeric' : 'decimal';
    els.stepValue.removeAttribute('aria-invalid');
    if (!options.skipStepValue) els.stepValue.value = Core.formatNumber(currentValue);
    els.stepUnit.textContent = frames ? messages.unitFramesShort : messages.unitSecondsShort;
    els.stepHint.textContent = messages.stepHint(currentValue, state.unit, state.frameRate);

    els.frameOptions.hidden = !frames;
    updateFrameRateSelect();

    setPressed(els.dirForward, !state.invertDirection);
    setPressed(els.dirBackward, state.invertDirection);
    els.modifier.value = state.modifier;

    els.pauseOnFrameStep.checked = state.pauseOnFrameStep;
    els.pauseOnFrameStep.disabled = !frames;
    els.pauseOption.classList.toggle('is-unavailable', !frames);
    els.pauseDesc.textContent = frames ? messages.pauseDescriptionOn : messages.pauseDescriptionOff;
    els.showToast.checked = state.showToast;

    els.languageSelect.value = state.language;
    els.resetButton.textContent = resetFeedbackTimer ? messages.resetDone : messages.reset;
    refreshSaveStatus();
    updatePresets();
  }

  function stepInputValue() {
    const key = isFrames() ? 'frames' : 'seconds';
    return Number(state[key]);
  }

  function changeStepBy(delta) {
    const frames = isFrames();
    const key = frames ? 'frames' : 'seconds';
    let size = delta;
    if (!frames && size === 1 && state.seconds < 1) size = 0.1;
    if (!frames && size === -1 && state.seconds <= 1) size = -0.1;
    const precision = frames ? 0 : 2;
    const next = Number((state[key] + size).toFixed(precision));
    applyChange({ [key]: next });
  }

  function validateStepInput(raw) {
    const trimmed = String(raw).trim();
    if (trimmed === '') return { valid: false };
    const value = Number(trimmed);
    if (!Number.isFinite(value)) return { valid: false };
    const limit = Core.getStepLimit(state.unit);
    if (value < limit.min || value > limit.max) return { valid: false };
    if (isFrames() && !Number.isInteger(value)) return { valid: false };
    return { valid: true, value: isFrames() ? value : Math.round(value * 100) / 100 };
  }

  function resetFeedback() {
    clearTimeout(resetFeedbackTimer);
    resetFeedbackTimer = null;
    els.resetButton.textContent = messages.reset;
  }

  function bindEvents() {
    els.enabledToggle.addEventListener('change', () => {
      applyChange({ enabled: els.enabledToggle.checked });
    });

    els.unitSeconds.addEventListener('click', () => {
      if (state.unit !== Core.UNITS.SECONDS) applyChange({ unit: Core.UNITS.SECONDS });
    });
    els.unitFrames.addEventListener('click', () => {
      if (state.unit !== Core.UNITS.FRAMES) applyChange({ unit: Core.UNITS.FRAMES });
    });

    els.decrement.addEventListener('click', () => changeStepBy(-1));
    els.increment.addEventListener('click', () => changeStepBy(1));

    els.stepValue.addEventListener('input', () => {
      const result = validateStepInput(els.stepValue.value);
      if (!result.valid) {
        els.stepValue.setAttribute('aria-invalid', 'true');
        return;
      }
      els.stepValue.removeAttribute('aria-invalid');
      if (result.value === stepInputValue()) return;
      const key = isFrames() ? 'frames' : 'seconds';
      applyChange({ [key]: result.value }, { skipStepValue: true });
    });

    els.stepValue.addEventListener('blur', () => {
      const raw = els.stepValue.value.trim();
      if (raw !== '' && Number.isFinite(Number(raw))) {
        const key = isFrames() ? 'frames' : 'seconds';
        applyChange({ [key]: Number(raw) });
      } else {
        render();
      }
    });

    els.stepValue.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') els.stepValue.blur();
    });

    els.presets.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-value]');
      if (!button || !els.presets.contains(button)) return;
      const key = isFrames() ? 'frames' : 'seconds';
      applyChange({ [key]: Number(button.dataset.value) });
    });

    els.frameRate.addEventListener('change', () => {
      const value = els.frameRate.value === 'auto' ? 'auto' : Number(els.frameRate.value);
      applyChange({ frameRate: value });
    });

    els.dirForward.addEventListener('click', () => {
      if (state.invertDirection) applyChange({ invertDirection: false });
    });
    els.dirBackward.addEventListener('click', () => {
      if (!state.invertDirection) applyChange({ invertDirection: true });
    });

    els.modifier.addEventListener('change', () => {
      applyChange({ modifier: els.modifier.value });
    });
    els.pauseOnFrameStep.addEventListener('change', () => {
      applyChange({ pauseOnFrameStep: els.pauseOnFrameStep.checked });
    });
    els.showToast.addEventListener('change', () => {
      applyChange({ showToast: els.showToast.checked });
    });
    els.languageSelect.addEventListener('change', () => {
      if (state.language === els.languageSelect.value) return;
      applyChange({ language: els.languageSelect.value });
    });

    els.resetButton.addEventListener('click', () => {
      state = Core.createDefaultSettings();
      revision += 1;
      render();
      queueSave();
      clearTimeout(resetFeedbackTimer);
      els.resetButton.textContent = messages.resetDone;
      resetFeedbackTimer = window.setTimeout(resetFeedback, 1600);
    });
  }

  async function loadSettings() {
    try {
      const stored = await chrome.storage.sync.get({ settings: Core.createDefaultSettings() });
      state = Core.normalizeSettings(stored && stored.settings);
      revision += 1;
      render();
      setSaveStatus('saved', 'saveAutoSaved');
    } catch (error) {
      console.error('WheelSeek: failed to read settings', error);
      render();
      setSaveStatus('error', 'loadFailed');
    }
  }

  render();
  bindEvents();
  loadSettings();
})();
