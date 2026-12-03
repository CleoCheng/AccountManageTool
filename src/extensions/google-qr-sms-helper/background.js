const ACCOUNTS_ORIGIN = "https://accounts.google.com";
const IPAD_MINI_UA = "Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1";
const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const ARMED_TTL_MS = 8 * 60 * 1000;
const FETCH_TIMEOUT_MS = 15000;
const CLEANUP_ALARM_NAME = "qr_sms_helper_cleanup";
const ARMED_TABS_KEY = "armedTabs";
const SESSION_KEY = "qrDowngradeSession";
const TRACE_KEY = "qrDowngradeTrace";
const BASE_RULE_IDS = [1, 2, 3, 4, 5, 6, 7, 8];

// MV3 declarativeNetRequest omits main_frame if resourceTypes is left undefined,
// and partial lists leak script/stylesheet/image/ping requests with Windows Chrome UA.
const ALL_RESOURCE_TYPES = [
  "main_frame",
  "sub_frame",
  "stylesheet",
  "script",
  "image",
  "font",
  "object",
  "xmlhttprequest",
  "ping",
  "csp_report",
  "media",
  "websocket",
  "webtransport",
  "webbundle",
  "other"
];

const CLIENT_HINT_HEADERS = [
  "Sec-CH-UA",
  "Sec-CH-UA-Mobile",
  "Sec-CH-UA-Platform",
  "Sec-CH-UA-Platform-Version",
  "Sec-CH-UA-Model",
  "Sec-CH-UA-Full-Version",
  "Sec-CH-UA-Full-Version-List",
  "Sec-CH-UA-Arch",
  "Sec-CH-UA-Bitness",
  "Sec-CH-UA-WoW64",
  "Sec-CH-UA-Form-Factors"
];

// Desktop Chrome/FP-Chromium headers that expose Chromium when spoofing Safari.
// Keep X-Same-Domain intact because Google batchexecute uses it as CSRF token.
const CHROME_ONLY_HEADERS = [
  "X-Client-Data",
  "X-Browser-Validation",
  "X-Browser-Year",
  "X-Browser-Channel",
  "X-Browser-Copyright",
  "X-Chrome-Id-Consistency-Request",
  "X-Sec-CH-UA-Not-A-Border"
];

const UUID_REGEX = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const NON_QRCODE_IAP_REGEX = "^https://accounts\\.google\\.com/(v3/signin/|signin/v2/|signin/)?challenge/iap(\\?|/([^q]|q[^r]|qr[^c])|$)";
const NON_QRCODE_IPP_REGEX = "^https://accounts\\.google\\.com/(v3/signin/|signin/v2/|signin/)?challenge/ipp(\\?|/|$)";
const SUB_RPC_REGEX = "^https://accounts\\.google\\.com/(v3/signin|uplevelingstep|signin/v2)/_/";
const EXTRA_CHALLENGE_REGEX = "^https://accounts\\.google\\.com/(v3/signin/|signin/v2/|signin/)?challenge/(idv|selection|az|sq|kpe)(\\?|/|$)";
const BG_AUX_REGEX = "^https://accounts\\.google\\.com/(bg|CheckCookie|RotateCookies|ListAccounts|PassiveLoginProber)(/|\\?|$)";
const memoryArmedTabs = new Map();
const memoryTrace = [];
let memorySession = null;

function buildSpoofHeaders(uaValue) {
  return [
    { header: "User-Agent", operation: "set", value: uaValue },
    ...CLIENT_HINT_HEADERS.map((header) => ({ header, operation: "remove" })),
    ...CHROME_ONLY_HEADERS.map((header) => ({ header, operation: "remove" }))
  ];
}

function sessionRuleIdForTab(tabId) {
  return 1000 + (Math.abs(Number(tabId) || 0) % 8000);
}

function sessionApiRuleIdForTab(tabId) {
  return 10000 + (Math.abs(Number(tabId) || 0) % 8000);
}

function sessionContinueRuleIdForTab(tabId) {
  return 20000 + (Math.abs(Number(tabId) || 0) % 8000);
}

function sessionLegacyContinueRuleIdForTab(tabId) {
  return 30000 + (Math.abs(Number(tabId) || 0) % 8000);
}

function sessionIapRuleIdForTab(tabId) {
  return 40000 + (Math.abs(Number(tabId) || 0) % 8000);
}

function sessionSubRpcRuleIdForTab(tabId) {
  return 50000 + (Math.abs(Number(tabId) || 0) % 8000);
}

function sessionIppRuleIdForTab(tabId) {
  return 60000 + (Math.abs(Number(tabId) || 0) % 8000);
}

function sessionExtraChallengeRuleIdForTab(tabId) {
  return 70000 + (Math.abs(Number(tabId) || 0) % 8000);
}

function sessionBgAuxRuleIdForTab(tabId) {
  return 80000 + (Math.abs(Number(tabId) || 0) % 8000);
}

function setupBaseRules() {
  // Explicitly remove legacy global Rule 1 as well as Rules 2..7 so regular sign-in & QR views stay native desktop.
  return chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: BASE_RULE_IDS,
    addRules: [
      {
        id: 2,
        priority: 20,
        action: {
          type: "modifyHeaders",
          requestHeaders: buildSpoofHeaders(IPHONE_UA)
        },
        condition: {
          urlFilter: "||accounts.google.com/devicephoneverification/*",
          resourceTypes: ALL_RESOURCE_TYPES
        }
      },
      {
        id: 3,
        priority: 20,
        action: {
          type: "modifyHeaders",
          requestHeaders: buildSpoofHeaders(IPHONE_UA)
        },
        condition: {
          urlFilter: "||g.co/verify/*",
          resourceTypes: ALL_RESOURCE_TYPES
        }
      },
      {
        id: 8,
        priority: 20,
        action: {
          type: "modifyHeaders",
          requestHeaders: buildSpoofHeaders(IPHONE_UA)
        },
        condition: {
          urlFilter: "||accounts.google.com/shorturl*",
          resourceTypes: ALL_RESOURCE_TYPES
        }
      },
      {
        id: 4,
        priority: 15,
        action: {
          type: "modifyHeaders",
          requestHeaders: buildSpoofHeaders(IPAD_MINI_UA)
        },
        condition: {
          urlFilter: "||accounts.google.com/uplevelingstep*",
          resourceTypes: ALL_RESOURCE_TYPES
        }
      },
      {
        id: 5,
        priority: 15,
        action: {
          type: "modifyHeaders",
          requestHeaders: buildSpoofHeaders(IPAD_MINI_UA)
        },
        condition: {
          urlFilter: "||accounts.google.com/_/IdvUplevelingUi/*",
          resourceTypes: ALL_RESOURCE_TYPES
        }
      },
      {
        id: 6,
        priority: 15,
        action: {
          type: "modifyHeaders",
          requestHeaders: buildSpoofHeaders(IPAD_MINI_UA)
        },
        condition: {
          urlFilter: "||accounts.google.com/_/AalUplevelingUi/*",
          resourceTypes: ALL_RESOURCE_TYPES
        }
      },
      {
        id: 7,
        priority: 15,
        action: {
          type: "modifyHeaders",
          requestHeaders: buildSpoofHeaders(IPAD_MINI_UA)
        },
        condition: {
          regexFilter: NON_QRCODE_IAP_REGEX,
          resourceTypes: ALL_RESOURCE_TYPES
        }
      }
    ]
  }).catch((err) => {
    console.warn("[qr-sms-helper] setupBaseRules failed:", err);
  });
}

let rulesReadyPromise = setupBaseRules();

async function ensureRulesReady() {
  if (!rulesReadyPromise) {
    rulesReadyPromise = setupBaseRules();
  }
  await rulesReadyPromise;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new Error(`请求超时 (${Math.round(timeoutMs / 1000)}s): ${url}`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function appendTrace(entry) {
  const rec = { t: new Date().toISOString(), ...entry };
  memoryTrace.push(rec);
  while (memoryTrace.length > 50) memoryTrace.shift();
  let updatedArr = null;
  try {
    if (chrome.storage?.session) {
      const data = await chrome.storage.session.get(TRACE_KEY);
      const arr = Array.isArray(data?.[TRACE_KEY]) ? data[TRACE_KEY] : [];
      arr.push(rec);
      while (arr.length > 50) arr.shift();
      updatedArr = arr;
      await chrome.storage.session.set({ [TRACE_KEY]: arr });
    }
  } catch {
    // Ignore session storage errors
  }
  try {
    if (chrome.storage?.local) {
      if (!updatedArr) {
        const localData = await chrome.storage.local.get(TRACE_KEY);
        const arr = Array.isArray(localData?.[TRACE_KEY]) ? localData[TRACE_KEY] : [];
        arr.push(rec);
        while (arr.length > 50) arr.shift();
        updatedArr = arr;
      }
      await chrome.storage.local.set({ [TRACE_KEY]: updatedArr });
    }
  } catch {
    // Ignore local storage errors
  }
}

async function getTraceList() {
  try {
    if (chrome.storage?.session) {
      const data = await chrome.storage.session.get(TRACE_KEY);
      if (Array.isArray(data?.[TRACE_KEY]) && data[TRACE_KEY].length > 0) {
        return data[TRACE_KEY];
      }
    }
  } catch {
    // Fallback to local / memoryTrace
  }
  try {
    if (chrome.storage?.local) {
      const data = await chrome.storage.local.get(TRACE_KEY);
      if (Array.isArray(data?.[TRACE_KEY]) && data[TRACE_KEY].length > 0) {
        return data[TRACE_KEY];
      }
    }
  } catch {
    // Fallback to memoryTrace
  }
  return [...memoryTrace];
}

async function saveDowngradeSession(sessionObj) {
  memorySession = sessionObj;
  try {
    if (chrome.storage?.session) {
      await chrome.storage.session.set({ [SESSION_KEY]: sessionObj });
    }
  } catch {
    // Fallback stored in memorySession
  }
  try {
    if (chrome.storage?.local) {
      await chrome.storage.local.set({ [SESSION_KEY]: sessionObj });
    }
  } catch {
    // Ignore local storage errors
  }
}

async function loadDowngradeSession() {
  try {
    if (chrome.storage?.session) {
      const data = await chrome.storage.session.get(SESSION_KEY);
      if (data && data[SESSION_KEY]) {
        return data[SESSION_KEY];
      }
    }
  } catch {
    // Ignore session read error
  }
  try {
    if (chrome.storage?.local) {
      const data = await chrome.storage.local.get(SESSION_KEY);
      if (data && data[SESSION_KEY]) {
        return data[SESSION_KEY];
      }
    }
  } catch {
    // Ignore local read error
  }
  return memorySession;
}

async function clearDowngradeSession() {
  memorySession = null;
  memoryTrace.length = 0;
  try {
    if (chrome.storage?.session) {
      await chrome.storage.session.remove([SESSION_KEY, TRACE_KEY]);
    }
  } catch {
    // ignore
  }
  try {
    if (chrome.storage?.local) {
      await chrome.storage.local.remove([SESSION_KEY, TRACE_KEY]);
    }
  } catch {
    // ignore
  }
}

async function loadArmedTabsMap() {
  try {
    if (chrome.storage?.session) {
      const data = await chrome.storage.session.get(ARMED_TABS_KEY);
      if (data && typeof data[ARMED_TABS_KEY] === "object" && data[ARMED_TABS_KEY] !== null) {
        return { ...data[ARMED_TABS_KEY] };
      }
      return {};
    }
  } catch {
    // Fallback to in-memory map
  }
  const obj = {};
  for (const [k, v] of memoryArmedTabs.entries()) {
    obj[String(k)] = v;
  }
  return obj;
}

async function saveArmedTabsMap(mapObj) {
  memoryArmedTabs.clear();
  for (const [k, v] of Object.entries(mapObj)) {
    memoryArmedTabs.set(String(k), v);
  }
  try {
    if (chrome.storage?.session) {
      await chrome.storage.session.set({ [ARMED_TABS_KEY]: mapObj });
    }
  } catch {
    // Fallback already stored in memoryArmedTabs
  }
}

async function armTabIpadMode(tabId) {
  await ensureRulesReady();
  const numericTabId = typeof tabId === "number" && tabId >= 0 ? tabId : -1;
  const now = Date.now();
  const expiresAt = now + ARMED_TTL_MS;

  if (numericTabId >= 0) {
    const ruleId = sessionRuleIdForTab(numericTabId);
    const apiRuleId = sessionApiRuleIdForTab(numericTabId);
    const contRuleId = sessionContinueRuleIdForTab(numericTabId);
    const legacyContRuleId = sessionLegacyContinueRuleIdForTab(numericTabId);
    const iapRuleId = sessionIapRuleIdForTab(numericTabId);
    const subRpcRuleId = sessionSubRpcRuleIdForTab(numericTabId);
    const ippRuleId = sessionIppRuleIdForTab(numericTabId);
    const extraChallengeRuleId = sessionExtraChallengeRuleIdForTab(numericTabId);
    const bgAuxRuleId = sessionBgAuxRuleIdForTab(numericTabId);
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [
        ruleId,
        apiRuleId,
        contRuleId,
        legacyContRuleId,
        iapRuleId,
        subRpcRuleId,
        ippRuleId,
        extraChallengeRuleId,
        bgAuxRuleId,
        9991,
        9992,
        9993,
        9994,
        9995,
        9996,
        9997,
        9998,
        9999
      ],
      addRules: [
        {
          id: ruleId,
          priority: 18,
          action: {
            type: "modifyHeaders",
            requestHeaders: buildSpoofHeaders(IPAD_MINI_UA)
          },
          condition: {
            urlFilter: "||accounts.google.com/_/*",
            tabIds: [numericTabId],
            resourceTypes: ALL_RESOURCE_TYPES
          }
        },
        {
          id: apiRuleId,
          priority: 18,
          action: {
            type: "modifyHeaders",
            requestHeaders: buildSpoofHeaders(IPAD_MINI_UA)
          },
          condition: {
            urlFilter: "||accounts.link.google/*",
            tabIds: [numericTabId],
            resourceTypes: ALL_RESOURCE_TYPES
          }
        },
        {
          id: contRuleId,
          priority: 18,
          action: {
            type: "modifyHeaders",
            requestHeaders: buildSpoofHeaders(IPAD_MINI_UA)
          },
          condition: {
            urlFilter: "||accounts.google.com/v3/signin/continue*",
            tabIds: [numericTabId],
            resourceTypes: ALL_RESOURCE_TYPES
          }
        },
        {
          id: legacyContRuleId,
          priority: 18,
          action: {
            type: "modifyHeaders",
            requestHeaders: buildSpoofHeaders(IPAD_MINI_UA)
          },
          condition: {
            urlFilter: "||accounts.google.com/signin/continue*",
            tabIds: [numericTabId],
            resourceTypes: ALL_RESOURCE_TYPES
          }
        },
        {
          id: iapRuleId,
          priority: 18,
          action: {
            type: "modifyHeaders",
            requestHeaders: buildSpoofHeaders(IPAD_MINI_UA)
          },
          condition: {
            regexFilter: NON_QRCODE_IAP_REGEX,
            tabIds: [numericTabId],
            resourceTypes: ALL_RESOURCE_TYPES
          }
        },
        {
          id: subRpcRuleId,
          priority: 18,
          action: {
            type: "modifyHeaders",
            requestHeaders: buildSpoofHeaders(IPAD_MINI_UA)
          },
          condition: {
            regexFilter: SUB_RPC_REGEX,
            tabIds: [numericTabId],
            resourceTypes: ALL_RESOURCE_TYPES
          }
        },
        {
          id: ippRuleId,
          priority: 18,
          action: {
            type: "modifyHeaders",
            requestHeaders: buildSpoofHeaders(IPAD_MINI_UA)
          },
          condition: {
            regexFilter: NON_QRCODE_IPP_REGEX,
            tabIds: [numericTabId],
            resourceTypes: ALL_RESOURCE_TYPES
          }
        },
        {
          id: extraChallengeRuleId,
          priority: 18,
          action: {
            type: "modifyHeaders",
            requestHeaders: buildSpoofHeaders(IPAD_MINI_UA)
          },
          condition: {
            regexFilter: EXTRA_CHALLENGE_REGEX,
            tabIds: [numericTabId],
            resourceTypes: ALL_RESOURCE_TYPES
          }
        },
        {
          id: bgAuxRuleId,
          priority: 18,
          action: {
            type: "modifyHeaders",
            requestHeaders: buildSpoofHeaders(IPAD_MINI_UA)
          },
          condition: {
            regexFilter: BG_AUX_REGEX,
            tabIds: [numericTabId],
            resourceTypes: ALL_RESOURCE_TYPES
          }
        }
      ]
    });
    const mapObj = await loadArmedTabsMap();
    mapObj[String(numericTabId)] = { expiresAt, armedAt: now };
    await saveArmedTabsMap(mapObj);
    return { tabId: numericTabId, ruleId, expiresAt };
  }

  // Fallback when sender tabId is unavailable: scope strictly to step-up, continue & non-qrcode IAP paths
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [9991, 9992, 9993, 9994, 9995, 9996, 9997, 9998, 9999],
    addRules: [
      {
        id: 9991,
        priority: 18,
        action: {
          type: "modifyHeaders",
          requestHeaders: buildSpoofHeaders(IPAD_MINI_UA)
        },
        condition: {
          urlFilter: "||accounts.google.com/uplevelingstep*",
          resourceTypes: ALL_RESOURCE_TYPES
        }
      },
      {
        id: 9992,
        priority: 18,
        action: {
          type: "modifyHeaders",
          requestHeaders: buildSpoofHeaders(IPAD_MINI_UA)
        },
        condition: {
          urlFilter: "||accounts.google.com/_/IdvUplevelingUi/*",
          resourceTypes: ALL_RESOURCE_TYPES
        }
      },
      {
        id: 9993,
        priority: 18,
        action: {
          type: "modifyHeaders",
          requestHeaders: buildSpoofHeaders(IPAD_MINI_UA)
        },
        condition: {
          urlFilter: "||accounts.google.com/_/AalUplevelingUi/*",
          resourceTypes: ALL_RESOURCE_TYPES
        }
      },
      {
        id: 9994,
        priority: 18,
        action: {
          type: "modifyHeaders",
          requestHeaders: buildSpoofHeaders(IPAD_MINI_UA)
        },
        condition: {
          urlFilter: "||accounts.google.com/v3/signin/continue*",
          resourceTypes: ALL_RESOURCE_TYPES
        }
      },
      {
        id: 9995,
        priority: 18,
        action: {
          type: "modifyHeaders",
          requestHeaders: buildSpoofHeaders(IPAD_MINI_UA)
        },
        condition: {
          regexFilter: NON_QRCODE_IAP_REGEX,
          resourceTypes: ALL_RESOURCE_TYPES
        }
      },
      {
        id: 9996,
        priority: 18,
        action: {
          type: "modifyHeaders",
          requestHeaders: buildSpoofHeaders(IPAD_MINI_UA)
        },
        condition: {
          regexFilter: SUB_RPC_REGEX,
          resourceTypes: ALL_RESOURCE_TYPES
        }
      },
      {
        id: 9997,
        priority: 18,
        action: {
          type: "modifyHeaders",
          requestHeaders: buildSpoofHeaders(IPAD_MINI_UA)
        },
        condition: {
          regexFilter: NON_QRCODE_IPP_REGEX,
          resourceTypes: ALL_RESOURCE_TYPES
        }
      },
      {
        id: 9998,
        priority: 18,
        action: {
          type: "modifyHeaders",
          requestHeaders: buildSpoofHeaders(IPAD_MINI_UA)
        },
        condition: {
          regexFilter: EXTRA_CHALLENGE_REGEX,
          resourceTypes: ALL_RESOURCE_TYPES
        }
      },
      {
        id: 9999,
        priority: 18,
        action: {
          type: "modifyHeaders",
          requestHeaders: buildSpoofHeaders(IPAD_MINI_UA)
        },
        condition: {
          regexFilter: BG_AUX_REGEX,
          resourceTypes: ALL_RESOURCE_TYPES
        }
      }
    ]
  });
  return { tabId: -1, ruleId: 9991, expiresAt };
}

async function disarmTabIpadMode(tabId) {
  const numericTabId = typeof tabId === "number" && tabId >= 0 ? tabId : -1;
  const removeIds = [9991, 9992, 9993, 9994, 9995, 9996, 9997, 9998, 9999];
  if (numericTabId >= 0) {
    removeIds.push(sessionRuleIdForTab(numericTabId));
    removeIds.push(sessionApiRuleIdForTab(numericTabId));
    removeIds.push(sessionContinueRuleIdForTab(numericTabId));
    removeIds.push(sessionLegacyContinueRuleIdForTab(numericTabId));
    removeIds.push(sessionIapRuleIdForTab(numericTabId));
    removeIds.push(sessionSubRpcRuleIdForTab(numericTabId));
    removeIds.push(sessionIppRuleIdForTab(numericTabId));
    removeIds.push(sessionExtraChallengeRuleIdForTab(numericTabId));
    removeIds.push(sessionBgAuxRuleIdForTab(numericTabId));
  }
  try {
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: removeIds
    });
  } catch {
    // Ignore cleanup errors
  }

  if (numericTabId >= 0) {
    const mapObj = await loadArmedTabsMap();
    if (Object.prototype.hasOwnProperty.call(mapObj, String(numericTabId))) {
      delete mapObj[String(numericTabId)];
      await saveArmedTabsMap(mapObj);
    }
  }
  return { disarmed: true, tabId: numericTabId };
}

function shouldAutoDisarmUrl(url, armedAt) {
  if (!url || typeof url !== "string") return false;
  if (!url.startsWith("https://accounts.google.com/") && !url.startsWith("https://accounts.link.google/")) {
    return true;
  }
  const disarmMarkers = [
    "/signin/identifier",
    "/signin/rejected",
    "/challenge/pwd",
    "/ServiceLogin",
    "/AccountChooser",
    "/signup"
  ];
  if (disarmMarkers.some((marker) => url.includes(marker))) {
    return true;
  }
  // If Chrome navigated back onto /challenge/iap/qrcode after downgrade redirect, disarm immediately
  if (url.includes("/challenge/iap/qrcode") && (!armedAt || Date.now() - armedAt > 500)) {
    return true;
  }
  return false;
}

async function cleanupExpiredArmedTabs() {
  const mapObj = await loadArmedTabsMap();
  const now = Date.now();
  const removeRuleIds = [];
  let changed = false;

  for (const [tabKey, entry] of Object.entries(mapObj)) {
    const expiresAt = typeof entry === "number" ? entry : entry?.expiresAt;
    if (!Number.isFinite(expiresAt) || expiresAt <= now) {
      const numericId = Number(tabKey);
      removeRuleIds.push(
        sessionRuleIdForTab(numericId),
        sessionApiRuleIdForTab(numericId),
        sessionContinueRuleIdForTab(numericId),
        sessionLegacyContinueRuleIdForTab(numericId),
        sessionIapRuleIdForTab(numericId),
        sessionSubRpcRuleIdForTab(numericId),
        sessionIppRuleIdForTab(numericId),
        sessionExtraChallengeRuleIdForTab(numericId),
        sessionBgAuxRuleIdForTab(numericId)
      );
      delete mapObj[tabKey];
      changed = true;
    }
  }

  if (removeRuleIds.length > 0) {
    try {
      await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds });
    } catch {
      // ignore
    }
  }
  if (changed) {
    await saveArmedTabsMap(mapObj);
  }
}

const coldStartReloadedTabs = new Set();
let coldStartWatchdogStarted = false;

async function probeCloudConsoleTabLoadingState(tabId) {
  if (!chrome.scripting?.executeScript) return null;
  const execPromise = chrome.scripting.executeScript({
    target: { tabId },
    injectImmediately: true,
    func: () => ({
      ready: document.readyState,
      bodyLen: (document.body?.innerText || "").trim().length
    })
  }).then((results) => results?.[0]?.result ?? null).catch(() => null);

  let timerId = null;
  const timeoutPromise = new Promise((resolve) => {
    timerId = setTimeout(() => resolve(null), 1500);
  });

  try {
    return await Promise.race([execPromise, timeoutPromise]);
  } finally {
    if (timerId !== null) clearTimeout(timerId);
  }
}

async function inspectAndUnstickCloudConsoleTabs() {
  try {
    const tabs = await chrome.tabs?.query({ url: ["https://console.cloud.google.com/*"] });
    if (!Array.isArray(tabs) || tabs.length === 0) return;

    for (const tab of tabs) {
      if (!tab || typeof tab.id !== "number" || coldStartReloadedTabs.has(tab.id)) continue;
      if (tab.status !== "loading") continue;

      const probe = await probeCloudConsoleTabLoadingState(tab.id);
      const isStuckBlank = probe === null || (probe.ready === "loading" && probe.bodyLen === 0);
      if (!isStuckBlank) continue;

      const latest = await chrome.tabs.get(tab.id).catch(() => null);
      if (!latest || latest.status !== "loading" || coldStartReloadedTabs.has(tab.id)) continue;

      coldStartReloadedTabs.add(tab.id);
      await appendTrace({
        step: "cold-start-reload",
        tabId: tab.id,
        url: String(latest.url || tab.url || "").slice(0, 120)
      });
      await chrome.tabs.reload(tab.id).catch(() => {});
    }
  } catch {
    // ignore watchdog errors
  }
}

function scheduleColdStartCloudWatchdog() {
  if (coldStartWatchdogStarted) return;
  coldStartWatchdogStarted = true;
  setTimeout(() => {
    void inspectAndUnstickCloudConsoleTabs();
  }, 4000);
  setTimeout(() => {
    void inspectAndUnstickCloudConsoleTabs();
  }, 8500);
}

function ensureCleanupAlarm() {
  try {
    chrome.alarms?.create(CLEANUP_ALARM_NAME, { periodInMinutes: 2 });
  } catch {
    // ignore
  }
}

chrome.runtime.onInstalled.addListener(() => {
  rulesReadyPromise = setupBaseRules();
  ensureCleanupAlarm();
});

chrome.runtime.onStartup.addListener(() => {
  rulesReadyPromise = setupBaseRules();
  ensureCleanupAlarm();
  scheduleColdStartCloudWatchdog();
});

ensureCleanupAlarm();
scheduleColdStartCloudWatchdog();

chrome.alarms?.onAlarm.addListener((alarm) => {
  if (alarm?.name === CLEANUP_ALARM_NAME) {
    cleanupExpiredArmedTabs();
  }
});

chrome.tabs?.onRemoved.addListener((tabId) => {
  coldStartReloadedTabs.delete(tabId);
  disarmTabIpadMode(tabId);
});

chrome.tabs?.onUpdated.addListener(async (tabId, changeInfo) => {
  if (!changeInfo?.url) return;
  const mapObj = await loadArmedTabsMap();
  const rawEntry = mapObj[String(tabId)];
  if (!rawEntry) {
    if (changeInfo.url.startsWith("https://accounts.google.com/uplevelingstep")) {
      await armTabIpadMode(tabId);
      await appendTrace({ step: "auto-arm-upleveling", url: String(changeInfo.url).slice(0, 140) });
    }
    return;
  }
  const armedAt = typeof rawEntry === "object" ? rawEntry.armedAt : 0;
  const disarmed = shouldAutoDisarmUrl(changeInfo.url, armedAt);
  await appendTrace({ step: "armed-nav", url: String(changeInfo.url).slice(0, 140), disarmed });
  if (disarmed) {
    await disarmTabIpadMode(tabId);
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const tabId = sender?.tab?.id;

  if (msg?.action === "downgradeQr") {
    handleDowngrade(msg.qrUrl, tabId, msg.pageTl || "", msg.targetContinue || "", msg.loopKey || "")
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
    return true;
  }

  if (msg?.action === "armTab") {
    armTabIpadMode(tabId)
      .then((info) => sendResponse({ ok: true, ...info }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
    return true;
  }

  if (msg?.action === "disarmTab") {
    disarmTabIpadMode(tabId)
      .then((info) => sendResponse({ ok: true, ...info }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
    return true;
  }

  if (msg?.action === "getSession") {
    Promise.all([loadDowngradeSession(), getTraceList()])
      .then(([session, trace]) => sendResponse({ ok: true, session, trace }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
    return true;
  }

  if (msg?.action === "markSession") {
    (async () => {
      const existing = await loadDowngradeSession();
      const updated = {
        ...(existing || {}),
        ...(msg.patch || {}),
        updatedAt: Date.now()
      };
      await saveDowngradeSession(updated);
      if (msg.trace) {
        await appendTrace(msg.trace);
      }
      sendResponse({ ok: true, session: updated });
    })().catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
    return true;
  }

  if (msg?.action === "clearSession") {
    clearDowngradeSession()
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
    return true;
  }

  if (msg?.action === "getTabStatus") {
    loadArmedTabsMap()
      .then((mapObj) => {
        const entry = typeof tabId === "number" ? mapObj[String(tabId)] : null;
        const exp = typeof entry === "number" ? entry : (entry?.expiresAt || 0);
        const armed = Number.isFinite(exp) && exp > Date.now();
        sendResponse({ ok: true, armed, expiresAt: armed ? exp : 0 });
      })
      .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
    return true;
  }
});

function decodeEscapedUrl(raw) {
  return String(raw || "")
    .replace(/\\u003d/gi, "=")
    .replace(/\\u0026/gi, "&")
    .replace(/\\u002f/gi, "/")
    .replace(/\\x3d/gi, "=")
    .replace(/\\x26/gi, "&")
    .replace(/\\x2f/gi, "/")
    .replace(/\\\//g, "/")
    .replace(/&amp;/g, "&")
    .replace(/&quot;.*$/, "")
    .replace(/["'\\]+$/, "")
    .trim();
}

function generateFallbackUuidV4() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

async function resolveShortVerifyUrl(rawQrUrl) {
  let targetUrl = String(rawQrUrl || "").trim();
  if (/^g\.co\/verify\//i.test(targetUrl)) {
    targetUrl = "https://" + targetUrl;
  }
  if (!targetUrl.includes("g.co/verify/")) {
    return { url: targetUrl, html: "" };
  }

  const shortResp = await fetchWithTimeout(targetUrl, { credentials: "include", redirect: "follow" });
  if (!shortResp.ok) {
    throw new Error(`解析短链失败 (HTTP ${shortResp.status})`);
  }
  const shortHtml = await shortResp.text();
  if (shortResp.url && shortResp.url.includes("devicephoneverification")) {
    await appendTrace({ step: "resolve-short", via: "http-redirect", url: shortResp.url.slice(0, 180) });
    return { url: shortResp.url, html: shortHtml };
  }

  const fullMatch = shortHtml.match(/https:(?:\/\/|\\\/\\\/|\\u002f\\u002f|\\x2f\\x2f)accounts\.google\.com(?:\/|\\\/|\\u002f|\\x2f)devicephoneverification(?:\/|\\\/|\\u002f|\\x2f)begin\?[^"'\s<>]+/i);
  if (fullMatch) {
    const resolved = decodeEscapedUrl(fullMatch[0]);
    await appendTrace({ step: "resolve-short", via: "html-full-url", url: resolved.slice(0, 180) });
    return { url: resolved, html: "" };
  }

  const relMatch = shortHtml.match(/devicephoneverification(?:\/|\\u002f|\\x2f|\\\/)begin\?[^"'\s<>]+/i);
  if (relMatch) {
    const resolved = `${ACCOUNTS_ORIGIN}/${decodeEscapedUrl(relMatch[0]).replace(/^\/+/, "")}`;
    await appendTrace({ step: "resolve-short", via: "html-rel-url", url: resolved.slice(0, 180) });
    return { url: resolved, html: "" };
  }

  const metaMatch = shortHtml.match(/url=(https?:\/\/accounts\.google\.com\/[^"'\s>]+)/i);
  if (metaMatch && metaMatch[1].includes("devicephoneverification")) {
    const resolved = decodeEscapedUrl(metaMatch[1]);
    await appendTrace({ step: "resolve-short", via: "meta-refresh", url: resolved.slice(0, 180) });
    return { url: resolved, html: "" };
  }

  throw new Error(`无法从 g.co/verify 页面解析 devicephoneverification/begin 地址 (最终 URL: ${shortResp.url || targetUrl})`);
}

async function confirmDowngradePropagation({ dsh, tl, plt }) {
  const backoffMs = [450, 900, 1450];
  for (let i = 0; i < 4; i++) {
    try {
      const q = new URLSearchParams({ dsh: dsh || "", hl: "en" });
      if (tl) q.set("tl", tl);
      if (plt) q.set("plt", plt);
      const confirmUrl = `${ACCOUNTS_ORIGIN}/devicephoneverification/begin?${q.toString()}`;
      const resp = await fetchWithTimeout(confirmUrl, { credentials: "include", redirect: "follow" }, 8000);
      if (resp.ok) {
        const html = await resp.text();
        const hasFallbackMarker = /\[\s*3\s*,\s*null\s*,\s*4\s*\]/.test(html);
        const hasSmsSignal = /(?:Text message|\bSMS\b)/i.test(html);
        if (hasFallbackMarker || hasSmsSignal) {
          const signal = hasFallbackMarker ? "[3,null,4]" : "sms-option";
          await appendTrace({ step: "confirm-gateway", confirmed: true, attempts: i + 1, signal });
          return { confirmed: true, attempts: i + 1, signal };
        }
      }
    } catch (err) {
      await appendTrace({ step: "confirm-gateway-err", attempt: i + 1, error: String(err?.message || err).slice(0, 120) });
    }
    if (i < backoffMs.length) {
      await new Promise((resolve) => setTimeout(resolve, backoffMs[i]));
    }
  }
  await appendTrace({ step: "confirm-gateway", confirmed: false, attempts: 4 });
  return { confirmed: false, attempts: 4, signal: "unconfirmed" };
}

async function handleDowngrade(qrUrl, tabId, pageTl = "", targetContinue = "", loopKey = "") {
  if (!qrUrl || typeof qrUrl !== "string") {
    throw new Error("未传入有效的二维码链接");
  }

  // Must wait for DNR rules (iPhone UA on /devicephoneverification/* & g.co/verify/*) before any fetch
  await ensureRulesReady();
  await appendTrace({ step: "start", qrUrl: qrUrl.slice(0, 120), pageTl: String(pageTl || "").slice(0, 40) });

  const resolved = await resolveShortVerifyUrl(qrUrl);
  const targetUrl = resolved.url;
  let finalInitUrl = targetUrl;
  let html = resolved.html;
  if (!html) {
    const initResp = await fetchWithTimeout(targetUrl, { credentials: "include", redirect: "follow" });
    if (!initResp.ok) {
      throw new Error(`加载二维码验证初始化页失败 (HTTP ${initResp.status})`);
    }
    finalInitUrl = initResp.url || targetUrl;
    html = await initResp.text();
  }

  const ds0ErrMatch = html.match(/AF_initDataCallback\(\{\s*key:\s*['"]ds:0['"][\s\S]{0,300}?data:\s*\[\s*(\d+)\s*\][\s\S]{0,200}?errorHasStatus:\s*true/);
  if (ds0ErrMatch) {
    const code = ds0ErrMatch[1];
    throw new Error(
      code === "9"
        ? `当前二维码会话已过期或已失效 (ds:0 error=${code})，请关闭弹窗或重新触发 Verify 获取新二维码`
        : `Google 验证初始化错误 (ds:0 error=${code})，请重新触发 Verify`
    );
  }

  const atMatch = html.match(/["']SNlM0e["']\s*:\s*["']([^"']+)["']/);
  const dshMatch = html.match(/["']Qzxixc["']\s*:\s*["']([^"']+)["']/);
  const ds0Match = html.match(/AF_initDataCallback\(\{\s*key:\s*['"]ds:0['"][^)]*?data:\s*\[\s*"([^"]+)"/s);

  let tl = ds0Match ? ds0Match[1] : "";
  let plt = "";
  try {
    const parsedInit = new URL(finalInitUrl, ACCOUNTS_ORIGIN);
    const parsedTarget = new URL(targetUrl, ACCOUNTS_ORIGIN);
    plt = parsedInit.searchParams.get("plt") || parsedTarget.searchParams.get("plt") || "";
    if (!tl) {
      tl = parsedInit.searchParams.get("tl") || parsedInit.searchParams.get("TL")
        || parsedTarget.searchParams.get("tl") || parsedTarget.searchParams.get("TL") || "";
    }
  } catch {
    plt = "";
  }

  if (!tl) {
    const tlMatch = html.match(/ADG-[A-Za-z0-9_-]+/);
    if (tlMatch) {
      tl = tlMatch[0];
    } else if (pageTl) {
      tl = pageTl;
    }
  }

  if (!atMatch || !dshMatch || (!tl && !plt)) {
    throw new Error("未能从二维码页面提取出 SNlM0e / Qzxixc / TL 参数，可能验证会话已失效，请刷新页面重试");
  }

  const at = atMatch[1];
  const dsh = dshMatch[1];
  await appendTrace({
    step: "init-tokens",
    tlPrefix: String(tl || "").slice(0, 24),
    hasPlt: Boolean(plt),
    initPath: finalInitUrl.slice(0, 120)
  });

  async function callRpc(rpcid, payload, sourcePath) {
    const query = new URLSearchParams({
      rpcids: rpcid,
      "source-path": sourcePath,
      hl: "en",
      rt: "c"
    });
    const tlOrPlt = tl || plt;
    if (tlOrPlt) {
      query.set("tl", tlOrPlt);
    }
    const url = `${ACCOUNTS_ORIGIN}/devicephoneverification/_/DevicePhoneVerificationUi/data/batchexecute?${query.toString()}`;
    const body = new URLSearchParams({
      "f.req": JSON.stringify([[[rpcid, JSON.stringify(payload), null, "generic"]]]),
      at
    });
    const r = await fetchWithTimeout(url, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: body.toString()
    });
    if (!r.ok) {
      throw new Error(`RPC ${rpcid} 调用失败 (HTTP ${r.status})`);
    }
    return await r.text();
  }

  // MypxBd can be non-fatal on certain verification flows; warn and continue
  let mypxResp = "";
  try {
    mypxResp = await callRpc("MypxBd", [tl || null, dsh, false, null, null, false, null, null, "browser"], "/devicephoneverification/initiate");
    await appendTrace({ step: "MypxBd", ok: true });
  } catch (err) {
    await appendTrace({ step: "MypxBd", ok: false, error: String(err?.message || err).slice(0, 120) });
  }

  // Consent page yields UUID when present; fallback safely to UUID v4 if absent or non-200
  let rid = "";
  try {
    const pltSegment = plt ? `plt=${encodeURIComponent(plt)}` : "plt";
    const consentQuery = new URLSearchParams({ flow: "browser", dsh, hl: "en" });
    if (tl) consentQuery.set("tl", tl);
    const consentUrl = `${ACCOUNTS_ORIGIN}/devicephoneverification/consent?${pltSegment}&${consentQuery.toString()}`;
    const consentResp = await fetchWithTimeout(consentUrl, { credentials: "include", redirect: "follow" });
    if (consentResp.ok) {
      const consentHtml = await consentResp.text();
      const uuidMatch = consentHtml.match(UUID_REGEX)
        || (consentResp.url || "").match(UUID_REGEX)
        || (mypxResp || "").match(UUID_REGEX);
      if (uuidMatch) rid = uuidMatch[0];
    }
  } catch (err) {
    await appendTrace({ step: "consent", ok: false, error: String(err?.message || err).slice(0, 120) });
  }
  if (!rid) {
    rid = (mypxResp || "").match(UUID_REGEX)?.[0] || generateFallbackUuidV4();
  }

  // Submit [3,null,4] downgrade with one quick retry on transient empty/non-marker responses
  let ydResp = "";
  let hasDowngradeMarker = false;
  for (let attempt = 1; attempt <= 2; attempt++) {
    ydResp = await callRpc("YDtwf", [null, rid, dsh, 7, null, tl || null, false], "/devicephoneverification/modacintro");
    hasDowngradeMarker = /\[\s*3\s*,\s*null\s*,\s*4\s*\]/.test(ydResp) || ydResp.includes("3,null,4");
    await appendTrace({ step: "YDtwf", attempt, matched: hasDowngradeMarker, snippet: ydResp.slice(0, 120) });
    if (hasDowngradeMarker) break;
    if (attempt < 2) {
      await new Promise((resolve) => setTimeout(resolve, 750));
    }
  }

  if (!hasDowngradeMarker) {
    await disarmTabIpadMode(tabId);
    throw new Error("服务端未返回 [3,null,4] 降级确认：" + ydResp.slice(0, 120));
  }

  // Wait for distributed replication before telling content.js to navigate to /uplevelingstep/selection
  const confirmResult = await confirmDowngradePropagation({ dsh, tl, plt });

  // Arm iPad Mini UA for all request types on the current tab AFTER [3,null,4] succeeds
  await armTabIpadMode(tabId);

  const sessionRecord = {
    rid,
    dsh,
    qrTl: tl || "",
    plt: plt || "",
    pageTl: pageTl || "",
    loopKey: loopKey || "",
    targetContinue: targetContinue || "",
    confirmed: confirmResult.confirmed,
    confirmSignal: confirmResult.signal,
    state: "downgraded",
    createdAt: Date.now()
  };
  await saveDowngradeSession(sessionRecord);

  return {
    ok: true,
    rid,
    ydResp,
    qrTl: tl || "",
    dsh,
    plt,
    confirmed: confirmResult.confirmed,
    confirmAttempts: confirmResult.attempts,
    confirmSignal: confirmResult.signal,
    armed: true
  };
}
