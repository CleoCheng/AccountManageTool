(() => {
  const PANEL_ID = "__ag_qr_sms_helper_panel__";
  const ARMED_SESSION_KEY = "__ag_qr_ipad_armed";
  const AUTO_TRIED_QR_KEY = "__ag_qr_auto_tried_tl";
  const HEALED_TL_KEY = "__ag_qr_healed_tl";
  const SAW_PHONE_INPUT_KEY = "__ag_qr_saw_phone_input";
  const CLOUD_SHELL_AUTO_URL = "https://console.cloud.google.com/?cloudshell=true&auto_qr_sms=1";
  const CLOUD_FREETRIAL_AUTO_URL = "https://console.cloud.google.com/freetrial?cloudshell=true&auto_qr_sms=1";

  let panelEl = null;
  let statusEl = null;
  let actionBtn = null;
  let secondaryBtn = null;
  let diagBtn = null;
  let minimizeBtn = null;
  let bodyWrap = null;
  let isMinimized = false;
  let lastMode = "";
  let evalScheduled = false;
  let autoCountdownTimer = null;
  let cloudShellTimer = null;
  let autoSmsClickedUrl = "";
  let loggedLandingDomUrl = "";
  let loggedBounceUrl = "";
  let phoneFocusedUrl = "";
  let rearmCheckedUrl = "";
  let bounceNoticeDismissed = false;
  let downgradeRunning = false;

  const NORMAL_SIGNIN_PATHS = [
    "/signin/identifier",
    "/challenge/pwd",
    "/challenge/totp",
    "/ServiceLogin",
    "/AccountChooser",
    "/signup"
  ];

  function clearAutoCountdown() {
    if (autoCountdownTimer) {
      clearInterval(autoCountdownTimer);
      autoCountdownTimer = null;
    }
  }

  function clearCloudShellLoop() {
    if (cloudShellTimer) {
      clearInterval(cloudShellTimer);
      cloudShellTimer = null;
    }
  }

  function safeSetSessionKey(key, val) {
    try {
      if (val == null || val === "") {
        sessionStorage.removeItem(key);
      } else {
        sessionStorage.setItem(key, String(val));
      }
    } catch {
      // ignore storage errors
    }
  }

  function safeGetSessionKey(key) {
    try {
      return sessionStorage.getItem(key) || "";
    } catch {
      return "";
    }
  }

  function safeSetArmedFlag(val) {
    safeSetSessionKey(ARMED_SESSION_KEY, val ? "1" : "");
  }

  function safeDisarmBackground() {
    safeSetArmedFlag(false);
    try {
      chrome.runtime?.sendMessage({ action: "disarmTab" }, () => {
        void chrome.runtime?.lastError;
      });
    } catch {
      // ignore extension context errors
    }
  }

  async function sendRuntimeMessage(payload) {
    try {
      return await chrome.runtime.sendMessage(payload);
    } catch {
      // MV3 service worker may have just woken up; retry once cleanly
      await new Promise((r) => setTimeout(r, 350));
      return await chrome.runtime.sendMessage(payload);
    }
  }

  async function copyDiagnosticsToClipboard(extraNote = "") {
    try {
      const res = await sendRuntimeMessage({ action: "getSession" }).catch(() => null);
      const lines = [
        `=== Google QR Helper v1.7.3 Diagnostics ===`,
        `Time: ${new Date().toISOString()}`,
        `URL: ${location.href}`,
        `Navigator: ua=${navigator.userAgent} | plat=${navigator.platform} | uad=${String(navigator.userAgentData)}`,
        extraNote ? `Note: ${extraNote}` : "",
        `Session: ${JSON.stringify(res?.session || null)}`,
        `Trace: ${JSON.stringify(res?.trace || [])}`
      ].filter(Boolean);
      await navigator.clipboard.writeText(lines.join("\n"));
      if (diagBtn) {
        diagBtn.textContent = "✅ 已复制诊断日志";
        setTimeout(() => {
          if (diagBtn) diagBtn.textContent = "📋 复制诊断日志";
        }, 2500);
      }
    } catch {
      if (statusEl) {
        statusEl.textContent += " (剪贴板写入受限，请手动查看地址栏/控制台)";
      }
    }
  }

  function removePanel() {
    clearAutoCountdown();
    clearCloudShellLoop();
    if (panelEl && panelEl.parentNode) {
      panelEl.parentNode.removeChild(panelEl);
    }
    panelEl = null;
    statusEl = null;
    actionBtn = null;
    secondaryBtn = null;
    diagBtn = null;
    minimizeBtn = null;
    bodyWrap = null;
    lastMode = "";
  }

  function isInsideHelperPanel(el) {
    if (!el) return false;
    if (panelEl && (el === panelEl || panelEl.contains(el))) return true;
    return Boolean(typeof el.closest === "function" && el.closest("#" + PANEL_ID));
  }

  function getPageTextWithoutPanel() {
    if (!document.body) return "";
    if (!panelEl || !document.body.contains(panelEl)) {
      return document.body.innerText || "";
    }
    const full = document.body.innerText || "";
    const panelText = panelEl.innerText || "";
    return panelText ? full.replace(panelText, "") : full;
  }

  function ensurePanelMounted(accentColor) {
    if (!document.body) return null;
    if (panelEl && document.body.contains(panelEl)) {
      panelEl.style.background = accentColor;
      return panelEl;
    }

    panelEl = document.createElement("div");
    panelEl.id = PANEL_ID;
    panelEl.style.cssText = `position:fixed;bottom:18px;right:18px;z-index:2147483647;background:${accentColor};color:#fff;padding:10px 14px;border-radius:10px;box-shadow:0 6px 20px rgba(0,0,0,0.32);font-family:system-ui,-apple-system,sans-serif;font-size:13px;display:flex;flex-direction:column;gap:8px;min-width:260px;max-width:360px;`;

    const header = document.createElement("div");
    header.style.cssText = "font-weight:600;font-size:13px;display:flex;justify-content:space-between;align-items:center;gap:10px;";

    const titleSpan = document.createElement("span");
    titleSpan.textContent = "⚡ Google QR 降级助手 v1.7.3";
    header.appendChild(titleSpan);

    minimizeBtn = document.createElement("button");
    minimizeBtn.type = "button";
    minimizeBtn.textContent = isMinimized ? "展开" : "—";
    minimizeBtn.style.cssText = "background:rgba(255,255,255,0.18);color:#fff;border:none;padding:2px 8px;border-radius:5px;cursor:pointer;font-size:12px;line-height:1.3;";
    minimizeBtn.onclick = () => {
      isMinimized = !isMinimized;
      if (bodyWrap) {
        bodyWrap.style.display = isMinimized ? "none" : "flex";
      }
      minimizeBtn.textContent = isMinimized ? "展开" : "—";
    };
    header.appendChild(minimizeBtn);
    panelEl.appendChild(header);

    bodyWrap = document.createElement("div");
    bodyWrap.style.cssText = `display:${isMinimized ? "none" : "flex"};flex-direction:column;gap:7px;`;

    statusEl = document.createElement("div");
    statusEl.style.cssText = "font-size:12px;color:#e8f0fe;word-break:break-word;line-height:1.45;";
    bodyWrap.appendChild(statusEl);

    actionBtn = document.createElement("button");
    actionBtn.type = "button";
    actionBtn.style.cssText = "background:#fff;color:#1a73e8;border:none;padding:7px 12px;border-radius:6px;font-weight:600;cursor:pointer;font-size:13px;";
    bodyWrap.appendChild(actionBtn);

    secondaryBtn = document.createElement("button");
    secondaryBtn.type = "button";
    secondaryBtn.style.cssText = "display:none;background:rgba(255,255,255,0.16);color:#fff;border:1px solid rgba(255,255,255,0.28);padding:5px 10px;border-radius:6px;font-weight:500;cursor:pointer;font-size:12px;";
    bodyWrap.appendChild(secondaryBtn);

    diagBtn = document.createElement("button");
    diagBtn.type = "button";
    diagBtn.textContent = "📋 复制诊断日志";
    diagBtn.style.cssText = "display:none;background:rgba(0,0,0,0.22);color:#e2e8f0;border:1px solid rgba(255,255,255,0.22);padding:4px 10px;border-radius:6px;font-weight:500;cursor:pointer;font-size:11px;";
    diagBtn.onclick = () => copyDiagnosticsToClipboard();
    bodyWrap.appendChild(diagBtn);

    panelEl.appendChild(bodyWrap);
    document.body.appendChild(panelEl);
    return panelEl;
  }

  function decodeEscapedUrl(raw) {
    return raw
      .replace(/\\u003d/gi, "=")
      .replace(/\\u0026/gi, "&")
      .replace(/\\u002f/gi, "/")
      .replace(/\\x3d/gi, "=")
      .replace(/\\x26/gi, "&")
      .replace(/\\x2f/gi, "/")
      .replace(/\\\//g, "/")
      .replace(/&amp;/g, "&")
      .replace(/["'\\]+$/, "")
      .trim();
  }

  function extractContinueTargetFromSearch() {
    try {
      const params = new URLSearchParams(location.search);
      const cont = params.get("continue") || "";
      if (cont && cont.startsWith("https://") && !cont.includes("/signin/rejected")) {
        return cont;
      }
    } catch {
      // ignore invalid search string
    }
    return "https://accounts.google.com/ServiceLogin";
  }

  function analyzeQrEntry() {
    try {
      const parsedPage = new URL(location.href);
      const rawCont = parsedPage.searchParams.get("continue") || "";
      const pageTl = parsedPage.searchParams.get("TL") || parsedPage.searchParams.get("tl") || "";
      if (!rawCont) {
        return { isUpleveling: false, targetUrl: "", continuePath: "", pageTl, loopKey: "", isThirdPartyOAuthEntry: false };
      }
      const contUrl = new URL(rawCont, "https://accounts.google.com");
      const isUpleveling =
        contUrl.origin === "https://accounts.google.com" &&
        contUrl.pathname.includes("/uplevelingstep");
      if (!isUpleveling) {
        return {
          isUpleveling: false,
          targetUrl: "",
          continuePath: contUrl.pathname || "",
          pageTl,
          loopKey: `${contUrl.origin}${contUrl.pathname}`,
          isThirdPartyOAuthEntry: false
        };
      }

      const contTl = contUrl.searchParams.get("TL") || contUrl.searchParams.get("tl") || "";
      const nestedContinue = contUrl.searchParams.get("continue") || "";
      const isThirdPartyOAuthEntry = Boolean(
        nestedContinue &&
        !nestedContinue.includes("console.cloud.google.com") &&
        !nestedContinue.includes("shell.cloud.google.com") &&
        !nestedContinue.includes("ssh.cloud.google.com")
      );
      const loopKey = contTl || `${contUrl.origin}${contUrl.pathname}:${nestedContinue}`;

      contUrl.searchParams.delete("idv_xdevice");
      if (!contTl && pageTl) {
        contUrl.searchParams.set("TL", pageTl);
      }
      if (contUrl.searchParams.has("authuser") && !contUrl.searchParams.get("authuser")) {
        contUrl.searchParams.set("authuser", "0");
      }
      contUrl.searchParams.set("idv_xdevice", "1");
      return {
        isUpleveling: true,
        targetUrl: contUrl.toString(),
        continuePath: contUrl.pathname || "",
        pageTl: pageTl || contTl,
        outerTl: pageTl,
        contTl,
        nestedContinue,
        isThirdPartyOAuthEntry,
        loopKey,
        rawCont
      };
    } catch {
      return { isUpleveling: false, targetUrl: "", continuePath: "", pageTl: "", loopKey: "", isThirdPartyOAuthEntry: false };
    }
  }

  function hasInlineQrSignals() {
    const bodyText = document.body?.innerText || "";
    if (/g\.co\/verify\/[A-Za-z0-9_-]+/.test(bodyText)) return true;
    const html = document.documentElement?.innerHTML || "";
    if (/devicephoneverification(?:\/|\\u002f|\\\/)begin\?/.test(html)) return true;
    return false;
  }

  async function detectQrFromSvg(detector, svgEl) {
    const xml = new XMLSerializer().serializeToString(svgEl);
    const blob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
    const blobUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = reject;
        image.src = blobUrl;
      });
      const w = Math.max(240, img.naturalWidth || svgEl.clientWidth || 300);
      const h = Math.max(240, img.naturalHeight || svgEl.clientHeight || 300);
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const codes = await detector.detect(c);
      if (codes && codes.length > 0 && codes[0].rawValue) {
        return codes[0].rawValue;
      }
    } finally {
      URL.revokeObjectURL(blobUrl);
    }
    return null;
  }

  async function extractQrUrlFromPage() {
    const bodyText = document.body?.innerText || "";
    const shortMatch = bodyText.match(/g\.co\/verify\/[A-Za-z0-9_-]+/);
    if (shortMatch) {
      return "https://" + shortMatch[0];
    }

    const html = document.documentElement?.innerHTML || "";
    const escapedShort = html.match(/https:(?:\/\/|\\\/\\\/|\\u002f\\u002f|\\x2f\\x2f)g\.co(?:\/|\\\/|\\u002f|\\x2f)verify(?:\/|\\\/|\\u002f|\\x2f)[A-Za-z0-9_-]+/);
    if (escapedShort) {
      return decodeEscapedUrl(escapedShort[0]);
    }

    const beginMatch = html.match(/https:(?:\/\/|\\\/\\\/|\\u002f\\u002f|\\x2f\\x2f)accounts\.google\.com(?:\/|\\\/|\\u002f|\\x2f)devicephoneverification(?:\/|\\\/|\\u002f|\\x2f)begin\?[^"'\s<>]+/);
    if (beginMatch) {
      return decodeEscapedUrl(beginMatch[0]);
    }

    if ("BarcodeDetector" in window) {
      try {
        const detector = new BarcodeDetector({ formats: ["qr_code"] });
        const mediaEls = Array.from(document.querySelectorAll("img, canvas, svg"));
        for (const el of mediaEls) {
          try {
            if (el.clientWidth > 64 && el.clientHeight > 64) {
              if (el.tagName.toLowerCase() === "svg") {
                const svgCode = await detectQrFromSvg(detector, el);
                if (svgCode && (svgCode.includes("g.co/verify/") || svgCode.includes("devicephoneverification"))) {
                  return svgCode;
                }
                continue;
              }
              const c = document.createElement("canvas");
              c.width = el.naturalWidth || el.clientWidth || 300;
              c.height = el.naturalHeight || el.clientHeight || 300;
              const ctx = c.getContext("2d");
              ctx.fillStyle = "#fff";
              ctx.fillRect(0, 0, c.width, c.height);
              ctx.drawImage(el, 0, 0, c.width, c.height);
              const codes = await detector.detect(c);
              if (codes && codes.length > 0) {
                const validCode = codes.find((item) => item?.rawValue && (item.rawValue.includes("g.co/verify/") || item.rawValue.includes("devicephoneverification")));
                if (validCode) {
                  return validCode.rawValue;
                }
              }
            }
          } catch {
            // continue checking other elements
          }
        }
      } catch {
        // BarcodeDetector unavailable on this platform
      }
    }

    throw new Error("未能在当前页面识别到二维码，请确认二维码图片已完整加载");
  }

  async function runDowngrade(entry) {
    if (!actionBtn || !statusEl || downgradeRunning) return;
    downgradeRunning = true;
    clearAutoCountdown();
    const lockKey = entry.loopKey || entry.pageTl || location.search;
    safeSetSessionKey(AUTO_TRIED_QR_KEY, lockKey);
    safeSetSessionKey(SAW_PHONE_INPUT_KEY, "");
    bounceNoticeDismissed = false;

    try {
      if (secondaryBtn) secondaryBtn.style.display = "none";
      if (diagBtn) diagBtn.style.display = "none";
      actionBtn.disabled = true;
      actionBtn.textContent = "正在提取二维码...";
      const qrUrl = await extractQrUrlFromPage();
      statusEl.textContent = "已提取二维码，正在后台注入 [3,null,4] 并等待服务端写读确认...";

      const res = await sendRuntimeMessage({
        action: "downgradeQr",
        qrUrl,
        pageTl: entry.pageTl || "",
        targetContinue: entry.targetUrl || "",
        loopKey: lockKey
      });
      if (!res || !res.ok) {
        throw new Error(res ? res.error : "后台请求失败");
      }

      safeSetArmedFlag(true);
      safeSetSessionKey(HEALED_TL_KEY, "");
      statusEl.textContent = res.confirmed
        ? `✅ 注入 [3,null,4] 并已获服务端确认 (${res.confirmSignal} · ${res.confirmAttempts}次)，正在跳转短信页...`
        : "✅ [3,null,4] 注入完成，正在以 iPad 全头通道进入短信选择页...";
      location.replace(entry.targetUrl);
    } catch (e) {
      statusEl.textContent = "❌ " + (e?.message || String(e));
      actionBtn.disabled = false;
      actionBtn.textContent = "重试一键降级";
      if (diagBtn) diagBtn.style.display = "block";
    } finally {
      downgradeRunning = false;
    }
  }

  function clickSmsOptionAndNext() {
    const isOtpVerifyPage = location.pathname.includes("/challenge/iap/verify");
    const phoneInput = Array.from(
      document.querySelectorAll('input[type="tel"], input[autocomplete="tel"], input[name*="phone" i], input[id*="phone" i]')
    ).find((el) => !isInsideHelperPanel(el) && el.offsetParent !== null);
    if (phoneInput) {
      const urlKey = location.pathname + location.search;
      if (!isOtpVerifyPage) {
        safeSetSessionKey(SAW_PHONE_INPUT_KEY, "1");
      }
      if (phoneFocusedUrl !== urlKey) {
        phoneFocusedUrl = urlKey;
        const active = document.activeElement;
        if (!active || active === document.body || active === document.documentElement) {
          phoneInput.focus();
        }
      }
      if (statusEl) {
        if (hasLandingErrorBanner()) {
          statusEl.textContent = "⚠️ 手机号页面提示异常（可能该号段/接码号被拒或次数达上限），请核对国家区号或更换实体号后重试。";
        } else if (isOtpVerifyPage) {
          statusEl.textContent = "📩 已到达 6 位短信验证码输入页！请输入收到的 G-xxxxxx 验证码并提交。";
        } else {
          statusEl.textContent = "🎉 已进入短信手机号输入框！请选对国家区号并输入干净实体手机号后点下一步。";
        }
      }
      return true;
    }

    const smsRegex = /(Text message|\bSMS\b|Verifying your phone number|短信|簡訊|短訊|验证您的电话号码|驗證您的電話號碼)/i;
    const qrExclusionRegex = /(Scan QR code|扫描二维码|掃描 QR 碼)/i;
    const hasBothOptionsContainer = (txt) => qrExclusionRegex.test(txt) && smsRegex.test(txt);

    // Match true radio / inner challenge-link controls first so we never click a wide <ul>/wrapper container
    const primaryControls = Array.from(
      document.querySelectorAll('[role="link"], [data-challengetype], input[type="radio"], [role="radio"], [data-value]')
    ).filter((el) => !isInsideHelperPanel(el) && el.offsetParent !== null);
    let smsTarget = primaryControls.find((el) => {
      const labelEl = el.closest('[role="link"], [data-challengetype], label, [role="radio"]') || el;
      const txt = ((el.getAttribute("aria-label") || "") + " " + (labelEl?.innerText || el.innerText || "")).trim();
      return txt.length > 0 && txt.length <= 200 && smsRegex.test(txt) && !hasBothOptionsContainer(txt);
    });

    if (!smsTarget) {
      const fallbackCandidates = Array.from(document.querySelectorAll('[role="button"], button, label, li'))
        .filter((el) => !isInsideHelperPanel(el) && el.offsetParent !== null);
      smsTarget = fallbackCandidates.find((el) => {
        const txt = (el.innerText || el.textContent || "").trim();
        return txt.length > 0 && txt.length <= 160 && smsRegex.test(txt) && !hasBothOptionsContainer(txt);
      });
    }

    if (!smsTarget) {
      if (statusEl) {
        statusEl.textContent = "⏳ 未检测到「短信/SMS」选项（页面可能仍在加载，或可手动点选）";
      }
      return false;
    }

    const innerClickTarget = smsTarget.querySelector?.('[role="link"], [data-challengetype], [role="button"], a') || smsTarget;
    innerClickTarget.click();
    if (statusEl) {
      statusEl.textContent = "✅ 已自动点击「短信验证 (SMS)」，等待跳转手机号输入页...";
    }

    setTimeout(() => {
      const buttons = Array.from(document.querySelectorAll('button, [role="button"], input[type="submit"]'))
        .filter((b) => !isInsideHelperPanel(b));
      const nextBtn = buttons.find((b) => {
        const t = (b.innerText || b.textContent || b.value || "").trim().toLowerCase();
        return t === "next" || t === "下一步" || t === "繼續" || t === "继续" || t === "continue" || t === "send" || t === "发送";
      });
      if (nextBtn && !nextBtn.disabled) {
        nextBtn.click();
      }
    }, 480);
    return true;
  }

  function hasLandingErrorBanner() {
    const bodyText = getPageTextWithoutPanel();
    return /(Something went wrong|抱歉，出了点问题|Try again|请重试|Unable to verify|无法验证|cannot be used for verification|too many times|无法用于验证|使用次数过多)/i.test(bodyText);
  }

  function hasQrOrSelfieOnlyPicker() {
    const txt = getPageTextWithoutPanel();
    const hasQrOrSelfie =
      /(Scan QR code|Take a selfie|record a short video|扫描二维码|拍摄自拍|录制.*视频)/i.test(txt);
    const hasRealSmsText = /(Text message|Receive an SMS|\bSMS\b|短信验证码|通过短信)/i.test(txt);
    return hasQrOrSelfie && !hasRealSmsText;
  }

  async function checkLandingSelfHealOrAutoSelect() {
    const isPhoneVisible = () => {
      const el = Array.from(
        document.querySelectorAll('input[type="tel"], input[autocomplete="tel"], input[name*="phone" i], input[id*="phone" i]')
      ).find((item) => !isInsideHelperPanel(item) && item.offsetParent !== null);
      return Boolean(el);
    };

    const urlKey = location.pathname + location.search;
    if (loggedLandingDomUrl !== urlKey) {
      loggedLandingDomUrl = urlKey;
      const btns = Array.from(document.querySelectorAll("button, [role='button'], [role='radio'], a"))
        .filter((e) => !isInsideHelperPanel(e) && e.offsetParent !== null)
        .map((e) => (e.innerText || e.getAttribute("aria-label") || "").trim())
        .filter(Boolean)
        .slice(0, 8)
        .map((t) => t.slice(0, 48));
      sendRuntimeMessage({
        action: "markSession",
        trace: {
          step: "landing-dom",
          path: location.pathname,
          hasPhone: isPhoneVisible(),
          hasErr: hasLandingErrorBanner(),
          btns
        }
      }).catch(() => {});
    }

    if (isPhoneVisible()) {
      clickSmsOptionAndNext();
      return;
    }

    if (hasLandingErrorBanner()) {
      const info = await sendRuntimeMessage({ action: "getSession" }).catch(() => null);
      const sess = info?.session;
      const here = new URL(location.href);
      const currentTl = here.searchParams.get("TL") || here.searchParams.get("tl") || "";
      const triedHeal = safeGetSessionKey(HEALED_TL_KEY) === "1";

      // Dual-TL self-heal: if current continue-TL failed and QR begin returned a distinct qrTl, try once
      const candidateTl = sess?.qrTl && sess.qrTl !== currentTl ? sess.qrTl : (sess?.pageTl && sess.pageTl !== currentTl ? sess.pageTl : "");
      if (!triedHeal && candidateTl && sess && (Date.now() - (sess.createdAt || 0) < 120000)) {
        safeSetSessionKey(HEALED_TL_KEY, "1");
        here.searchParams.set("TL", candidateTl);
        here.searchParams.set("idv_xdevice", "1");
        if (statusEl) {
          statusEl.textContent = "⚠️ 检测到落地报错，正在自动切换 QR 会话 TL 自愈重试一次...";
        }
        await sendRuntimeMessage({
          action: "markSession",
          patch: { state: "healed_redirect" },
          trace: { step: "landing-heal", fromTl: currentTl.slice(0, 24), toTl: candidateTl.slice(0, 24) }
        }).catch(() => {});
        location.replace(here.toString());
        return;
      }

      if (ensurePanelMounted("#b45309")) {
        if (diagBtn) diagBtn.style.display = "block";
        statusEl.textContent = "⚠️ 验证页返回错误（Something went wrong / 无法验证）。可点下方复制诊断日志，或恢复桌面环境重新拉取 Verify。";
        actionBtn.disabled = false;
        actionBtn.style.color = "#b45309";
        actionBtn.textContent = "手动重试勾选短信 (SMS)";
        actionBtn.onclick = clickSmsOptionAndNext;
      }
      return;
    }

    if (location.pathname.includes("/uplevelingstep") && hasQrOrSelfieOnlyPicker()) {
      ensurePanelMounted("#b45309");
      if (diagBtn) diagBtn.style.display = "block";
      statusEl.textContent = "⚠️ 当前反重力验证页仅提供「扫码 / 视频自拍」，无短信入口。请直接切到 GCP 界面触发 6 位短信 Verify（过完后反重力即解锁）：";
      actionBtn.disabled = false;
      actionBtn.style.color = "#b45309";
      actionBtn.textContent = "☁️ 去 GCP Cloud Shell 触发短信";
      actionBtn.onclick = () => {
        location.href = CLOUD_SHELL_AUTO_URL;
      };
      if (secondaryBtn) {
        secondaryBtn.style.display = "block";
        secondaryBtn.textContent = "💳 去 GCP Free Trial 触发短信";
        secondaryBtn.onclick = () => {
          location.href = CLOUD_FREETRIAL_AUTO_URL;
        };
      }
      return;
    }

    // If Google bounced back to /uplevelingstep/selection AFTER user entered a phone number, stop auto-clicking and explain why
    if (location.pathname.includes("/uplevelingstep/selection") &&
        safeGetSessionKey(SAW_PHONE_INPUT_KEY) === "1" &&
        !bounceNoticeDismissed &&
        !hasQrOrSelfieOnlyPicker()) {
      if (loggedBounceUrl !== urlKey) {
        loggedBounceUrl = urlKey;
        sendRuntimeMessage({
          action: "markSession",
          trace: {
            step: "phone-submit-bounce-back",
            path: location.pathname,
            search: location.search.slice(0, 120)
          }
        }).catch(() => {});
      }
      if (ensurePanelMounted("#b45309")) {
        if (diagBtn) diagBtn.style.display = "block";
        statusEl.textContent = "⚠️ 提交手机号后被 Google 退回选择页！常见原因：① 该手机号（接码号/虚拟号/高频号）被风控拒收或已达次数上限；② 国家区号选择与手机号或代理 IP 不匹配；③ 当前会话需更换干净实体号或重开 Cloud Shell Verify。已暂停自动循环点击：";
        actionBtn.disabled = false;
        actionBtn.style.color = "#b45309";
        actionBtn.textContent = "🔄 换干净手机号重试短信";
        actionBtn.onclick = () => {
          bounceNoticeDismissed = true;
          safeSetSessionKey(SAW_PHONE_INPUT_KEY, "");
          autoSmsClickedUrl = "";
          if (panelEl) panelEl.style.background = "#047857";
          if (actionBtn) {
            actionBtn.style.color = "#047857";
            actionBtn.textContent = "⚡ 一键勾选短信 (SMS) 并继续";
            actionBtn.onclick = clickSmsOptionAndNext;
          }
          if (clickSmsOptionAndNext()) {
            autoSmsClickedUrl = urlKey;
          }
        };
        if (secondaryBtn) {
          secondaryBtn.style.display = "block";
          secondaryBtn.textContent = "☁️ 重开 Cloud Shell 刷新 Verify";
          secondaryBtn.onclick = () => {
            safeSetSessionKey(SAW_PHONE_INPUT_KEY, "");
            location.href = CLOUD_SHELL_AUTO_URL;
          };
        }
      }
      return;
    }

    // Auto-select SMS once per URL if selection radio list is shown
    if (autoSmsClickedUrl !== urlKey) {
      if (clickSmsOptionAndNext()) {
        autoSmsClickedUrl = urlKey;
      }
    }
  }

  function findVisibleVerifyButton() {
    return Array.from(document.querySelectorAll("button, a, [role='button']")).find((b) => {
      if (isInsideHelperPanel(b) || b.offsetParent === null) return false;
      const t = (b.innerText || b.textContent || "").trim();
      return t === "Verify" || t === "Verify account" || t === "验证" || t === "驗證" || t === "验证账号";
    });
  }

  function findCloudShellButton() {
    return Array.from(document.querySelectorAll(
      'button[aria-label*="Cloud Shell"], button[mattooltip*="Cloud Shell"], button[aria-label*="激活 Cloud Shell"], button[aria-label*="Activate Cloud Shell"], [id*="cloudshell-toggle"], [id*="cloudshell"]'
    )).find((el) => !isInsideHelperPanel(el) && el.offsetParent !== null) || null;
  }

  function startCloudShellVerifyLoop(triggerShellImmediately = false) {
    clearCloudShellLoop();
    let shellClicked = false;
    let polls = 0;

    const tick = () => {
      polls++;
      const verifyBtn = findVisibleVerifyButton();
      if (verifyBtn) {
        clearCloudShellLoop();
        verifyBtn.click();
        if (statusEl) statusEl.textContent = "✅ 已自动点击 Verify 按钮！正在进入扫码页...";
        return true;
      }

      const hasCloudShellParam = /[?&]cloudshell=true(?:&|$)/.test(location.search || "");
      const shouldClickShell = !shellClicked && (triggerShellImmediately || !hasCloudShellParam || polls >= 4);
      if (shouldClickShell) {
        const shellBtn = findCloudShellButton();
        if (shellBtn) {
          shellClicked = true;
          shellBtn.click();
          if (statusEl) statusEl.textContent = "✅ 已自动唤醒 Cloud Shell 终端，等待底部出现 Verify 按钮...";
        }
      }

      if (polls >= 42) {
        clearCloudShellLoop();
        if (statusEl && !findVisibleVerifyButton()) {
          statusEl.textContent = "⚠️ 暂未检测到 Verify 按钮（若 Cloud Shell 已直接打开，可点下方「切 Free Trial 页触发 Verify」尝试）。";
        }
      }
      return false;
    };

    if (!tick()) {
      cloudShellTimer = setInterval(tick, 900);
    }
  }

  async function evaluatePageState() {
    const host = location.hostname;
    const path = location.pathname || "";

    if (host === "console.cloud.google.com") {
      if (lastMode !== "cloud_console") {
        isMinimized = false;
        ensurePanelMounted("#1a73e8");
        secondaryBtn.style.display = "block";
        secondaryBtn.textContent = "💳 切 Free Trial 页触发 Verify";
        secondaryBtn.onclick = () => {
          location.href = CLOUD_FREETRIAL_AUTO_URL;
        };
        diagBtn.style.display = "none";
        statusEl.textContent = "待机中（未改变浏览器身份）：点击右上角终端 [>_] 唤出 Verify，或点下方自动触发。";
        actionBtn.disabled = false;
        actionBtn.style.color = "#1a73e8";
        actionBtn.textContent = "1. 自动点击 Cloud Shell 终端图标";
        actionBtn.onclick = () => startCloudShellVerifyLoop(true);
        lastMode = "cloud_console";
        if (/[?&]auto_qr_sms=1(?:&|$)/.test(location.search || "")) {
          statusEl.textContent = "🔄 正在自动检测并唤起 Cloud Shell Verify 按钮...";
          setTimeout(() => {
            if (location.hostname === "console.cloud.google.com") {
              startCloudShellVerifyLoop(false);
            }
          }, 900);
        }
      }
      return;
    }

    clearCloudShellLoop();

    if (host !== "accounts.google.com" && host !== "accounts.link.google") {
      removePanel();
      return;
    }

    if (path.includes("/signin/rejected")) {
      clearAutoCountdown();
      safeDisarmBackground();
      if (lastMode !== "rejected") {
        isMinimized = false;
        ensurePanelMounted("#b45309");
        secondaryBtn.style.display = "none";
        diagBtn.style.display = "block";
        statusEl.textContent = "⚠️ 检测到登录拦截页（已自动恢复纯净桌面环境）。点击下方重试，或点顶部 HUD「🧹 清理异常登录会话」。";
        actionBtn.disabled = false;
        actionBtn.style.color = "#b45309";
        actionBtn.textContent = "🛡️ 恢复桌面环境并重试登录";
        actionBtn.onclick = () => {
          safeDisarmBackground();
          location.replace(extractContinueTargetFromSearch());
        };
        lastMode = "rejected";
      }
      return;
    }

    if (NORMAL_SIGNIN_PATHS.some((p) => path.includes(p))) {
      clearAutoCountdown();
      safeSetSessionKey(SAW_PHONE_INPUT_KEY, "");
      safeDisarmBackground();
      removePanel();
      return;
    }

    const hasArmedFlag = safeGetSessionKey(ARMED_SESSION_KEY) === "1";
    if (hasArmedFlag && (path.includes("/v3/signin/continue") || path.includes("/signin/continue"))) {
      return;
    }

    const isQrRoute = path.includes("/challenge/iap/qrcode");
    const isUpleveling = path.includes("/uplevelingstep");
    const isUplevelingIapQuery = /uplevelingstep/i.test(location.search || "");
    const isArmedIapSms =
      (path.includes("/challenge/iap") || path.includes("/challenge/ipp")) &&
      !isQrRoute &&
      (hasArmedFlag || isUplevelingIapQuery);
    const isXdeviceActive = /[?&]idv_xdevice=1(?:&|$)/.test(location.search || "") || isUpleveling || isArmedIapSms;
    const isInlineQr = !isXdeviceActive && hasInlineQrSignals();

    if (isQrRoute || isInlineQr) {
      const entry = analyzeQrEntry();
      const targetMode = entry.isUpleveling ? "qr_upleveling" : "qr_unsupported";
      if (lastMode !== targetMode) {
        isMinimized = false;
        lastMode = targetMode;

        if (entry.isUpleveling) {
          // Ensure /challenge/iap/qrcode itself never holds stale iPad session rules from a prior attempt
          safeDisarmBackground();
          const diagInfo = await sendRuntimeMessage({ action: "getSession" }).catch(() => null);
          const sess = diagInfo?.session;
          const curLoopKey = entry.loopKey || entry.pageTl || location.search;
          const localAlreadyTried = safeGetSessionKey(AUTO_TRIED_QR_KEY) === curLoopKey;
          const cameFromPhoneSubmit = safeGetSessionKey(SAW_PHONE_INPUT_KEY) === "1";
          const recentBounced = Boolean(
            sess &&
            sess.state &&
            (sess.state === "downgraded" || sess.state === "healed_redirect") &&
            Date.now() - (sess.createdAt || 0) < 120000 &&
            (localAlreadyTried ||
             sess.loopKey === curLoopKey ||
             (sess.targetContinue && sess.targetContinue === entry.targetUrl))
          );

          if (cameFromPhoneSubmit) {
            clearAutoCountdown();
            ensurePanelMounted("#b45309");
            diagBtn.style.display = "block";
            await sendRuntimeMessage({
              action: "markSession",
              trace: { step: "phone-escalated-to-qrcode", path, pageTl: String(entry.pageTl || "").slice(0, 28) }
            }).catch(() => {});
            statusEl.textContent = "⚠️ 提交手机号点下一步后，Google 未下发 6 位短信（/iap/verify），而是把流程升级回二维码（/iap/qrcode）！说明当前号码（接码号/高频号）或代理 IP 暂不支持此账号直接接收 6 位短信。请换用干净实体号或切换住宅 IP，再点下方按钮降级重试：";
            actionBtn.disabled = false;
            actionBtn.style.color = "#b45309";
            actionBtn.textContent = "⚡ 更换号码后重新降级此页";
            actionBtn.onclick = () => runDowngrade(entry);
            secondaryBtn.style.display = "block";
            secondaryBtn.textContent = "☁️ 重开 Cloud Shell Verify 会话";
            secondaryBtn.onclick = () => {
              safeSetSessionKey(SAW_PHONE_INPUT_KEY, "");
              location.href = CLOUD_SHELL_AUTO_URL;
            };
          } else if (recentBounced || localAlreadyTried) {
            ensurePanelMounted("#b45309");
            diagBtn.style.display = "block";
            if (entry.isThirdPartyOAuthEntry) {
              statusEl.textContent = `⚠️ 反重力/第三方 OAuth 直链尝试降级后被 Google 重定向回扫码页（确认=${sess?.confirmSignal || "未确认"}；已停防死循环）。Google 限制第三方 OAuth 入口直接降级，请点击下方通过 Cloud Shell 完成一次短信 Verify（过完反重力即解锁）：`;
              actionBtn.disabled = false;
              actionBtn.style.color = "#b45309";
              actionBtn.textContent = "☁️ 一键去 Cloud Shell Verify 接码解锁";
              actionBtn.onclick = () => {
                location.href = CLOUD_SHELL_AUTO_URL;
              };
              secondaryBtn.style.display = "block";
              secondaryBtn.textContent = "🔄 手动重试当前页降级";
              secondaryBtn.onclick = () => runDowngrade(entry);
            } else {
              statusEl.textContent = `⚠️ 上次降级跳转后被 Google 重定向回扫码页（确认=${sess?.confirmSignal || "未确认"}；为防死循环已暂停自动跳转）。可点下方重试或重开 Cloud Shell Verify：`;
              actionBtn.disabled = false;
              actionBtn.style.color = "#b45309";
              actionBtn.textContent = "🔄 重新尝试一键降级";
              actionBtn.onclick = () => runDowngrade(entry);
              secondaryBtn.style.display = "block";
              secondaryBtn.textContent = "☁️ 重新打开 Cloud Shell Verify";
              secondaryBtn.onclick = () => {
                location.href = CLOUD_SHELL_AUTO_URL;
              };
            }
          } else if (entry.isThirdPartyOAuthEntry) {
            clearAutoCountdown();
            ensurePanelMounted("#1a73e8");
            diagBtn.style.display = "block";
            statusEl.textContent = "检测到反重力 (gemini-code-assist) 扫码页：该入口通常只给扫码/自拍，建议直接去 GCP 界面触发 6 位短信验证（实测通过后反重力即解锁）：";
            actionBtn.disabled = false;
            actionBtn.style.color = "#1a73e8";
            actionBtn.textContent = "☁️ 直接去 GCP 触发短信 Verify（推荐）";
            actionBtn.onclick = () => {
              location.href = CLOUD_SHELL_AUTO_URL;
            };
            secondaryBtn.style.display = "block";
            secondaryBtn.textContent = "⚡ 仍尝试降级当前二维码";
            secondaryBtn.onclick = () => runDowngrade(entry);
          } else {
            ensurePanelMounted("#1a73e8");
            diagBtn.style.display = "block";
            secondaryBtn.style.display = "block";
            secondaryBtn.textContent = "⏸ 取消自动";
            secondaryBtn.onclick = () => {
              clearAutoCountdown();
              safeSetSessionKey(AUTO_TRIED_QR_KEY, curLoopKey);
              secondaryBtn.style.display = "none";
              statusEl.textContent = "已暂停自动降级。可随时点击下方按钮手动注入 [3,null,4]：";
            };

            actionBtn.disabled = false;
            actionBtn.style.color = "#1a73e8";
            actionBtn.textContent = "⚡ 一键降级到短信选择框";
            actionBtn.onclick = () => runDowngrade(entry);

            // Safe single-shot auto countdown on GCP/first-party Verify QR pages
            let leftMs = 900;
            statusEl.textContent = "已检测到可降级 Verify 二维码，1 秒后自动注入 [3,null,4] 并转入短信页...";
            clearAutoCountdown();
            autoCountdownTimer = setInterval(() => {
              leftMs -= 300;
              if (leftMs <= 0) {
                clearAutoCountdown();
                if (!downgradeRunning && lastMode === "qr_upleveling" && safeGetSessionKey(AUTO_TRIED_QR_KEY) !== curLoopKey) {
                  runDowngrade(entry);
                }
              }
            }, 300);
          }
        } else {
          safeDisarmBackground();
          ensurePanelMounted("#b45309");
          secondaryBtn.style.display = "none";
          diagBtn.style.display = "none";
          statusEl.textContent = "⚠️ 当前为普通登录入口 (非 Cloud Shell / Verify 提升流程)：Google 服务端未对该入口开放短信降级，强行跳转输入手机号会必报「Something went wrong / Restart」。请先完成登录，再进 Cloud Console 触发 Verify 降级。";
          actionBtn.disabled = false;
          actionBtn.style.color = "#b45309";
          actionBtn.textContent = "☁️ 前往 Cloud Shell (需先登录)";
          actionBtn.onclick = () => {
            location.href = CLOUD_SHELL_AUTO_URL;
          };
        }
      }
      return;
    }

    if (isXdeviceActive) {
      clearAutoCountdown();
      const curUrlKey = path + location.search;
      if (rearmCheckedUrl !== curUrlKey) {
        rearmCheckedUrl = curUrlKey;
        try {
          const st = await sendRuntimeMessage({ action: "getTabStatus" });
          if (st && st.ok && !st.armed) {
            safeSetArmedFlag(true);
            await sendRuntimeMessage({ action: "armTab" });
          }
        } catch {
          // ignore arm retry error
        }
      }
      if (lastMode !== "armed_sms") {
        isMinimized = false;
        ensurePanelMounted("#047857");
        diagBtn.style.display = "block";
        statusEl.textContent = "✅ 已进入 iPad 全路径短信验证通道（正自动检测短信选项 / 手机号输入框）...";
        actionBtn.disabled = false;
        actionBtn.style.color = "#047857";
        actionBtn.textContent = "⚡ 一键勾选短信 (SMS) 并继续";
        actionBtn.onclick = clickSmsOptionAndNext;

        secondaryBtn.style.display = "block";
        secondaryBtn.textContent = "恢复桌面原生环境";
        secondaryBtn.onclick = () => {
          safeDisarmBackground();
          statusEl.textContent = "✅ 已撤防并恢复桌面原生环境";
        };
        lastMode = "armed_sms";
      }
      await checkLandingSelfHealOrAutoSelect();
      return;
    }

    clearAutoCountdown();
    removePanel();
  }

  function scheduleEvaluate() {
    if (evalScheduled) return;
    evalScheduled = true;
    setTimeout(() => {
      evalScheduled = false;
      void evaluatePageState();
    }, 150);
  }

  // Track Google Sign-In SPA route transitions without page reloads
  const origPushState = history.pushState;
  history.pushState = function (...args) {
    const ret = origPushState.apply(this, args);
    scheduleEvaluate();
    return ret;
  };
  const origReplaceState = history.replaceState;
  history.replaceState = function (...args) {
    const ret = origReplaceState.apply(this, args);
    scheduleEvaluate();
    return ret;
  };
  window.addEventListener("popstate", scheduleEvaluate);
  window.addEventListener("hashchange", scheduleEvaluate);

  // Periodic light re-evaluation for delayed QR / SMS DOM rendering inside challenge pages
  setInterval(() => {
    if (
      location.hostname === "accounts.google.com" ||
      location.hostname === "accounts.link.google" ||
      location.hostname === "console.cloud.google.com"
    ) {
      void evaluatePageState();
    }
  }, 1000);

  void evaluatePageState();
})();
