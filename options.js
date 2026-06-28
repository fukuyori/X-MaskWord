const MASK_STORAGE_KEY = "maskWords";
const HIGHLIGHT_STORAGE_KEY = "highlightWords";
const ENABLED_STORAGE_KEY = "featureEnabled";
const RETWEET_THRESHOLD_STORAGE_KEY = "retweetThreshold";
const LIKE_THRESHOLD_STORAGE_KEY = "likeThreshold";

const maskWordsInput = document.getElementById("mask-words");
const highlightWordsInput = document.getElementById("highlight-words");
const retweetThresholdInput = document.getElementById("retweet-threshold");
const likeThresholdInput = document.getElementById("like-threshold");
const featureOnButton = document.getElementById("feature-on");
const featureOffButton = document.getElementById("feature-off");
const saveButton = document.getElementById("save");
const clearButton = document.getElementById("clear");
const status = document.getElementById("status");
const extensionApi = globalThis.browser || globalThis.chrome;
let featureEnabled = true;

function message(name) {
  return extensionApi.i18n.getMessage(name) || name;
}

function localizePage() {
  document.documentElement.lang = extensionApi.i18n.getUILanguage().startsWith("ja") ? "ja" : "en";

  document.querySelectorAll("[data-i18n]").forEach((element) => {
    element.textContent = message(element.dataset.i18n);
  });

  document.querySelectorAll("[data-i18n-placeholder]").forEach((element) => {
    element.placeholder = message(element.dataset.i18nPlaceholder);
  });
}

function parseWords(value) {
  return value
    .split(/\r?\n/)
    .map((word) => word.trim())
    .filter(Boolean);
}

function parseThreshold(value) {
  const number = Number.parseInt(value, 10);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function storageGet(defaults) {
  const result = extensionApi.storage.local.get(defaults);

  if (result && typeof result.then === "function") {
    return result;
  }

  return new Promise((resolve) => {
    extensionApi.storage.local.get(defaults, resolve);
  });
}

function storageSet(values) {
  const result = extensionApi.storage.local.set(values);

  if (result && typeof result.then === "function") {
    return result;
  }

  return new Promise((resolve) => {
    extensionApi.storage.local.set(values, resolve);
  });
}

function showStatus(message) {
  status.textContent = message;
  window.setTimeout(() => {
    if (status.textContent === message) {
      status.textContent = "";
    }
  }, 1800);
}

function renderFeatureToggle() {
  featureOnButton.setAttribute("aria-pressed", String(featureEnabled));
  featureOffButton.setAttribute("aria-pressed", String(!featureEnabled));
}

async function restore() {
  const result = await storageGet({
    [MASK_STORAGE_KEY]: [],
    [HIGHLIGHT_STORAGE_KEY]: [],
    [ENABLED_STORAGE_KEY]: true,
    [RETWEET_THRESHOLD_STORAGE_KEY]: 0,
    [LIKE_THRESHOLD_STORAGE_KEY]: 0
  });

  featureEnabled = Boolean(result[ENABLED_STORAGE_KEY]);
  maskWordsInput.value = result[MASK_STORAGE_KEY].join("\n");
  highlightWordsInput.value = result[HIGHLIGHT_STORAGE_KEY].join("\n");
  retweetThresholdInput.value = result[RETWEET_THRESHOLD_STORAGE_KEY] || "";
  likeThresholdInput.value = result[LIKE_THRESHOLD_STORAGE_KEY] || "";
  renderFeatureToggle();
}

async function save() {
  await storageSet({
    [ENABLED_STORAGE_KEY]: featureEnabled,
    [MASK_STORAGE_KEY]: parseWords(maskWordsInput.value),
    [HIGHLIGHT_STORAGE_KEY]: parseWords(highlightWordsInput.value),
    [RETWEET_THRESHOLD_STORAGE_KEY]: parseThreshold(retweetThresholdInput.value),
    [LIKE_THRESHOLD_STORAGE_KEY]: parseThreshold(likeThresholdInput.value)
  });
  showStatus(message("savedStatus"));
}

async function clear() {
  maskWordsInput.value = "";
  highlightWordsInput.value = "";
  retweetThresholdInput.value = "";
  likeThresholdInput.value = "";
  await storageSet({
    [ENABLED_STORAGE_KEY]: featureEnabled,
    [MASK_STORAGE_KEY]: [],
    [HIGHLIGHT_STORAGE_KEY]: [],
    [RETWEET_THRESHOLD_STORAGE_KEY]: 0,
    [LIKE_THRESHOLD_STORAGE_KEY]: 0
  });
  showStatus(message("clearedStatus"));
}

async function setFeatureEnabled(value) {
  featureEnabled = value;
  renderFeatureToggle();
  await storageSet({ [ENABLED_STORAGE_KEY]: featureEnabled });
  showStatus(featureEnabled ? message("enabledStatus") : message("disabledStatus"));
}

featureOnButton.addEventListener("click", () => setFeatureEnabled(true));
featureOffButton.addEventListener("click", () => setFeatureEnabled(false));
saveButton.addEventListener("click", save);
clearButton.addEventListener("click", clear);
document.querySelectorAll("textarea").forEach((textarea) => {
  textarea.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      save();
    }
  });
});

document.querySelectorAll("input").forEach((input) => {
  input.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      save();
    }
  });
});

localizePage();
restore();
