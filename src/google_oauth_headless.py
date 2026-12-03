"""Background Headless FP-Chromium + CDP automation & Loopback OAuth 2.0 service.

Ports AccountManager.Services.HeadlessOAuthAutomationService and OAuthLoopbackService:
- Headless CDP Google sign-in + OAuth consent (email/password/2FA/recovery/chooser/speedbump/scopes)
- Graceful fallback to visible isolated browser when manual QR/SMS/CAPTCHA needed
- Loopback PKCE S256 server on 127.0.0.1 with anti-cross-account email verification
- Headless Terms Region fetcher (https://policies.google.com/terms?hl=en)
- Honors Google's manual proxy opt-in (direct by default unless enabled in Settings or per-account)
"""

from __future__ import annotations

import asyncio
import base64
from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
from html import escape as html_escape
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import queue
import re
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
from typing import Any, Callable
import urllib.error
import urllib.parse
import urllib.request
import uuid

import websockets

from src.archive_import_service import is_unsupported_location_text
from src.browser_service import (
    is_profile_running,
    launch_isolated_browser,
    prepare_profile_dir,
)
from src.fingerprint_service import (
    ensure_or_generate_fingerprint,
    is_unsupported_antigravity_region,
)
from src.google_browser_kernels import (
    build_fingerprint_chromium_args,
    close_chromium_profile_and_wait,
    detect_fingerprint_chromium_path,
    is_effective_proxy_enabled_for_account,
    try_get_executable_major_version,
)
from src.google_reauth_planner import (
    CONTROL_TYPE_BUTTON,
    CONTROL_TYPE_CHECKBOX,
    CONTROL_TYPE_EDIT,
    CONTROL_TYPE_HYPERLINK,
    BrowserUiaPageSnapshot,
    GoogleOAuthAutoHistory,
    GoogleOAuthLoginAutomationPlanner,
    GoogleReauthPlanner,
    UiaNodeInfo,
)
from src.maintenance_service import (
    ANTIGRAVITY_CLIENT_ID,
    ANTIGRAVITY_CLIENT_SECRET,
    ANTIGRAVITY_DEFAULT_SCOPES,
    _build_urllib_opener,
    resolve_proxy_for_chromium_and_urllib,
)
from src.totp_service import get_current_and_next_code, normalize_secret

STEP_TIMEOUT_SEC = 95.0
GOOGLE_TERMS_URL = "https://policies.google.com/terms?hl=en"
GOOGLE_TERMS_LOGIN_URL = (
    "https://accounts.google.com/ServiceLogin?hl=en&continue=https%3A%2F%2Fpolicies.google.com%2Fterms%3Fhl%3Den"
)

_BUILD_DOM_SNAPSHOT_JS = r"""
(() => {
  try {
    const url = window.location ? String(window.location.href || '') : '';
    const title = document.title ? String(document.title) : '';
    const bodyText = document.body ? String(document.body.innerText || '') : '';
    const combinedText = (title ? title + '\n' : '') + bodyText;
    const vw = window.innerWidth || document.documentElement.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement.clientHeight || 900;
    let seq = 1;
    const stampId = (el) => {
      const existing = el.getAttribute('data-am-cdp-id');
      if (existing) return existing;
      const id = 'am_cdp_' + (seq++) + '_' + Math.random().toString(36).slice(2, 6);
      el.setAttribute('data-am-cdp-id', id);
      return id;
    };
    const isVisibleNode = (el, allowZeroOpacity) => {
      if (!el || el.nodeType !== 1) return false;
      if (el.closest('[aria-hidden="true"], [hidden], inert')) return false;
      const style = window.getComputedStyle(el);
      if (!style || style.display === 'none' || style.visibility === 'hidden') return false;
      if (!allowZeroOpacity && parseFloat(style.opacity || '1') <= 0.01) return false;
      const rect = el.getBoundingClientRect();
      return !!rect && rect.width >= 2 && rect.height >= 2;
    };
    const isOffscreenRect = (rect) => rect.bottom <= 2 || rect.top >= vh - 2 || rect.right <= 2 || rect.left >= vw - 2;
    const cleanText = (s) => (s && typeof s === 'string') ? s.replace(/\s+/g, ' ').trim() : '';
    const readReferencedLabel = (el) => {
      const labelledBy = el.getAttribute('aria-labelledby');
      if (labelledBy) {
        const chunks = [];
        for (const lid of labelledBy.split(/\s+/)) {
          const lEl = document.getElementById(lid);
          if (lEl) {
            const txt = cleanText(lEl.innerText || lEl.textContent || '');
            if (txt) chunks.push(txt);
          }
        }
        if (chunks.length > 0) return chunks.join(' ');
      }
      if (el.id) {
        try {
          const lbl = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
          if (lbl) {
            const txt = cleanText(lbl.innerText || lbl.textContent || '');
            if (txt) return txt;
          }
        } catch (_) {}
      }
      const parentLbl = el.closest('label');
      if (parentLbl) {
        const txt = cleanText(parentLbl.innerText || parentLbl.textContent || '');
        if (txt) return txt;
      }
      return '';
    };
    const readInputLabel = (el) => {
      const direct = cleanText(el.getAttribute('aria-label')) || readReferencedLabel(el) || cleanText(el.getAttribute('placeholder'));
      if (direct) return direct;
      const tag = (el.tagName || '').toLowerCase();
      const type = (el.getAttribute('type') || '').toLowerCase();
      const id = (el.id || '').toLowerCase();
      const rawName = (el.getAttribute('name') || '').toLowerCase();
      if (tag === 'input' && (type === 'email' || id === 'identifierid' || rawName === 'identifier')) return 'Email or phone';
      if (tag === 'input' && (id === 'totppin' || rawName === 'totppin')) return 'Enter code';
      return cleanText(el.getAttribute('name'));
    };
    const readButtonLabel = (el, isCheckbox) => {
      if (isCheckbox) {
        const direct = cleanText(el.getAttribute('aria-label')) || readReferencedLabel(el);
        if (direct) return direct;
        let p = el.parentElement;
        for (let depth = 0; depth < 2 && p; depth++, p = p.parentElement) {
          const pt = cleanText(p.innerText || p.textContent || '');
          if (pt && pt.length <= 200) return pt;
        }
        return 'Scope checkbox';
      }
      const tag = (el.tagName || '').toLowerCase();
      const text = cleanText(el.innerText || el.textContent || '');
      if (text) return text;
      const aria = cleanText(el.getAttribute('aria-label')) || readReferencedLabel(el);
      if (aria) return aria;
      if (tag === 'input') return cleanText(el.value);
      return '';
    };
    const inputs = [];
    const seenInputs = new Set();
    for (const el of document.querySelectorAll('input, textarea, [role="textbox"]')) {
      if (seenInputs.has(el)) continue;
      seenInputs.add(el);
      const tag = (el.tagName || '').toLowerCase();
      const type = (el.getAttribute('type') || 'text').toLowerCase();
      if (tag === 'input' && ['hidden', 'checkbox', 'radio', 'submit', 'button', 'reset', 'file', 'image'].includes(type)) continue;
      if (!isVisibleNode(el, false)) continue;
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
      const rect = el.getBoundingClientRect();
      inputs.push({
        id: stampId(el),
        name: readInputLabel(el),
        value: typeof el.value === 'string' ? el.value : cleanText(el.innerText || ''),
        isPassword: type === 'password',
        isEnabled: true,
        isOffscreen: isOffscreenRect(rect),
        left: rect.left, top: rect.top, width: rect.width, height: rect.height
      });
    }
    const buttons = [];
    const seenBtns = new Set();
    const btnSelector = 'button, input[type="button"], input[type="submit"], input[type="checkbox"], a[href], [role="button"], [role="link"], [role="checkbox"], [role="option"], [role="listitem"], [data-identifier], [data-challengetype], [data-accountid]';
    for (const el of document.querySelectorAll(btnSelector)) {
      if (seenBtns.has(el)) continue;
      seenBtns.add(el);
      const tag = (el.tagName || '').toLowerCase();
      const type = (el.getAttribute('type') || '').toLowerCase();
      const role = (el.getAttribute('role') || '').toLowerCase();
      const isCheckbox = (tag === 'input' && type === 'checkbox') || role === 'checkbox';
      if (tag === 'input' && type === 'checkbox' && el.closest('[role="checkbox"]')) continue;
      if (role === 'listitem' && el.querySelector('[role="link"], [role="button"], button, a[href], [data-identifier], [data-challengetype]')) continue;
      if (!isVisibleNode(el, isCheckbox)) continue;
      let isChecked = null;
      if (isCheckbox) {
        if (tag === 'input' && type === 'checkbox') isChecked = !!el.checked;
        else {
          const ac = (el.getAttribute('aria-checked') || '').toLowerCase();
          if (ac === 'true') isChecked = true;
          else if (ac === 'false' || ac === 'mixed') isChecked = false;
          else { const nested = el.querySelector('input[type="checkbox"]'); isChecked = nested ? !!nested.checked : false; }
        }
      }
      const label = readButtonLabel(el, isCheckbox);
      if (!label) continue;
      const rect = el.getBoundingClientRect();
      const disabled = !!el.disabled || el.getAttribute('aria-disabled') === 'true';
      buttons.push({
        id: stampId(el),
        controlTypeId: isCheckbox ? 50002 : (tag === 'a' || role === 'link' ? 50005 : 50000),
        name: label,
        isChecked: isChecked,
        isEnabled: !disabled,
        isOffscreen: isOffscreenRect(rect),
        left: rect.left, top: rect.top, width: rect.width, height: rect.height
      });
    }
    return JSON.stringify({ url, title, text: combinedText, inputs, buttons });
  } catch (_) {
    return JSON.stringify({ url: String(window.location?.href || ''), title: '', text: '', inputs: [], buttons: [] });
  }
})()
"""

_BUILD_TERMS_REGION_PROBE_JS = r"""
(() => {
  try {
    const url = window.location ? String(window.location.href || '') : '';
    const title = document.title ? String(document.title) : '';
    const bodyText = document.body ? String(document.body.innerText || '') : '';
    const clean = (s) => (s && typeof s === 'string') ? s.replace(/[\u200B\uFEFF]/g, '').replace(/\s+/g, ' ').trim() : '';
    const isTermsPage = /policies\.google\.com\/terms/i.test(url);
    const isBrowserError = /^(?:chrome-error|edge-error):\/\//i.test(url) || /\bERR_(?:PROXY_CONNECTION_FAILED|TUNNEL_CONNECTION_FAILED|CONNECTION_REFUSED|CONNECTION_TIMED_OUT|CONNECTION_RESET|NAME_NOT_RESOLVED|INTERNET_DISCONNECTED|SOCKS_CONNECTION_FAILED)\b/i.test(bodyText);
    const isVisibleEl = (el) => {
      if (!el || el.nodeType !== 1) return false;
      const style = window.getComputedStyle(el);
      if (!style || style.display === 'none' || style.visibility === 'hidden') return false;
      const rect = el.getBoundingClientRect();
      return !!rect && rect.width > 2 && rect.height > 2;
    };
    let hasHeaderSignIn = false, serviceLoginHref = '';
    for (const a of document.querySelectorAll('#gb a[href*="ServiceLogin"], header a[href*="ServiceLogin"], #gb a[aria-label="Sign in"], header a[aria-label="Sign in"], #gb a[aria-label="登录"], header a[aria-label="登录"], a[href*="ServiceLogin"][target="_top"]')) {
      if (!isVisibleEl(a)) continue;
      const href = a.getAttribute('href') || a.href || '';
      if (href && !serviceLoginHref) serviceLoginHref = href;
      hasHeaderSignIn = true; break;
    }
    let hasSignedInAvatar = false, signedInEmail = '';
    for (const node of document.querySelectorAll('a[href*="SignOutOptions"], a[href*="accounts.google.com/SignOut"], img[src*="googleusercontent.com/a/"], #gb img[src*="googleusercontent.com"], #gb a[aria-label*="@"], header a[aria-label*="@"], #gb a[aria-label*="Google Account"], #gb a[aria-label*="Google 账号"], #gb a[aria-label*="Google 帐号"], #gb iframe[src*="ogs.google.com"]')) {
      if (!isVisibleEl(node)) continue;
      hasSignedInAvatar = true;
      const labelText = (node.getAttribute('aria-label') || '') + ' ' + (node.getAttribute('title') || '');
      const em = labelText.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
      if (em && em[0]) { signedInEmail = em[0].toLowerCase(); break; }
    }
    let country = '';
    if (isTermsPage) {
      const anchor = document.querySelector('a[data-name="country-version"], a[href*="#footnote-country-version"]');
      if (anchor && anchor.parentElement) {
        const parentText = clean(anchor.parentElement.innerText || anchor.parentElement.textContent || '');
        const anchorText = clean(anchor.innerText || anchor.textContent || '');
        let after = (anchorText && parentText.toLowerCase().startsWith(anchorText.toLowerCase())) ? parentText.slice(anchorText.length) : parentText.replace(/^[^:：]+[:：]/, '');
        after = after.replace(/^[:：\s\u200B\uFEFF]+/, '').split(/[\r\n]/)[0].replace(/[\s\u200B\uFEFF]+$/, '').replace(/[.。,，]+$/, '').trim();
        if (after && after.length <= 64 && !/^https?:\/\//i.test(after)) country = after;
      }
      if (!country) {
        const cm = bodyText.match(/(?:Country\s+version|国家(?:\/|或)?地区版本|國家(?:\/|或)?地區版本|国別バージョン|국가\s*버전|Länderversion|Version\s+du\s+pays|Versión\s+del\s+país|Страна)\s*[:：][ \t]*(?:\r?\n[ \t]*)?([^\r\n]+)/i);
        if (cm && cm[1]) {
          const cand = cm[1].replace(/[\u200B\uFEFF]/g, '').trim().replace(/\s{2,}.*$/, '').replace(/[.。,，]+$/, '').trim();
          if (cand && cand.length <= 64 && !/^https?:\/\//i.test(cand)) country = cand;
        }
      }
    }
    return JSON.stringify({ url, title, isTermsPage, country, bodyText: isTermsPage && !country ? bodyText.slice(0, 6000) : '', hasSignedInAvatar, hasHeaderSignIn, serviceLoginHref, signedInEmail, bodyLength: bodyText.length, isBrowserError });
  } catch (_) {
    return JSON.stringify({ url: String(window.location?.href || ''), title: '', isTermsPage: false, country: '', bodyText: '', hasSignedInAvatar: false, hasHeaderSignIn: false, serviceLoginHref: '', signedInEmail: '', bodyLength: 0, isBrowserError: false });
  }
})()
"""


_COUNTRIES_RE = re.compile(
    r"(?:Country\s+version|国家(?:\/|或)?地区版本|國家(?:\/|或)?地區版本|国別バージョン|국가\s*버전|Länderversion|Version\s+du\s+pays|Versión\s+del\s+país|Страна)\s*[:：][ \t]*(?:\r?\n[ \t]*)?([^\r\n]+)",
    re.IGNORECASE,
)


def extract_google_terms_country(terms_text: str | None) -> str:
    if not terms_text or not str(terms_text).strip():
        return ""
    m = _COUNTRIES_RE.search(str(terms_text))
    if not m:
        return ""
    raw = m.group(1).replace("\u200b", "").replace("\ufeff", "").strip()
    raw = re.sub(r"\s{2,}.*$", "", raw).strip().rstrip(".。,，")
    if not raw or len(raw) > 64 or "http://" in raw.lower() or "https://" in raw.lower():
        return ""
    return raw


def build_headless_snapshot_from_dom_json(
    raw_json: str | None, fallback_url: str = ""
) -> BrowserUiaPageSnapshot:
    if not raw_json or not raw_json.strip():
        return BrowserUiaPageSnapshot(address_bar_url=fallback_url or "")
    try:
        dto = json.loads(raw_json)
        if not isinstance(dto, dict):
            return BrowserUiaPageSnapshot(address_bar_url=fallback_url or "")
        url = str(dto.get("url") or "").strip() or (fallback_url or "")
        inputs: list[UiaNodeInfo] = []
        for idx, inp in enumerate(dto.get("inputs") or []):
            nid = str((inp or {}).get("id") or "").strip()
            if not nid:
                continue
            inputs.append(
                UiaNodeInfo(
                    control_type_id=CONTROL_TYPE_EDIT,
                    name=str(inp.get("name") or ""),
                    automation_id=nid,
                    value=str(inp.get("value") or ""),
                    is_password=bool(inp.get("isPassword")),
                    is_enabled=bool(inp.get("isEnabled", True)),
                    is_offscreen=bool(inp.get("isOffscreen")),
                    rect=(
                        round(float(inp.get("left") or 0)),
                        round(float(inp.get("top") or 0)),
                        max(1, round(float(inp.get("width") or 1))),
                        max(1, round(float(inp.get("height") or 1))),
                    ),
                    order_index=len(inputs),
                )
            )
        buttons: list[UiaNodeInfo] = []
        for btn in dto.get("buttons") or []:
            bid = str((btn or {}).get("id") or "").strip()
            if not bid:
                continue
            ct = int(btn.get("controlTypeId") or CONTROL_TYPE_BUTTON)
            buttons.append(
                UiaNodeInfo(
                    control_type_id=ct,
                    name=str(btn.get("name") or ""),
                    automation_id=bid,
                    is_enabled=bool(btn.get("isEnabled", True)),
                    is_offscreen=bool(btn.get("isOffscreen")),
                    rect=(
                        round(float(btn.get("left") or 0)),
                        round(float(btn.get("top") or 0)),
                        max(1, round(float(btn.get("width") or 1))),
                        max(1, round(float(btn.get("height") or 1))),
                    ),
                    order_index=len(buttons),
                    is_checked=btn.get("isChecked"),
                )
            )
        return BrowserUiaPageSnapshot(
            window_title=str(dto.get("title") or ""),
            address_bar_url=url,
            has_document_tree=True,
            combined_document_text=str(dto.get("text") or ""),
            buttons=buttons,
            inputs=inputs,
        )
    except Exception:
        return BrowserUiaPageSnapshot(address_bar_url=fallback_url or "")


def are_comparable_google_emails_equal(left: str | None, right: str | None) -> bool:
    l = (left or "").strip().lower()
    r = (right or "").strip().lower()
    if not l or not r:
        return True
    if l == r:
        return True
    if "@" not in l or "@" not in r:
        return False
    lu, ld = l.split("@", 1)
    ru, rd = r.split("@", 1)
    if ld in ("gmail.com", "googlemail.com") and rd in ("gmail.com", "googlemail.com"):
        return lu.replace(".", "") == ru.replace(".", "")
    return False


def try_extract_email_from_id_token(id_token: str | None) -> str:
    if not id_token or "." not in id_token:
        return ""
    try:
        parts = id_token.split(".")
        if len(parts) < 2:
            return ""
        b64 = parts[1].replace("-", "+").replace("_", "/")
        b64 += "=" * ((4 - len(b64) % 4) % 4)
        payload = json.loads(base64.b64decode(b64).decode("utf-8"))
        return str((payload or {}).get("email") or "").strip().lower()
    except Exception:
        return ""


@dataclass
class _ActiveSession:
    session_id: str
    account_id: int
    cancel_event: threading.Event
    abort_reason: str = ""
    server: ThreadingHTTPServer | None = None


_SESSION_LOCK = threading.RLock()
_ACTIVE_OAUTH_SESSIONS: dict[str, _ActiveSession] = {}
_ACTIVE_REGION_SESSIONS: dict[str, _ActiveSession] = {}


def cancel_active_oauth(account_id: int | None = None, reason: str = "已手动中断 OAuth 授权等待。") -> int:
    count = 0
    with _SESSION_LOCK:
        for sid in list(_ACTIVE_OAUTH_SESSIONS.keys()):
            sess = _ACTIVE_OAUTH_SESSIONS.get(sid)
            if sess is None:
                continue
            if account_id is None or account_id <= 0 or sess.account_id == account_id:
                _ACTIVE_OAUTH_SESSIONS.pop(sid, None)
                sess.abort_reason = reason
                sess.cancel_event.set()
                if sess.server is not None:
                    try:
                        sess.server.shutdown()
                    except Exception:
                        pass
                count += 1
    return count


def cancel_active_region_fetch(account_id: int | None = None, reason: str = "已手动中断地区获取。") -> int:
    count = 0
    with _SESSION_LOCK:
        for sid in list(_ACTIVE_REGION_SESSIONS.keys()):
            sess = _ACTIVE_REGION_SESSIONS.get(sid)
            if sess is None:
                continue
            if account_id is None or account_id <= 0 or sess.account_id == account_id:
                _ACTIVE_REGION_SESSIONS.pop(sid, None)
                sess.abort_reason = reason
                sess.cancel_event.set()
                count += 1
    return count


def _get_free_loopback_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _base64url_no_pad(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _detect_missing_credential(
    snap: BrowserUiaPageSnapshot, url: str, text: str, has_email: bool, has_pwd: bool, has_2fa: bool, has_rec: bool
) -> str:
    if not has_pwd and GoogleReauthPlanner.find_password_input(snap.inputs) is not None:
        return "账号未保存登录密码，无法继续后台自动登录"
    if not has_2fa and GoogleReauthPlanner.find_totp_input(snap.inputs, url, text, False) is not None:
        return "账号需要 2FA 验证码但未保存 2FA 密钥，无法继续后台自动登录"
    if not has_rec and GoogleReauthPlanner.find_recovery_email_input(snap.inputs, url, text) is not None:
        return "账号需要辅助邮箱验证但未保存辅助邮箱，无法继续后台自动登录"
    if not has_email and GoogleReauthPlanner.find_email_input(snap.inputs) is not None:
        return "账号未保存登录邮箱，无法继续后台自动登录"
    return ""


class _CdpClient:
    """Minimal asyncio CDP JSON-RPC client over websockets."""

    def __init__(self, ws: Any) -> None:
        self.ws = ws
        self._msg_id = 10

    async def call(self, method: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        self._msg_id += 1
        mid = self._msg_id
        payload = {"id": mid, "method": method}
        if params is not None:
            payload["params"] = params
        await self.ws.send(json.dumps(payload))
        deadline = time.monotonic() + 12.0
        while time.monotonic() < deadline:
            raw = await asyncio.wait_for(self.ws.recv(), timeout=12.0)
            msg = json.loads(raw)
            if msg.get("id") == mid:
                if "error" in msg:
                    raise RuntimeError(str(msg["error"]))
                return msg.get("result") or {}
        raise TimeoutError(f"CDP timeout on {method}")

    async def eval_str(self, expr: str) -> str:
        res = await self.call(
            "Runtime.evaluate",
            {"expression": expr, "returnByValue": True, "awaitPromise": False},
        )
        val = ((res.get("result") or {}).get("value"))
        if val is None:
            return ""
        return val if isinstance(val, str) else json.dumps(val)

    async def prepare_center(self, node_id: str) -> tuple[bool, float, float]:
        js = f"""
        (() => {{
          const el = document.querySelector('[data-am-cdp-id="{node_id}"]');
          if (!el) return JSON.stringify({{ok:false,x:0,y:0}});
          try {{ el.scrollIntoView({{ block: 'center', inline: 'center', behavior: 'instant' }}); }} catch (_) {{}}
          const r = el.getBoundingClientRect();
          if (!r || r.width < 1 || r.height < 1) return JSON.stringify({{ok:false,x:0,y:0}});
          return JSON.stringify({{ok:true, x:r.left + r.width/2, y:r.top + r.height/2}});
        }})()
        """
        raw = await self.eval_str(js)
        try:
            d = json.loads(raw)
            return bool(d.get("ok")), float(d.get("x") or 0), float(d.get("y") or 0)
        except Exception:
            return False, 0.0, 0.0

    async def click_xy(self, x: float, y: float) -> None:
        await self.call("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": x, "y": y, "button": "none"})
        await asyncio.sleep(0.05)
        await self.call("Input.dispatchMouseEvent", {"type": "mousePressed", "x": x, "y": y, "button": "left", "clickCount": 1})
        await asyncio.sleep(0.04)
        await self.call("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": x, "y": y, "button": "left", "clickCount": 1})

    async def click_node(self, node: UiaNodeInfo) -> bool:
        ok, x, y = await self.prepare_center(node.automation_id)
        if not ok:
            return False
        await self.click_xy(x, y)
        return True

    async def fill_and_submit(
        self, target: UiaNodeInfo, text_value: str, submit_btn: UiaNodeInfo | None
    ) -> bool:
        ok, x, y = await self.prepare_center(target.automation_id)
        if not ok:
            return False
        await self.click_xy(x, y)
        await asyncio.sleep(0.12)
        await self.eval_str(
            f"""(() => {{
                const el = document.querySelector('[data-am-cdp-id="{target.automation_id}"]');
                if (el) {{ try {{ el.focus(); }} catch(_){{}} }}
                return 'ok';
            }})()"""
        )
        # Select all & BackSpace
        await self.call("Input.dispatchKeyEvent", {"type": "rawKeyDown", "modifiers": 2, "windowsVirtualKeyCode": 65, "key": "a", "code": "KeyA"})
        await self.call("Input.dispatchKeyEvent", {"type": "keyUp", "modifiers": 2, "windowsVirtualKeyCode": 65, "key": "a", "code": "KeyA"})
        await self.call("Input.dispatchKeyEvent", {"type": "rawKeyDown", "windowsVirtualKeyCode": 8, "key": "Backspace", "code": "Backspace"})
        await self.call("Input.dispatchKeyEvent", {"type": "keyUp", "windowsVirtualKeyCode": 8, "key": "Backspace", "code": "Backspace"})
        await asyncio.sleep(0.06)
        await self.call("Input.insertText", {"text": text_value})
        await asyncio.sleep(0.18)
        if submit_btn is not None:
            sok, sx, sy = await self.prepare_center(submit_btn.automation_id)
            if sok:
                await self.click_xy(sx, sy)
                return True
        await self.call("Input.dispatchKeyEvent", {"type": "rawKeyDown", "windowsVirtualKeyCode": 13, "key": "Enter", "code": "Enter"})
        await self.call("Input.dispatchKeyEvent", {"type": "keyUp", "windowsVirtualKeyCode": 13, "key": "Enter", "code": "Enter"})
        return True

    async def scroll_down(self) -> None:
        await self.call(
            "Input.dispatchMouseEvent",
            {"type": "mouseWheel", "x": 640, "y": 480, "deltaX": 0, "deltaY": 640},
        )


def _prepare_headless_context(
    db: Any,
    account: dict[str, Any],
    settings: dict[str, Any],
    temp_prefix: str,
    locked_no_cred_msg: str,
) -> dict[str, Any]:
    data_dir = Path(getattr(db, "data_dir", db.db_path.parent))
    fp_exe = detect_fingerprint_chromium_path(settings.get("customBrowserPath"), data_dir)
    if not fp_exe or not Path(fp_exe).is_file():
        return {
            "ok": False,
            "outcome": "MissingHeadlessKernel",
            "fallback_visible": True,
            "login_required": False,
            "status_msg": "未检测到 FP-Chromium 无头内核，需要可见窗口完成授权",
            "error_msg": "未检测到 FP-Chromium 内核，无法在后台静默执行登录，请在「设置 -> 独立浏览器」部署 FP-Chromium。",
        }

    eff_proxy = (
        str(account.get("browserProxy") or "").strip()
        if is_effective_proxy_enabled_for_account(account, settings)
        else ""
    )
    chromium_proxy_arg = ""
    if eff_proxy:
        resolved = resolve_proxy_for_chromium_and_urllib(eff_proxy)
        chromium_proxy_arg = str(resolved.get("chromium_proxy") or "").strip()

    has_email = bool(str(account.get("email") or "").strip())
    has_pwd = bool(str(account.get("password") or "").strip())
    acc_id = int(account["id"])
    locked = is_profile_running(data_dir, acc_id)
    using_temp = False
    prof_dir = data_dir / "browsers" / f"acc_{acc_id}"
    if locked:
        if not has_email or not has_pwd:
            return {
                "ok": False,
                "outcome": "ProfileLockedNoCredentials",
                "fallback_visible": True,
                "login_required": True,
                "status_msg": "该账号可见浏览器正在运行且未保存完整密码，无法后台独立登录",
                "error_msg": locked_no_cred_msg,
            }
        using_temp = True
        prof_dir = Path(tempfile.gettempdir()) / f"{temp_prefix}_{acc_id}_{uuid.uuid4().hex[:12]}"
        prof_dir.mkdir(parents=True, exist_ok=True)

    fp_dto = ensure_or_generate_fingerprint(account)
    eff_lang = str(account.get("browserLang") or fp_dto.get("locale") or settings.get("defaultBrowserLang") or "en-US").strip()
    if eff_lang.lower() in ("", "default", "match_region"):
        eff_lang = str(fp_dto.get("locale") or "en-US")
    if not using_temp:
        prepare_profile_dir(
            data_dir,
            {
                "id": acc_id,
                "account_type": "Google",
                "account": account.get("email", ""),
                "reg_region": account.get("region", ""),
                "fp_config": {"proxy": eff_proxy, "browser_lang": eff_lang, "locale": eff_lang},
            },
            pure_native=True,
            settings=settings,
        )

    port_file = prof_dir / "DevToolsActivePort"
    try:
        port_file.unlink(missing_ok=True)
    except OSError:
        pass

    return {
        "ok": True,
        "data_dir": str(data_dir),
        "fp_exe": fp_exe,
        "fp": fp_dto,
        "lang": eff_lang,
        "major_ver": try_get_executable_major_version(fp_exe),
        "proxy_arg": chromium_proxy_arg,
        "using_temp": using_temp,
        "profile_dir": prof_dir,
        "port_file": port_file,
    }


def _build_headless_args(ctx: dict[str, Any], start_url: str) -> list[str]:
    args = [
        ctx["fp_exe"],
        f"--user-data-dir={ctx['profile_dir']}",
        "--headless=new",
        "--remote-debugging-port=0",
        "--remote-allow-origins=*",
        "--window-size=1280,900",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-sync",
        "--disable-background-mode",
        "--disable-backgrounding-occluded-windows",
        "--disable-renderer-backgrounding",
        "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
    ]
    args.extend(build_fingerprint_chromium_args(ctx["fp"], ctx["major_ver"]))
    if ctx["lang"]:
        args.append(f"--lang={ctx['lang']}")
    if ctx["proxy_arg"]:
        args.append(f"--proxy-server={ctx['proxy_arg']}")
        args.append("--proxy-bypass-list=<-loopback>;localhost;127.0.0.1;[::1]")
    if start_url:
        args.append(start_url)
    return args


async def _launch_headless_and_connect(
    ctx: dict[str, Any], start_url: str, cancel_ev: threading.Event
) -> tuple[subprocess.Popen, Any]:
    env = os.environ.copy()
    tz = str(ctx["fp"].get("timezone") or "").strip()
    if ctx["fp"].get("enabled") and tz:
        env["TZ"] = tz

    creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0) if sys.platform == "win32" else 0
    proc = subprocess.Popen(
        _build_headless_args(ctx, start_url),
        cwd=str(Path(ctx["fp_exe"]).parent),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        env=env,
        creationflags=creation_flags,
    )

    cdp_port = 0
    for _ in range(45):
        if cancel_ev.is_set() or proc.poll() is not None:
            break
        pf: Path = ctx["port_file"]
        if pf.is_file():
            try:
                first_line = pf.read_text(encoding="utf-8", errors="ignore").splitlines()[0].strip()
                if first_line.isdigit() and int(first_line) > 0:
                    cdp_port = int(first_line)
                    break
            except Exception:
                pass
        await asyncio.sleep(0.18)

    if cdp_port <= 0:
        raise RuntimeError("等待后台无头浏览器调试端口超时。")

    ws_url = ""
    for _ in range(20):
        if cancel_ev.is_set():
            break
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{cdp_port}/json/list", timeout=3.0) as resp:
                targets = json.loads(resp.read().decode("utf-8"))
                for t in targets:
                    if str(t.get("type") or "").lower() == "page" and t.get("webSocketDebuggerUrl"):
                        ws_url = str(t["webSocketDebuggerUrl"])
                        break
            if ws_url:
                break
        except Exception:
            pass
        await asyncio.sleep(0.2)

    if not ws_url:
        raise RuntimeError("后台无头浏览器未暴露页面调试目标。")

    ws = await websockets.connect(ws_url, max_size=16 * 1024 * 1024)
    cdp = _CdpClient(ws)
    await cdp.call("Page.enable")
    await cdp.call("Runtime.enable")
    return proc, (ws, cdp)


async def _cleanup_headless(
    ws: Any | None, proc: subprocess.Popen | None, ctx: dict[str, Any]
) -> None:
    if ws is not None:
        try:
            await ws.close()
        except Exception:
            pass
    if proc is not None and proc.poll() is None:
        try:
            proc.terminate()
            proc.wait(timeout=2.5)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass
    if ctx.get("using_temp"):
        shutil.rmtree(ctx["profile_dir"], ignore_errors=True)
    else:
        try:
            ctx["port_file"].unlink(missing_ok=True)
        except OSError:
            pass


async def _execute_sign_in_step(
    cdp: _CdpClient,
    decision: Any,
    account: dict[str, Any],
    totp_offset: int,
    utc_now: datetime,
    history: GoogleOAuthAutoHistory,
) -> tuple[bool, float]:
    act = decision.action
    if act == "FillEmail" and decision.target_node is not None:
        if await cdp.fill_and_submit(decision.target_node, str(account["email"]).strip(), decision.submit_button):
            history.reauth.email_attempts += 1
            history.reauth.last_email_attempt_utc = utc_now
        return True, 0.85
    if act == "FillPassword" and decision.target_node is not None:
        if await cdp.fill_and_submit(decision.target_node, str(account.get("password") or ""), decision.submit_button):
            history.reauth.password_attempts += 1
            history.reauth.last_password_attempt_utc = utc_now
        return True, 0.95
    if act == "FillTotp" and decision.target_node is not None:
        cur, nxt, rem, _ = get_current_and_next_code(account.get("twoFaSecret"), totp_offset)
        code = cur
        if rem <= 2 and nxt:
            await asyncio.sleep(rem + 1)
            code, _, _, _ = get_current_and_next_code(account.get("twoFaSecret"), totp_offset)
        if code and await cdp.fill_and_submit(decision.target_node, code, decision.submit_button):
            history.reauth.totp_attempts += 1
            history.reauth.last_totp_attempt_utc = utc_now
        return True, 0.95
    if act == "FillRecoveryEmail" and decision.target_node is not None:
        if await cdp.fill_and_submit(
            decision.target_node, str(account.get("recoveryEmail") or "").strip(), decision.submit_button
        ):
            history.reauth.recovery_email_attempts += 1
            history.reauth.last_recovery_email_attempt_utc = utc_now
        return True, 0.9
    if act == "ClickChallengeOption" and decision.target_node is not None:
        if await cdp.click_node(decision.target_node):
            history.reauth.challenge_option_clicks += 1
            history.reauth.last_challenge_option_click_utc = utc_now
        return True, 0.85
    if act == "ClickSpeedbumpDismiss" and decision.target_node is not None:
        if await cdp.click_node(decision.target_node):
            history.speedbump_clicks += 1
            history.last_speedbump_click_utc = utc_now
        return True, 0.85
    return False, 0.0


def _run_headless_oauth_sync(
    db: Any,
    account: dict[str, Any],
    settings: dict[str, Any],
    auth_url: str,
    totp_offset: int,
    on_status: Callable[[str, bool], None] | None,
    cancel_ev: threading.Event,
) -> dict[str, Any]:
    ctx = _prepare_headless_context(
        db,
        account,
        settings,
        "am_headless_oauth",
        "当前账号可见浏览器已在运行且账号未保存完整邮箱/密码，请关闭可见窗口或在其窗口中直接完成授权。",
    )
    if not ctx["ok"]:
        return ctx

    has_email = bool(str(account.get("email") or "").strip())
    has_pwd = bool(str(account.get("password") or "").strip())
    has_2fa = bool(normalize_secret(account.get("twoFaSecret") or ""))
    has_rec = bool(str(account.get("recoveryEmail") or "").strip())

    async def _driver() -> dict[str, Any]:
        proc = None
        ws = None
        deadline = time.monotonic() + STEP_TIMEOUT_SEC
        try:
            if on_status:
                on_status("🕶 正在后台静默启动无头 FP-Chromium（不控制鼠标）...", False)
            proc, (ws, cdp) = await _launch_headless_and_connect(ctx, auth_url, cancel_ev)
            history = GoogleOAuthAutoHistory()
            last_status = ""
            manual_polls = 0
            missing_polls = 0

            while not cancel_ev.is_set() and time.monotonic() < deadline:
                if proc.poll() is not None:
                    return {"ok": False, "outcome": "TimeoutOrFailed", "error_msg": "后台无头浏览器进程在授权完成前关闭。"}
                snap_json = await cdp.eval_str(_BUILD_DOM_SNAPSHOT_JS)
                snap = build_headless_snapshot_from_dom_json(snap_json)
                if GoogleOAuthLoginAutomationPlanner.is_loopback_oauth_callback_url(snap.address_bar_url):
                    if on_status:
                        on_status("✓ 后台无头浏览器已到达 OAuth 回调，正在换取 RT...", False)
                    await asyncio.sleep(1.0)
                    return {"ok": True, "outcome": "Succeeded"}

                utc_now = datetime.now(timezone.utc)
                dec = GoogleOAuthLoginAutomationPlanner.decide_next_action(
                    snap, has_email, has_pwd, has_2fa, has_rec, True, history, utc_now, target_email=account["email"]
                )
                if dec.action == "WaitingForPage" and snap.has_document_tree:
                    miss = _detect_missing_credential(snap, snap.address_bar_url, snap.combined_document_text, has_email, has_pwd, has_2fa, has_rec)
                    if miss:
                        missing_polls += 1
                        if missing_polls >= 2:
                            return {"ok": False, "outcome": "MissingCredentials", "error_msg": miss}
                        await asyncio.sleep(0.4)
                        continue
                missing_polls = 0

                if dec.status_message and dec.status_message != last_status:
                    last_status = dec.status_message
                    if on_status:
                        on_status(dec.status_message, dec.action in ("NeedsManualVerification", "OAuthErrorBlocked", "TerminalLoginError"))

                if dec.action == "OAuthErrorBlocked":
                    return {"ok": False, "outcome": "OAuthErrorBlocked", "fallback_visible": True, "error_msg": dec.status_message}
                if dec.action == "TerminalLoginError":
                    return {"ok": False, "outcome": "TerminalError", "fallback_visible": "可见窗口" in dec.status_message, "error_msg": dec.status_message}
                if dec.action == "NeedsManualVerification":
                    manual_polls += 1
                    if manual_polls >= 2:
                        return {"ok": False, "outcome": "NeedsManualVerification", "fallback_visible": True, "error_msg": dec.status_message}
                    await asyncio.sleep(0.45)
                    continue
                manual_polls = 0

                handled, delay = await _execute_sign_in_step(cdp, dec, account, totp_offset, utc_now, history)
                if handled:
                    await asyncio.sleep(delay)
                    continue
                if dec.action == "ClickOAuthCheckBox" and dec.target_node is not None:
                    if await cdp.click_node(dec.target_node):
                        history.consent_check_clicks += 1
                        history.last_consent_check_click_utc = utc_now
                    await asyncio.sleep(0.55)
                    continue
                if dec.action == "ClickOAuthContinueOrAllow" and dec.target_node is not None:
                    if await cdp.click_node(dec.target_node):
                        history.consent_approve_clicks += 1
                        history.last_consent_approve_click_utc = utc_now
                    await asyncio.sleep(1.1)
                    continue
                if dec.action == "ScrollDownForConsent":
                    await cdp.scroll_down()
                    history.scroll_down_count += 1
                    history.last_scroll_down_utc = utc_now
                    await asyncio.sleep(0.6)
                    continue

                await asyncio.sleep(0.5)

            if cancel_ev.is_set():
                return {"ok": False, "outcome": "Canceled", "error_msg": "已取消后台 OAuth 获取。"}
            return {"ok": False, "outcome": "TimeoutOrFailed", "fallback_visible": True, "error_msg": "后台自动 OAuth 超时。"}
        finally:
            await _cleanup_headless(ws, proc, ctx)

    return asyncio.run(_driver())


def start_built_in_oauth(
    db: Any,
    req: dict[str, Any],
    on_status_event: Callable[[dict[str, Any]], None] | None = None,
    gcp_coordinator: Any = None,
    launch_browser_fn: Callable[[int, str], dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Run full PKCE S256 Loopback OAuth with optional background Headless Auto-Login."""
    account_id = int((req or {}).get("accountId") or 0)
    acc = db.get_account_dto(account_id)
    if acc is None:
        return {"success": False, "errorMessage": "账号不存在。", "rawTokenJson": ""}

    settings = db.get_app_settings_dto()
    client_id = str(req.get("clientId") or settings.get("oauthClientId") or ANTIGRAVITY_CLIENT_ID).strip()
    client_secret = str(req.get("clientSecret") or settings.get("oauthClientSecret") or "").strip()
    raw_scopes = str(req.get("scopes") or settings.get("oauthScopes") or "").strip()
    if client_id == ANTIGRAVITY_CLIENT_ID:
        if not client_secret:
            client_secret = ANTIGRAVITY_CLIENT_SECRET
        if not raw_scopes or raw_scopes == "openid email profile":
            raw_scopes = ANTIGRAVITY_DEFAULT_SCOPES
    scopes = raw_scopes or "openid email profile"
    auto_login = bool(req.get("autoLogin", True))
    close_on_ok = bool(req.get("closeBrowserOnSuccess", False))
    preempt = bool(req.get("preemptOtherSessions", True))
    totp_offset = int(settings.get("totpOffsetSeconds") or 0)

    def emit(msg: str, warn: bool = False) -> None:
        if callable(on_status_event):
            on_status_event({"accountId": account_id, "email": acc["email"], "message": msg, "isWarning": warn})

    if preempt:
        cancel_active_oauth(None, "已切换新的 OAuth 授权请求，上一等待已自动中止。")
    else:
        cancel_active_oauth(account_id, "已重新发起当前账号的 OAuth 授权请求。")

    port = _get_free_loopback_port()
    redirect_uri = f"http://127.0.0.1:{port}/oauth2callback"
    state = _base64url_no_pad(secrets.token_bytes(16))
    verifier = _base64url_no_pad(secrets.token_bytes(32))
    challenge = _base64url_no_pad(hashlib.sha256(verifier.encode("ascii")).digest())

    oauth_lang = str(acc.get("browserLang") or (acc.get("fingerprint") or {}).get("locale") or "en-US")
    if oauth_lang.lower() in ("default", "match_region", ""):
        oauth_lang = "en-US"

    auth_url = (
        "https://accounts.google.com/o/oauth2/v2/auth?"
        + urllib.parse.urlencode(
            {
                "client_id": client_id,
                "redirect_uri": redirect_uri,
                "response_type": "code",
                "scope": scopes,
                "access_type": "offline",
                "prompt": "consent",
                "login_hint": acc["email"],
                "hl": oauth_lang,
                "state": state,
                "code_challenge": challenge,
                "code_challenge_method": "S256",
            }
        )
    )

    cb_queue: queue.Queue[dict[str, str]] = queue.Queue(maxsize=1)

    class _CbHandler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:
            return

        def do_GET(self) -> None:
            parsed = urllib.parse.urlsplit(self.path)
            if parsed.path != "/oauth2callback":
                self.send_response(404)
                self.end_headers()
                return
            qs = {k: v[0] for k, v in urllib.parse.parse_qs(parsed.query).items()}
            try:
                cb_queue.put_nowait(qs)
            except queue.Full:
                pass
            err = qs.get("error") or ""
            ok_html = not err and bool(qs.get("code"))
            title = "OAuth 授权完成" if ok_html else "OAuth 授权失败"
            color = "#10b981" if ok_html else "#f43f5e"
            msg = (
                f"账号 {html_escape(acc['email'])} OAuth 授权成功！可返回账号管家查看结果。"
                if ok_html
                else f"授权失败：{html_escape(err or '缺少回调参数')}"
            )
            html = (
                f'<!doctype html><html><head><meta charset="utf-8"><title>{title}</title></head>'
                f'<body style="background:#020617;color:#f1f5f9;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">'
                f'<div style="background:#0f172a;border:1px solid #1e293b;border-radius:16px;padding:32px 40px;max-width:480px;text-align:center">'
                f'<div style="font-size:20px;font-weight:700;color:{color};margin-bottom:12px">{title}</div>'
                f'<div style="font-size:14px;color:#94a3b8">{msg}</div>'
                f'<script>setTimeout(()=>{{try{{window.close()}}catch(_){{}}}},1600)</script>'
                f"</div></body></html>"
            ).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(html)))
            self.end_headers()
            self.wfile.write(html)

    server = ThreadingHTTPServer(("127.0.0.1", port), _CbHandler)
    cancel_ev = threading.Event()
    sess = _ActiveSession(uuid.uuid4().hex, account_id, cancel_ev, server=server)
    with _SESSION_LOCK:
        _ACTIVE_OAUTH_SESSIONS[sess.session_id] = sess

    srv_thread = threading.Thread(target=server.serve_forever, daemon=True)
    srv_thread.start()

    data_dir = Path(getattr(db, "data_dir", db.db_path.parent))
    was_running = is_profile_running(data_dir, account_id)
    used_visible = False

    try:
        cb_data: dict[str, str] | None = None
        if auto_login:
            emit("🕶 正在后台静默登录并获取 RT（不控制鼠标）...", False)
            hl_cancel = threading.Event()
            hl_box: list[dict[str, Any]] = []

            def _run_hl() -> None:
                hl_box.append(
                    _run_headless_oauth_sync(
                        db, acc, settings, auth_url, totp_offset, emit, hl_cancel
                    )
                )

            hl_thread = threading.Thread(target=_run_hl, daemon=True)
            hl_thread.start()
            while hl_thread.is_alive() and not cancel_ev.is_set():
                try:
                    cb_data = cb_queue.get(timeout=0.35)
                    hl_cancel.set()
                    break
                except queue.Empty:
                    pass
            hl_thread.join(timeout=3.0)

            if cb_data is None and not cancel_ev.is_set() and hl_box:
                hl_res = hl_box[0]
                if hl_res.get("outcome") == "Succeeded":
                    try:
                        cb_data = cb_queue.get(timeout=12.0)
                    except queue.Empty:
                        cb_data = None

                if cb_data is None:
                    if not hl_res.get("fallback_visible"):
                        return {
                            "success": False,
                            "canceled": hl_res.get("outcome") == "Canceled",
                            "errorMessage": hl_res.get("error_msg") or "后台 OAuth 失败",
                            "rawTokenJson": "",
                        }
                    emit("⚠ 检测到人工验证或无头受限，正在自动切换可见隔离浏览器完成剩余步骤...", True)
                    auto_login = False

        if not auto_login:
            used_visible = True
            emit("正在隔离浏览器打开 OAuth 授权页（不控制鼠标）...", False)
            if callable(launch_browser_fn):
                launch_res = launch_browser_fn(account_id, auth_url)
            else:
                from src.google_gcp_service import dto_to_legacy_account

                launch_res = launch_isolated_browser(
                    data_dir,
                    dto_to_legacy_account(acc),
                    target_url=auth_url,
                    pure_native=True,
                    settings={
                        "google_proxy_enabled": is_effective_proxy_enabled_for_account(acc, settings),
                        "enable_google_qr_sms_helper": settings.get("enableGoogleQrSmsHelper", False),
                        "preferred_browser": settings.get("preferredBrowser", "auto"),
                        "custom_browser_path": settings.get("customBrowserPath", ""),
                        "camoufox_path": settings.get("camoufoxPath", ""),
                    },
                )
            if isinstance(launch_res, dict) and not launch_res.get("ok"):
                return {
                    "success": False,
                    "errorMessage": launch_res.get("error") or "启动隔离浏览器失败",
                    "rawTokenJson": "",
                }
            deadline = time.monotonic() + 180.0
            while time.monotonic() < deadline and not cancel_ev.is_set():
                try:
                    cb_data = cb_queue.get(timeout=0.5)
                    break
                except queue.Empty:
                    pass

        if cancel_ev.is_set():
            return {"success": False, "canceled": True, "errorMessage": sess.abort_reason or "已取消 OAuth 等待。", "rawTokenJson": ""}
        if cb_data is None:
            return {"success": False, "errorMessage": "等待浏览器 OAuth 授权回调超时（3 分钟未完成确认）。", "rawTokenJson": ""}

        if cb_data.get("error"):
            return {"success": False, "errorMessage": f"Google 返回授权错误: {cb_data['error']}", "rawTokenJson": ""}
        code = cb_data.get("code") or ""
        if not code or cb_data.get("state") != state:
            return {"success": False, "errorMessage": "OAuth 回调缺少 code 或 state 校验失败。", "rawTokenJson": ""}

        emit("🔄 已获取授权码，正在换取 Refresh Token...", False)
        eff_proxy = (
            str(acc.get("browserProxy") or "").strip()
            if is_effective_proxy_enabled_for_account(acc, settings)
            else ""
        )
        opener = _build_urllib_opener(eff_proxy)
        form_fields = {
            "code": code,
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "grant_type": "authorization_code",
            "code_verifier": verifier,
        }
        if client_secret:
            form_fields["client_secret"] = client_secret
        req_http = urllib.request.Request(
            "https://oauth2.googleapis.com/token",
            data=urllib.parse.urlencode(form_fields).encode("utf-8"),
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            method="POST",
        )
        try:
            with opener.open(req_http, timeout=25.0) as resp:
                tok_node = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as he:
            body_err = he.read().decode("utf-8", errors="ignore")
            return {"success": False, "errorMessage": f"换取 Token 失败 ({he.code}): {body_err}", "rawTokenJson": ""}
        except Exception as exc:
            return {"success": False, "errorMessage": f"换取 Token 网络异常: {exc}", "rawTokenJson": ""}

        extracted_rt = str(tok_node.get("refresh_token") or "").strip()
        if not extracted_rt:
            return {"success": False, "errorMessage": "Google 回调未返回 refresh_token，请勾选全部权限重试。", "rawTokenJson": ""}

        auth_email = try_extract_email_from_id_token(tok_node.get("id_token"))
        if auth_email and acc.get("email") and not are_comparable_google_emails_equal(auth_email, acc["email"]):
            return {
                "success": False,
                "authorizedEmail": auth_email,
                "errorMessage": f"浏览器中实际授权的账号为 {auth_email}，与当前账号 {acc['email']} 不一致，已拦截保存以防串号！",
                "rawTokenJson": "",
            }

        tok_node["email"] = acc["email"]
        tok_node["client_id"] = client_id
        if client_secret:
            tok_node["client_secret"] = client_secret
        tok_node["obtained_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        formatted_json = json.dumps(tok_node, ensure_ascii=False, indent=2)

        acc["rtJson"] = formatted_json
        acc["rtToken"] = extracted_rt
        acc["rtStatus"] = "valid"
        acc["rtEmailMatch"] = auth_email or acc["email"]
        acc["rtUpdatedAt"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        updated = db.save_account_dto(acc, "内置 OAuth2.0 一键获取 RT")
        emit("✓ OAuth 授权完成并已自动保存 RT！", False)

        if used_visible and close_on_ok and not was_running:
            prof_dir = data_dir / "browsers" / f"acc_{account_id}"
            close_chromium_profile_and_wait(prof_dir, lambda p: is_profile_running(data_dir, account_id))

        if gcp_coordinator is not None:
            try:
                gcp_res = gcp_coordinator.inspect_account_gcp(account_id, auto_triggered=False)
                if gcp_res.get("updatedAccount") is not None:
                    updated = gcp_res["updatedAccount"]
            except Exception:
                pass

        return {
            "success": True,
            "canceled": False,
            "errorMessage": "",
            "rawTokenJson": formatted_json,
            "authorizedEmail": auth_email or acc["email"],
            "updatedAccount": updated,
        }
    finally:
        with _SESSION_LOCK:
            _ACTIVE_OAUTH_SESSIONS.pop(sess.session_id, None)
        try:
            server.shutdown()
            server.server_close()
        except Exception:
            pass


def fetch_account_region(
    db: Any,
    account_id: int,
    preempt_other: bool = True,
    on_status_event: Callable[[dict[str, Any]], None] | None = None,
) -> dict[str, Any]:
    """Fetch Google Terms Country version in headless FP-Chromium and update account region."""
    acc = db.get_account_dto(int(account_id))
    if acc is None:
        return {"accountId": account_id, "email": "", "success": False, "detectedRegion": "", "isUnsupportedAntigravityRegion": False, "errorMessage": "账号不存在。"}

    def emit(msg: str, warn: bool = False) -> None:
        if callable(on_status_event):
            on_status_event({"accountId": int(account_id), "email": acc["email"], "message": msg, "isWarning": warn})

    if preempt_other:
        cancel_active_region_fetch(None, "已切换新的地区查询请求，上一等待已自动中止。")
    else:
        cancel_active_region_fetch(int(account_id), "已重新发起当前账号的地区查询请求。")

    settings = db.get_app_settings_dto()
    ctx = _prepare_headless_context(
        db,
        acc,
        settings,
        "am_headless_region",
        "该账号可见浏览器正在运行且未保存完整邮箱/密码，无法在后台独立查询地区，请关闭可见窗口或补充密码后重试。",
    )
    if not ctx["ok"]:
        return {
            "accountId": int(account_id),
            "email": acc["email"],
            "success": False,
            "loginRequired": bool(ctx.get("login_required")),
            "detectedRegion": "",
            "isUnsupportedAntigravityRegion": False,
            "errorMessage": ctx.get("error_msg") or "无法启动无头查询。",
        }

    cancel_ev = threading.Event()
    sess = _ActiveSession(uuid.uuid4().hex, int(account_id), cancel_ev)
    with _SESSION_LOCK:
        _ACTIVE_REGION_SESSIONS[sess.session_id] = sess

    has_email = bool(str(acc.get("email") or "").strip())
    has_pwd = bool(str(acc.get("password") or "").strip())
    has_2fa = bool(normalize_secret(acc.get("twoFaSecret") or ""))
    has_rec = bool(str(acc.get("recoveryEmail") or "").strip())
    totp_offset = int(settings.get("totpOffsetSeconds") or 0)

    async def _driver() -> dict[str, Any]:
        proc = None
        ws = None
        deadline = time.monotonic() + STEP_TIMEOUT_SEC
        try:
            emit("🕶 正在后台静默启动无头浏览器查询 Google Terms 归属地...", False)
            start_url = GOOGLE_TERMS_LOGIN_URL if ctx["using_temp"] else GOOGLE_TERMS_URL
            proc, (ws, cdp) = await _launch_headless_and_connect(ctx, start_url, cancel_ev)
            history = GoogleOAuthAutoHistory()
            attempted_login_nav = bool(ctx["using_temp"])
            last_status = ""
            signed_out_polls = 0
            terms_waiting = 0
            manual_polls = 0

            while not cancel_ev.is_set() and time.monotonic() < deadline:
                if proc.poll() is not None:
                    return {"accountId": int(account_id), "email": acc["email"], "success": False, "detectedRegion": "", "isUnsupportedAntigravityRegion": False, "errorMessage": "后台无头浏览器进程在地区查询完成前意外关闭。"}

                probe_raw = await cdp.eval_str(_BUILD_TERMS_REGION_PROBE_JS)
                probe = json.loads(probe_raw) if probe_raw else {}
                if probe.get("isBrowserError"):
                    return {"accountId": int(account_id), "email": acc["email"], "success": False, "detectedRegion": "", "isUnsupportedAntigravityRegion": False, "errorMessage": "网络连接失败，无法打开 Google 服务条款页，请检查代理配置。"}

                if probe.get("isTermsPage"):
                    has_avatar = bool(probe.get("hasSignedInAvatar"))
                    has_signin_hdr = bool(probe.get("hasHeaderSignIn"))
                    if has_signin_hdr and not has_avatar:
                        signed_out_polls += 1
                        if signed_out_polls >= 2:
                            if not attempted_login_nav and has_email and has_pwd:
                                attempted_login_nav = True
                                nav_url = str(probe.get("serviceLoginHref") or GOOGLE_TERMS_LOGIN_URL)
                                emit("🤖 Terms 页当前未登录，正在后台自动登录当前 Google 账号...", False)
                                await cdp.call("Page.navigate", {"url": nav_url})
                                await asyncio.sleep(0.9)
                                continue
                            return {
                                "accountId": int(account_id),
                                "email": acc["email"],
                                "success": False,
                                "loginRequired": True,
                                "detectedRegion": "",
                                "isUnsupportedAntigravityRegion": False,
                                "errorMessage": "Google Terms 当前未检测到有效登录态，请先登录或补充账号密码后重试。",
                            }
                        await asyncio.sleep(0.4)
                        continue

                    signed_email = str(probe.get("signedInEmail") or "").strip().lower()
                    if signed_email and acc.get("email") and not are_comparable_google_emails_equal(signed_email, acc["email"]):
                        return {
                            "accountId": int(account_id),
                            "email": acc["email"],
                            "success": False,
                            "loginRequired": True,
                            "detectedRegion": "",
                            "isUnsupportedAntigravityRegion": False,
                            "errorMessage": f"浏览器当前登录为 {signed_email}，与目标账号 {acc['email']} 不一致！",
                        }

                    country = str(probe.get("country") or "").strip() or extract_google_terms_country(probe.get("bodyText"))
                    if country and (has_avatar or not has_signin_hdr):
                        updated = db.apply_fetched_region_result(int(account_id), country)
                        unsupp, _canon = is_unsupported_antigravity_region(country)
                        emit(
                            f"✓ 已获取归属地：{country}" + ("（反重力不支持）" if unsupp else ""),
                            unsupp,
                        )
                        return {
                            "accountId": int(account_id),
                            "email": acc["email"],
                            "success": True,
                            "detectedRegion": country,
                            "isUnsupportedAntigravityRegion": unsupp,
                            "updatedAccount": updated,
                        }

                    terms_waiting += 1
                    if terms_waiting > 15:
                        return {"accountId": int(account_id), "email": acc["email"], "success": False, "detectedRegion": "", "isUnsupportedAntigravityRegion": False, "errorMessage": "已打开 Google Terms 页面但未能提取到 Country version。"}
                    await asyncio.sleep(0.45)
                    continue

                # Sign-in flow driving
                snap = build_headless_snapshot_from_dom_json(await cdp.eval_str(_BUILD_DOM_SNAPSHOT_JS))
                utc_now = datetime.now(timezone.utc)
                dec = GoogleOAuthLoginAutomationPlanner.decide_next_action(
                    snap, has_email, has_pwd, has_2fa, has_rec, False, history, utc_now, target_email=acc["email"]
                )
                if dec.status_message and dec.status_message != last_status:
                    last_status = dec.status_message
                    emit(dec.status_message, dec.action in ("NeedsManualVerification", "TerminalLoginError"))
                if dec.action == "TerminalLoginError":
                    return {"accountId": int(account_id), "email": acc["email"], "success": False, "detectedRegion": "", "isUnsupportedAntigravityRegion": False, "errorMessage": dec.status_message}
                if dec.action == "NeedsManualVerification":
                    manual_polls += 1
                    if manual_polls >= 2:
                        return {
                            "accountId": int(account_id),
                            "email": acc["email"],
                            "success": False,
                            "needsManualVerification": True,
                            "detectedRegion": "",
                            "isUnsupportedAntigravityRegion": False,
                            "errorMessage": f"{dec.status_message}（可先打开浏览器手动完成验证后再查地区）",
                        }
                    await asyncio.sleep(0.45)
                    continue
                if dec.action == "Completed":
                    await cdp.call("Page.navigate", {"url": GOOGLE_TERMS_URL})
                    await asyncio.sleep(0.9)
                    continue

                handled, delay = await _execute_sign_in_step(cdp, dec, acc, totp_offset, utc_now, history)
                if handled:
                    await asyncio.sleep(delay)
                    continue
                await asyncio.sleep(0.5)

            if cancel_ev.is_set():
                return {"accountId": int(account_id), "email": acc["email"], "success": False, "canceled": True, "detectedRegion": "", "isUnsupportedAntigravityRegion": False, "errorMessage": sess.abort_reason or "已手动中断地区获取。"}
            return {"accountId": int(account_id), "email": acc["email"], "success": False, "detectedRegion": "", "isUnsupportedAntigravityRegion": False, "errorMessage": "后台自动获取账号地区超时（95秒），请检查代理或登录状态后重试。"}
        finally:
            await _cleanup_headless(ws, proc, ctx)

    try:
        return asyncio.run(_driver())
    finally:
        with _SESSION_LOCK:
            _ACTIVE_REGION_SESSIONS.pop(sess.session_id, None)
