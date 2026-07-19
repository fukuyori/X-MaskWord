(function () {
  const MASK_STORAGE_KEY = "maskWords";
  const HIGHLIGHT_STORAGE_KEY = "highlightWords";
  const ENABLED_STORAGE_KEY = "featureEnabled";
  const RETWEET_THRESHOLD_STORAGE_KEY = "retweetThreshold";
  const LIKE_THRESHOLD_STORAGE_KEY = "likeThreshold";
  const HIDDEN_CLASS = "maskword-hidden";
  const HIGHLIGHT_CLASS = "maskword-highlight";
  const MARK_ATTR = "data-maskword-checked";
  const MESSAGE_SELECTORS = [
    'article[data-testid="tweet"]',
    'article[role="article"]',
    'div[data-testid="cellInnerDiv"]',
    'div[data-testid="messageEntry"]',
    'div[data-testid="DmScrollerContainer"] div[role="group"]'
  ];
  const extensionApi = globalThis.browser || globalThis.chrome;

  const style = document.createElement("style");
  style.textContent = `
    .${HIDDEN_CLASS} {
      display: none !important;
    }

    .${HIGHLIGHT_CLASS} {
      background: #fff176 !important;
      color: #111 !important;
      border-radius: 3px;
      padding: 0 2px;
    }
  `;
  document.documentElement.appendChild(style);

  let maskWords = [];
  let normalizedMaskWords = [];
  let highlightWords = [];
  let normalizedHighlightWords = [];
  let featureEnabled = true;
  let retweetThreshold = 0;
  let likeThreshold = 0;
  let scanTimer = null;

  function normalize(value) {
    return value.toLocaleLowerCase();
  }

  function parseWords(value) {
    if (!Array.isArray(value)) {
      return [];
    }

    return value
      .map((word) => String(word).trim())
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

  async function loadWords() {
    const result = await storageGet({
      [MASK_STORAGE_KEY]: [],
      [HIGHLIGHT_STORAGE_KEY]: [],
      [ENABLED_STORAGE_KEY]: true,
      [RETWEET_THRESHOLD_STORAGE_KEY]: 0,
      [LIKE_THRESHOLD_STORAGE_KEY]: 0
    });

    featureEnabled = Boolean(result[ENABLED_STORAGE_KEY]);
    maskWords = parseWords(result[MASK_STORAGE_KEY]);
    normalizedMaskWords = maskWords.map(normalize);
    highlightWords = parseWords(result[HIGHLIGHT_STORAGE_KEY]);
    normalizedHighlightWords = highlightWords.map(normalize);
    retweetThreshold = parseThreshold(result[RETWEET_THRESHOLD_STORAGE_KEY]);
    likeThreshold = parseThreshold(result[LIKE_THRESHOLD_STORAGE_KEY]);
    resetMarks();
    scheduleScan();
  }

  function resetMarks() {
    document.querySelectorAll(`.${HIGHLIGHT_CLASS}`).forEach((element) => {
      const parent = element.parentNode;
      element.replaceWith(document.createTextNode(element.textContent));

      if (parent) {
        parent.normalize();
      }
    });

    document.querySelectorAll(`[${MARK_ATTR}]`).forEach((element) => {
      element.removeAttribute(MARK_ATTR);
    });

    document.querySelectorAll(`.${HIDDEN_CLASS}`).forEach((element) => {
      element.classList.remove(HIDDEN_CLASS);
    });
  }

  function containsMaskedWord(text) {
    if (!text || normalizedMaskWords.length === 0) {
      return false;
    }

    const normalizedText = normalize(text);
    return normalizedMaskWords.some((word) => normalizedText.includes(word));
  }

  function parseMetricNumber(value) {
    if (!value) {
      return null;
    }

    const normalizedValue = value
      .replace(/[０-９]/g, (character) => String.fromCharCode(character.charCodeAt(0) - 0xfee0))
      .replace(/\u00a0/g, " ");
    const match = normalizedValue.match(/(\d[\d,.]*)(?:\s*([KkMmBb]|万|億|千))?/);

    if (!match) {
      return null;
    }

    const numericText = match[1];
    const usesDecimalComma = /^\d+,\d{1,2}$/.test(numericText);
    let number = Number.parseFloat(
      usesDecimalComma ? numericText.replace(",", ".") : numericText.replace(/,/g, "")
    );

    if (!Number.isFinite(number)) {
      return null;
    }

    const suffix = match[2];
    const multipliers = {
      K: 1000,
      k: 1000,
      M: 1000000,
      m: 1000000,
      B: 1000000000,
      b: 1000000000,
      千: 1000,
      万: 10000,
      億: 100000000
    };

    if (suffix && multipliers[suffix]) {
      number *= multipliers[suffix];
    }

    return Math.floor(number);
  }

  function parseMetricNumberNearLabel(value, labelPattern) {
    if (!value) {
      return null;
    }

    const normalizedValue = value
      .replace(/[０-９]/g, (character) => String.fromCharCode(character.charCodeAt(0) - 0xfee0))
      .replace(/\u00a0/g, " ");
    const parts = normalizedValue.split(/(?:,\s+(?=\d)|[·•、。])/);
    const labelledPart = parts.find((part) => labelPattern.test(part));

    return parseMetricNumber(labelledPart || "");
  }

  function textFromMetricButton(element) {
    if (!element) {
      return "";
    }

    return [
      element.getAttribute("aria-label"),
      element.getAttribute("title"),
      element.textContent
    ]
      .filter(Boolean)
      .join(" ");
  }

  function metricTextsNearButton(button, articleElement) {
    if (!button) {
      return [];
    }

    const texts = [textFromMetricButton(button)];
    let current = button.parentElement;

    while (current && current !== articleElement) {
      const text = current.textContent.trim();
      const metricButtons = current.querySelectorAll(
        '[data-testid="reply"], [data-testid="retweet"], [data-testid="unretweet"], [data-testid="like"], [data-testid="unlike"]'
      );

      if (text && metricButtons.length <= 1) {
        texts.push(text);
      }

      if (current.getAttribute("role") === "group" || metricButtons.length > 1) {
        break;
      }

      current = current.parentElement;
    }

    return texts;
  }

  function metricValuesFromLabelledText(elements, labelPattern) {
    return elements
      .map((candidate) => parseMetricNumberNearLabel(textFromMetricButton(candidate), labelPattern))
      .filter((value) => value !== null);
  }

  function highestMetricValue(values) {
    return values.length === 0 ? null : Math.max(...values);
  }

  function findMetricValue(element, testIds, labelPattern) {
    const values = [];
    const labelledGroups = Array.from(element.querySelectorAll('[role="group"][aria-label]')).filter(
      (candidate) => labelPattern.test(candidate.getAttribute("aria-label") || "")
    );
    values.push(...metricValuesFromLabelledText(labelledGroups, labelPattern));

    const selector = testIds.map((testId) => `[data-testid="${testId}"]`).join(",");
    const buttons = selector ? Array.from(element.querySelectorAll(selector)) : [];

    buttons.forEach((button) => {
      values.push(
        ...metricTextsNearButton(button, element)
          .map((text) => parseMetricNumberNearLabel(text, labelPattern) ?? parseMetricNumber(text))
          .filter((value) => value !== null)
      );
    });

    const labelledElements = Array.from(element.querySelectorAll("[aria-label], [title]")).filter(
      (candidate) =>
        labelPattern.test(candidate.getAttribute("aria-label") || "") ||
        labelPattern.test(candidate.getAttribute("title") || "")
    );
    values.push(...metricValuesFromLabelledText(labelledElements, labelPattern));

    return highestMetricValue(values);
  }

  function engagementLabelPattern(labels) {
    return new RegExp(labels.join("|"), "i");
  }

  function isRetweetCountOverThreshold(element) {
    if (retweetThreshold === 0) {
      return false;
    }

    // Keep posts the current user has reposted visible. Otherwise X changes
    // `retweet` to `unretweet` after the click and the observer can hide the
    // post while the user is interacting with it.
    if (element.querySelector('[data-testid="unretweet"]')) {
      return false;
    }

    const retweetCount = findMetricValue(
      element,
      ["retweet", "unretweet"],
      engagementLabelPattern(["repost", "retweet", "リポスト", "リツイート"])
    );

    return retweetCount !== null && retweetCount >= retweetThreshold;
  }

  function isLikeCountOverThreshold(element) {
    if (likeThreshold === 0) {
      return false;
    }

    // Keep posts the current user has liked visible. Otherwise X changes
    // `like` to `unlike` after the click and the observer can hide the post
    // while the user is interacting with it.
    if (element.querySelector('[data-testid="unlike"]')) {
      return false;
    }

    const likeCount = findMetricValue(
      element,
      ["like", "unlike"],
      engagementLabelPattern(["like", "いいね"])
    );

    return likeCount !== null && likeCount >= likeThreshold;
  }

  function visibleMessageContainers(element) {
    const containers = [element];
    const cell = element.closest('div[data-testid="cellInnerDiv"]');
    const article = element.closest('article[data-testid="tweet"], article[role="article"]');

    [cell, article].forEach((container) => {
      if (container && !containers.includes(container)) {
        containers.push(container);
      }
    });

    return containers;
  }

  function isMessageElementHidden(element) {
    return visibleMessageContainers(element).some((container) =>
      container.classList.contains(HIDDEN_CLASS)
    );
  }

  function hasEngagementMetricSignal(element) {
    return Boolean(
      element.querySelector(
        '[role="group"][aria-label*="リポスト"], [role="group"][aria-label*="いいね"], [role="group"][aria-label*="retweet" i], [role="group"][aria-label*="repost" i], [role="group"][aria-label*="like" i], [data-testid="retweet"], [data-testid="unretweet"], [data-testid="like"], [data-testid="unlike"]'
      )
    );
  }

  function hideMessageElement(element) {
    visibleMessageContainers(element).forEach((container) => {
      container.classList.add(HIDDEN_CLASS);
    });
  }

  function unhideMessageElement(element) {
    visibleMessageContainers(element).forEach((container) => {
      container.classList.remove(HIDDEN_CLASS);
    });
  }

  function exceedsEngagementThreshold(element) {
    return isRetweetCountOverThreshold(element) || isLikeCountOverThreshold(element);
  }

  function nextHighlightMatch(text, startIndex) {
    const normalizedText = normalize(text);
    let nextMatch = null;

    normalizedHighlightWords.forEach((word, index) => {
      const matchIndex = normalizedText.indexOf(word, startIndex);

      if (matchIndex === -1) {
        return;
      }

      if (
        !nextMatch ||
        matchIndex < nextMatch.index ||
        (matchIndex === nextMatch.index && word.length > nextMatch.length)
      ) {
        nextMatch = {
          index: matchIndex,
          length: highlightWords[index].length
        };
      }
    });

    return nextMatch;
  }

  function highlightTextNode(textNode) {
    const text = textNode.nodeValue;

    if (!text || !normalizedHighlightWords.some((word) => normalize(text).includes(word))) {
      return;
    }

    const fragment = document.createDocumentFragment();
    let cursor = 0;
    let match = nextHighlightMatch(text, cursor);

    while (match) {
      if (match.index > cursor) {
        fragment.appendChild(document.createTextNode(text.slice(cursor, match.index)));
      }

      const highlight = document.createElement("mark");
      highlight.className = HIGHLIGHT_CLASS;
      highlight.textContent = text.slice(match.index, match.index + match.length);
      fragment.appendChild(highlight);

      cursor = match.index + match.length;
      match = nextHighlightMatch(text, cursor);
    }

    if (cursor < text.length) {
      fragment.appendChild(document.createTextNode(text.slice(cursor)));
    }

    textNode.replaceWith(fragment);
  }

  function shouldSkipTextNode(textNode) {
    const parent = textNode.parentElement;

    if (!parent) {
      return true;
    }

    return Boolean(
      parent.closest(
        `.${HIGHLIGHT_CLASS}, script, style, textarea, input, button, svg, [contenteditable="true"]`
      )
    );
  }

  function highlightElement(element) {
    if (normalizedHighlightWords.length === 0) {
      return;
    }

    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
      acceptNode(textNode) {
        return shouldSkipTextNode(textNode)
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT;
      }
    });
    const textNodes = [];

    while (walker.nextNode()) {
      textNodes.push(walker.currentNode);
    }

    textNodes.forEach(highlightTextNode);
  }

  function messageCandidates(root = document) {
    const selector = MESSAGE_SELECTORS.join(",");
    const candidates = Array.from(root.querySelectorAll(selector));

    if (root instanceof Element && root.matches(selector)) {
      candidates.unshift(root);
    }

    if (root instanceof Element) {
      const closestCandidate = root.closest(selector);

      if (closestCandidate && !candidates.includes(closestCandidate)) {
        candidates.unshift(closestCandidate);
      }
    }

    return candidates;
  }

  function scan(root = document) {
    if (!featureEnabled) {
      resetMarks();
      return;
    }

    if (
      normalizedMaskWords.length === 0 &&
      normalizedHighlightWords.length === 0 &&
      retweetThreshold === 0 &&
      likeThreshold === 0
    ) {
      resetMarks();
      return;
    }

    messageCandidates(root).forEach((element) => {
      if (element.hasAttribute(MARK_ATTR)) {
        return;
      }

      element.setAttribute(MARK_ATTR, "true");

      const hasMaskedWord = containsMaskedWord(element.textContent);
      const exceedsThreshold = exceedsEngagementThreshold(element);
      const shouldHide = hasMaskedWord || exceedsThreshold;

      if (shouldHide) {
        hideMessageElement(element);
        return;
      }

      if (
        isMessageElementHidden(element) &&
        !hasMaskedWord &&
        (retweetThreshold > 0 || likeThreshold > 0) &&
        !hasEngagementMetricSignal(element)
      ) {
        return;
      }

      unhideMessageElement(element);
      highlightElement(element);
    });
  }

  function scheduleScan(root = document) {
    if (scanTimer !== null) {
      window.clearTimeout(scanTimer);
    }

    scanTimer = window.setTimeout(() => {
      scanTimer = null;
      scan(root);
    }, 100);
  }

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      const changedNodes =
        mutation.type === "characterData" ? [mutation.target] : Array.from(mutation.addedNodes);

      for (const changedNode of changedNodes) {
        const changedElement =
          changedNode.nodeType === Node.ELEMENT_NODE ? changedNode : changedNode.parentElement;

        if (!changedElement) {
          continue;
        }

        const selector = MESSAGE_SELECTORS.join(",");
        const changedCandidate = changedElement.closest(selector);

        if (changedCandidate) {
          changedCandidate.removeAttribute(MARK_ATTR);
          scheduleScan(changedCandidate);
          return;
        }

        scheduleScan(changedElement);
        return;
      }
    }
  });

  extensionApi.storage.onChanged.addListener((changes, areaName) => {
    if (
      areaName === "local" &&
      (changes[MASK_STORAGE_KEY] ||
        changes[HIGHLIGHT_STORAGE_KEY] ||
        changes[ENABLED_STORAGE_KEY] ||
        changes[RETWEET_THRESHOLD_STORAGE_KEY] ||
        changes[LIKE_THRESHOLD_STORAGE_KEY])
    ) {
      if (changes[ENABLED_STORAGE_KEY]) {
        featureEnabled = Boolean(changes[ENABLED_STORAGE_KEY].newValue);
      }

      if (changes[MASK_STORAGE_KEY]) {
        maskWords = parseWords(changes[MASK_STORAGE_KEY].newValue);
        normalizedMaskWords = maskWords.map(normalize);
      }

      if (changes[HIGHLIGHT_STORAGE_KEY]) {
        highlightWords = parseWords(changes[HIGHLIGHT_STORAGE_KEY].newValue);
        normalizedHighlightWords = highlightWords.map(normalize);
      }

      if (changes[RETWEET_THRESHOLD_STORAGE_KEY]) {
        retweetThreshold = parseThreshold(changes[RETWEET_THRESHOLD_STORAGE_KEY].newValue);
      }

      if (changes[LIKE_THRESHOLD_STORAGE_KEY]) {
        likeThreshold = parseThreshold(changes[LIKE_THRESHOLD_STORAGE_KEY].newValue);
      }

      resetMarks();
      scheduleScan();
    }
  });

  loadWords();

  if (document.body) {
    observer.observe(document.body, { childList: true, characterData: true, subtree: true });
  }
})();
