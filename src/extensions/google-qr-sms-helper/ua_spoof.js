(() => {
  // 严格按路由隔离，避免在常规桌面登录/密码输入页触发 Google GlifWebSignIn "This browser or app may not be secure" 风控
  const path = location.pathname || "";
  const blockedPaths = [
    "/signin/identifier",
    "/signin/rejected",
    "/challenge/pwd",
    "/challenge/totp",
    "/challenge/bc",
    "/challenge/dp",
    "/challenge/pk",
    "/challenge/passkey",
    "/ServiceLogin",
    "/AccountChooser",
    "/signup",
    "/challenge/iap/qrcode"
  ];
  if (blockedPaths.some((p) => path.includes(p))) {
    return;
  }

  let hasArmedFlag = false;
  try {
    hasArmedFlag = sessionStorage.getItem("__ag_qr_ipad_armed") === "1";
  } catch {
    hasArmedFlag = false;
  }

  const isUplevelingStep = path.startsWith("/uplevelingstep") || path.includes("/uplevelingstep/");
  const isIdvRpcContext =
    path.startsWith("/_/IdvUplevelingUi") ||
    path.startsWith("/_/AalUplevelingUi") ||
    path.startsWith("/v3/signin/_/IdvUplevelingUi") ||
    path.startsWith("/v3/signin/_/AalUplevelingUi") ||
    path.startsWith("/v3/signin/_/SignInUi") ||
    path.startsWith("/uplevelingstep/_/") ||
    path.startsWith("/devicephoneverification");
  const isArmedContinue = hasArmedFlag && (path.includes("/v3/signin/continue") || path.includes("/signin/continue"));
  const isUplevelingIapQuery = /uplevelingstep/i.test(location.search || "");
  const isArmedChallengeIap =
    (path.includes("/challenge/iap") || path.includes("/challenge/ipp") || path.includes("/challenge/idv")) &&
    !path.includes("/challenge/iap/qrcode") &&
    (hasArmedFlag || isUplevelingIapQuery);

  if (!hasArmedFlag && !isUplevelingStep && !isIdvRpcContext && !isArmedContinue && !isArmedChallengeIap) {
    return;
  }

  const IPAD_MINI_UA = "Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1";
  const IPAD_APP_VERSION = "5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1";

  const target = typeof Navigator !== "undefined" && Navigator.prototype ? Navigator.prototype : navigator;
  const props = {
    userAgent: () => IPAD_MINI_UA,
    appVersion: () => IPAD_APP_VERSION,
    platform: () => "iPad",
    vendor: () => "Apple Computer, Inc.",
    maxTouchPoints: () => 5,
    userAgentData: () => undefined,
    pdfViewerEnabled: () => false
  };

  for (const [key, getter] of Object.entries(props)) {
    try {
      Object.defineProperty(target, key, { get: getter, configurable: true });
    } catch {
      try {
        Object.defineProperty(navigator, key, { get: getter, configurable: true });
      } catch {
        // Ignore immutable host environment properties
      }
    }
  }
})();
