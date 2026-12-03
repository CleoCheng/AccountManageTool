"""Pure deterministic UIA state-machine planners for Google account automation.

Ports the 6 Google security/maintenance planners and ``HumanInputMotionPlanner`` from
``ChromeUiaAutomationService.cs``, sharing ``GoogleReauthPlanner`` and
``BrowserUiaPageSnapshot`` from ``src.google_reauth_planner``.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
import hashlib
import math
import random
import re
from typing import Any, Callable, Sequence

from src.backup_codes_service import BackupCodesService
from src.google_reauth_planner import (
    CONTROL_TYPE_HYPERLINK,
    BrowserUiaPageSnapshot,
    GoogleReauthHistory,
    GoogleReauthPlanner,
    UiaNodeInfo,
)
from src.totp_service import normalize_secret

_UTC_MIN = datetime.min.replace(tzinfo=timezone.utc)


def _contains_any_ci(haystack: str, phrases: Sequence[str]) -> bool:
    low = (haystack or "").lower()
    return any(p.lower() in low for p in phrases)


def _is_actionable(node: UiaNodeInfo) -> bool:
    return bool(node.is_enabled and not node.is_offscreen and (node.name or "").strip())


def _is_404_page(snapshot: BrowserUiaPageSnapshot) -> bool:
    title = snapshot.window_title or ""
    text = snapshot.combined_document_text or ""
    return _contains_any_ci(
        title, ("404", "Not Found")
    ) or _contains_any_ci(
        text,
        (
            "404. That's an error",
            "404. That\u2019s an error",
            "was not found on this server",
        ),
    )


def _delegate_reauth(
    snapshot: BrowserUiaPageSnapshot,
    *,
    has_email: bool,
    has_password: bool,
    has_two_fa: bool,
    reauth_history: GoogleReauthHistory,
    utc_now: datetime,
    allow_totp_outside_accounts: bool,
    target_email: str | None,
    fill_totp_action: str = "FillTotp",
):
    return GoogleReauthPlanner.decide_reauth(
        snapshot,
        has_email=has_email,
        has_password=has_password,
        has_two_fa=has_two_fa,
        history=reauth_history,
        utc_now=utc_now,
        allow_totp_outside_accounts_host=allow_totp_outside_accounts,
        target_email=target_email,
    )


# ---------------------------------------------------------------------------
# HumanInputMotionPlanner
# ---------------------------------------------------------------------------


class HumanInputMotionPlanner:
    """Natural Bezier mouse trajectory & UIA input value verification helpers."""

    @staticmethod
    def pick_natural_target_point(
        rect: tuple[int, int, int, int], rng: random.Random | None = None
    ) -> tuple[int, int]:
        x, y, w, h = rect
        if w <= 0 or h <= 0:
            return (0, 0)
        r = rng or random
        inset_x = max(2, min(10, w // 5))
        inset_y = max(2, min(6, h // 5))
        min_x = x + inset_x
        max_x = max(min_x, x + w - inset_x - 1)
        min_y = y + inset_y
        max_y = max(min_y, y + h - inset_y - 1)
        bias_x = (r.random() + r.random()) / 2.0
        bias_y = (r.random() + r.random()) / 2.0
        px = min_x + int(round((max_x - min_x) * bias_x))
        py = min_y + int(round((max_y - min_y) * bias_y))
        return (max(min_x, min(max_x, px)), max(min_y, min(max_y, py)))

    @staticmethod
    def build_bezier_mouse_path(
        start: tuple[int, int],
        end: tuple[int, int],
        requested_steps: int = 0,
        rng: random.Random | None = None,
    ) -> list[tuple[int, int]]:
        r = rng or random
        dx = float(end[0] - start[0])
        dy = float(end[1] - start[1])
        dist = math.hypot(dx, dy)
        if dist < 2.0:
            return [end]
        steps = requested_steps if requested_steps > 0 else max(8, min(26, int(round(dist / 22.0)) + r.randint(3, 7)))
        perp_x = -dy / dist
        perp_y = dx / dist
        max_bow = max(6.0, min(68.0, dist * 0.14))
        sign = 1.0 if r.randint(0, 1) == 0 else -1.0
        bow1 = sign * max_bow * (0.35 + r.random() * 0.65)
        bow2 = sign * max_bow * (0.20 + r.random() * 0.55)
        c1x = start[0] + dx * (0.25 + r.random() * 0.15) + perp_x * bow1
        c1y = start[1] + dy * (0.25 + r.random() * 0.15) + perp_y * bow1
        c2x = start[0] + dx * (0.65 + r.random() * 0.15) + perp_x * bow2
        c2y = start[1] + dy * (0.65 + r.random() * 0.15) + perp_y * bow2

        path: list[tuple[int, int]] = []
        for i in range(1, steps + 1):
            if i == steps:
                path.append(end)
                break
            linear = i / float(steps)
            t = linear * linear * (3.0 - 2.0 * linear)
            omt = 1.0 - t
            px = (omt**3) * start[0] + 3 * (omt**2) * t * c1x + 3 * omt * (t**2) * c2x + (t**3) * end[0]
            py = (omt**3) * start[1] + 3 * (omt**2) * t * c1y + 3 * omt * (t**2) * c2y + (t**3) * end[1]
            path.append((int(round(px)), int(round(py))))
        return path

    @staticmethod
    def does_input_value_match_expected(
        actual_value: str | None, expected_value: str | None, is_phone: bool = False
    ) -> bool:
        actual = (actual_value or "").strip()
        expected = (expected_value or "").strip()
        if not actual or not expected:
            return False
        if is_phone:
            ad = "".join(ch for ch in actual if ch.isdigit())
            ed = "".join(ch for ch in expected if ch.isdigit())
            if len(ed) < 7 or len(ad) < 7:
                return False
            if ad == ed:
                return True
            if ed.startswith("86") and len(ed) == 13 and ad == ed[2:]:
                return True
            if ad.startswith("86") and len(ad) == 13 and ad[2:] == ed:
                return True
            return False
        if len(expected) == 6 and expected.isdigit():
            return "".join(ch for ch in actual if ch.isdigit()) == expected
        return actual.lower() == expected.lower()


# ---------------------------------------------------------------------------
# 1. BackupCodeAutomationPlanner
# ---------------------------------------------------------------------------


@dataclass
class BackupCodeAutoHistory:
    reauth: GoogleReauthHistory = field(default_factory=GoogleReauthHistory)
    get_codes_clicks: int = 0
    last_get_codes_click_utc: datetime = _UTC_MIN
    consecutive_needs_2fa_setup_polls: int = 0


@dataclass(frozen=True)
class BackupCodeAutoDecision:
    action: str  # WaitingForPage | ClickGetBackupCodes | ClickChallengeOption | FillEmail | FillPassword | FillTotp | SaveVisibleCodes | Needs2FaSetup | NeedsManualVerification
    target_node: UiaNodeInfo | None = None
    submit_button: UiaNodeInfo | None = None
    parsed_codes: Any = None
    status_message: str = ""


class BackupCodeAutomationPlanner:
    """Deterministic state machine for acquiring 8-digit Google backup codes."""

    BACKUP_TITLE_KWS = ("Backup codes", "备用验证码", "備用碼", "备用码", "2-Step Verification", "两步验证", "兩步驟驗證")
    STRICT_TITLE_KWS = ("Backup codes", "备用验证码", "備用碼", "备用码")
    DOC_CONTEXT_KWS = (
        "backup codes", "download codes", "print codes",
        "备用验证码", "備用碼", "备用码", "下载验证码", "下載驗證碼", "打印验证码", "列印驗證碼",
    )
    DESTRUCTIVE_KWS = (
        "Get new codes", "获取新验证码", "取得新驗證碼",
        "Delete", "删除", "刪除", "Turn off", "关闭", "關閉",
        "Remove", "移除", "Print", "打印", "列印",
    )
    GENERATE_KWS = (
        "Get backup codes", "Generate backup codes", "Create backup codes", "Add backup codes",
        "获取备用验证码", "生成备用验证码", "取得備用碼",
        "Show backup codes", "Show codes", "显示验证码", "顯示驗證碼",
        "Turn on backup codes", "开启备用验证码",
    )
    NAV_KWS = ("Backup codes", "备用验证码", "備用碼", "备用码")
    TWOSV_HUB_KWS = ("2-Step Verification", "两步验证", "兩步驟驗證")
    SETUP_HEADING_KWS = (
        "Turn on 2-Step Verification", "开启两步验证", "開啟兩步驟驗證",
        "Protect your account with 2-Step Verification", "使用两步验证保护您的账号",
    )

    @classmethod
    def is_backup_codes_window_title(cls, title: str | None) -> bool:
        return bool(title and _contains_any_ci(title, cls.BACKUP_TITLE_KWS))

    @classmethod
    def is_backup_codes_context(cls, snapshot: BrowserUiaPageSnapshot | None) -> bool:
        if snapshot is None:
            return False
        url = snapshot.address_bar_url or ""
        if GoogleReauthPlanner.is_accounts_google_url(url):
            return False
        if GoogleReauthPlanner.is_my_account_path(url, "two-step-verification/backup-codes") or GoogleReauthPlanner.is_my_account_path(url, "backup-codes"):
            return True
        if _contains_any_ci(snapshot.window_title or "", cls.STRICT_TITLE_KWS):
            return True
        return _contains_any_ci(snapshot.combined_document_text or "", cls.DOC_CONTEXT_KWS)

    @classmethod
    def looks_like_needs_2fa_setup(cls, url: str, text: str) -> bool:
        if GoogleReauthPlanner.is_accounts_google_url(url):
            return False
        if not (
            GoogleReauthPlanner.is_my_account_path(url, "two-step-verification")
            or GoogleReauthPlanner.is_my_account_path(url, "signinoptions/twosv")
            or GoogleReauthPlanner.is_my_account_path(url, "signinoptions/two-step-verification")
            or _contains_any_ci(text, cls.TWOSV_HUB_KWS)
        ):
            return False
        return _contains_any_ci(text, cls.SETUP_HEADING_KWS)

    @classmethod
    def _find_action_button(cls, buttons: Sequence[UiaNodeInfo], url: str, text: str) -> UiaNodeInfo | None:
        for btn in buttons:
            if not _is_actionable(btn) or _contains_any_ci(btn.name, cls.DESTRUCTIVE_KWS):
                continue
            if _contains_any_ci(btn.name, cls.GENERATE_KWS):
                return btn
            if GoogleReauthPlanner.is_my_account_path(url, "backup-codes") and btn.name.strip().lower() in ("set up", "设置", "設定"):
                return btn

        on_backup = GoogleReauthPlanner.is_my_account_path(url, "backup-codes")
        is_overview = (
            not on_backup
            and (
                GoogleReauthPlanner.is_my_account_path(url, "two-step-verification")
                or GoogleReauthPlanner.is_my_account_path(url, "signinoptions/twosv")
                or GoogleReauthPlanner.is_my_account_path(url, "signinoptions/two-step-verification")
                or GoogleReauthPlanner.is_my_account_path(url, "myaccount.google.com/security")
                or _contains_any_ci(text, cls.TWOSV_HUB_KWS)
            )
        )
        if is_overview:
            for btn in buttons:
                if not _is_actionable(btn) or _contains_any_ci(btn.name, cls.DESTRUCTIVE_KWS):
                    continue
                if _contains_any_ci(btn.name, cls.NAV_KWS):
                    return btn

        is_sec = (
            GoogleReauthPlanner.is_my_account_path(url, "myaccount.google.com/security")
            or GoogleReauthPlanner.is_my_account_path(url, "security-checkup")
            or _contains_any_ci(text, ("How you sign in to Google", "登录 Google 的方式"))
        )
        if is_sec and not on_backup:
            for btn in buttons:
                if not _is_actionable(btn) or _contains_any_ci(btn.name, cls.DESTRUCTIVE_KWS):
                    continue
                if DeviceKickAutomationPlanner.is_google_account_nav_or_chrome_button(btn.name):
                    continue
                n = btn.name.strip()
                if _contains_any_ci(n, ("phone", "手机", "电话", "電話", "Turn on", "开启", "Learn more")):
                    continue
                if _contains_any_ci(n, cls.TWOSV_HUB_KWS):
                    return btn
        return None

    @classmethod
    def decide_next_action(
        cls,
        snapshot: BrowserUiaPageSnapshot | None,
        has_email: bool,
        has_password: bool,
        has_two_fa: bool,
        history: BackupCodeAutoHistory,
        utc_now: datetime,
        target_email: str | None = None,
    ) -> BackupCodeAutoDecision:
        if snapshot is None or not snapshot.has_document_tree:
            return BackupCodeAutoDecision("WaitingForPage", status_message="🤖 正在等待浏览器页面加载...")
        url = snapshot.address_bar_url or ""
        text = snapshot.combined_document_text or ""

        parsed = BackupCodesService.parse_backup_codes(text)
        if len(parsed.codes) >= 4 and cls.is_backup_codes_context(snapshot):
            return BackupCodeAutoDecision(
                "SaveVisibleCodes",
                parsed_codes=parsed,
                status_message=f"✓ 已检测到 {len(parsed.codes)} 组安全码，正在自动保存...",
            )

        submit_btn = GoogleReauthPlanner.find_submit_button(snapshot.buttons)
        reauth = _delegate_reauth(
            snapshot,
            has_email=has_email,
            has_password=has_password,
            has_two_fa=has_two_fa,
            reauth_history=history.reauth,
            utc_now=utc_now,
            allow_totp_outside_accounts=True,
            target_email=target_email,
        )
        if reauth.action in ("NeedsManualVerification", "ClickChallengeOption", "FillPassword", "FillTotp", "FillEmail"):
            return BackupCodeAutoDecision(
                reauth.action,
                target_node=reauth.target_node,
                submit_button=submit_btn if reauth.action.startswith("Fill") else None,
                status_message=reauth.status_message,
            )
        if reauth.cooling_down:
            return BackupCodeAutoDecision("WaitingForPage", status_message=reauth.status_message)
        if GoogleReauthPlanner.is_accounts_google_url(url):
            return BackupCodeAutoDecision("WaitingForPage", status_message="🤖 正在等待 Google 身份验证...")

        action_btn = cls._find_action_button(snapshot.buttons, url, text)
        if action_btn is not None:
            if history.get_codes_clicks < 6 and (utc_now - history.last_get_codes_click_utc).total_seconds() >= 2.5:
                return BackupCodeAutoDecision(
                    "ClickGetBackupCodes",
                    target_node=action_btn,
                    status_message=f"🤖 正在自动点击「{action_btn.name}」...",
                )
            return BackupCodeAutoDecision("WaitingForPage", status_message="🤖 正在等待安全码列表渲染...")

        if cls.looks_like_needs_2fa_setup(url, text) and history.consecutive_needs_2fa_setup_polls >= 2:
            return BackupCodeAutoDecision("Needs2FaSetup", status_message="⚠ 该号尚未开启两步验证，请先绑定 2FA")
        return BackupCodeAutoDecision("WaitingForPage", status_message="🤖 正在检测页面状态...")


# ---------------------------------------------------------------------------
# 2. DeviceKickAutomationPlanner
# ---------------------------------------------------------------------------


@dataclass
class DeviceKickHistory:
    reauth: GoogleReauthHistory = field(default_factory=GoogleReauthHistory)
    visited_card_keys: set[str] = field(default_factory=set)
    signed_out_count: int = 0
    detail_clicks_on_current_page: int = 0
    last_action_utc: datetime = _UTC_MIN
    scroll_attempts: int = 0
    consecutive_clean_overview_polls: int = 0
    confirm_sign_out_clicked_on_current_page: bool = False
    total_scroll_count: int = 0
    confirm_modal_ok_clicked_on_current_page: bool = False
    unchanged_scroll_count: int = 0
    last_scroll_viewport_signature: str = ""
    last_clicked_card_key: str = ""
    last_card_click_utc: datetime = _UTC_MIN
    has_navigated_back_after_scroll: bool = False
    verified_top_to_bottom_after_kick: bool = False
    top_rescan_count: int = 0
    security_scroll_count: int = 0


@dataclass(frozen=True)
class DeviceKickDecision:
    action: str  # WaitingForPage | ClickChallengeOption | FillEmail | FillPassword | FillTotp | NeedsManualVerification | ClickManageDevices | ClickDeviceCard | ClickSignOut | ConfirmSignOut | ConfirmModalOk | ClickExpandMore | NavigateBack | ScrollDown | ScrollToTop | Completed
    target_node: UiaNodeInfo | None = None
    card_visit_key: str | None = None
    status_message: str = ""
    is_clean_overview_check: bool = False


class DeviceKickAutomationPlanner:
    """State-machine planner for signing out all other Google sessions safely."""

    GOOGLE_DEVICE_ACTIVITY_URL = "https://myaccount.google.com/device-activity"

    _MULTI_SESSION_RE = re.compile(
        r"(?i)\b([2-9]|\d{2,})\s+sessions?\b|([2-9]|\d{2,})\s*个会话|([2-9]|\d{2,})\s*個工作階段|more\s+sessions|更多会话"
    )
    _VOLATILE_TIME_RE = re.compile(
        r"(?i)\bjust\s+now\b|\b\d+\s*(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|days?)\s+ago\b|\bnew\b|刚刚|\d+\s*(?:秒钟?|分钟?|小时|天)前"
    )

    STRICT_CURRENT_SESSION_KWS = (
        "Your current session", "Current session", "当前会话", "目前的工作階段",
        "現在のセッション", "현재 세션", "Текущий сеанс", "Tu sesión actual",
        "Session actuelle", "Aktuelle Sitzung", "Sessão atual", "Sesi Anda saat ini", "Phiên hiện tại",
    )
    STANDALONE_CURRENT_DEVICE_KWS = (
        "This device", "此设备", "這部裝置", "当前设备",
        "このデバイス", "이 기기", "Это устройство", "Este dispositivo", "Cet appareil", "Dieses Gerät",
    )
    SIGNED_OUT_STATUS_KWS = (
        "Signed out", "Session expired", "You signed out",
        "已退出登录", "已注销", "会话已过期", "已登出", "工作階段已過期",
        "ログアウトしました", "로그아웃됨", "Выход выполнен",
        "Sesión cerrada", "Déconnecté", "Abgemeldet", "Sessão encerrada", "Đã đăng xuất",
    )
    SIGNED_OUT_DIVIDER_KWS = (
        "Where you've signed out", "Where you’ve signed out", "Signed-out devices", "Devices you've signed out of",
        "您已退出登录的设备", "已退出登录的设备", "您已登出的裝置", "已登出的裝置",
    )
    NAV_EXACT_BLACKLIST = (
        "Home", "Personal info", "Data & privacy", "Security", "People & sharing", "Payments & subscriptions",
        "首页", "个人信息", "数据和隐私设置", "安全性", "用户和共享", "付款和订阅",
        "首頁", "個人資訊", "資料和隱私權", "使用者和分享", "付款和訂閱",
    )
    NAV_PHRASE_BLACKLIST = (
        "Google Account", "Google 账号", "Google 帳戶", "Back to ", "返回",
        "Skip to main content", "Privacy Policy", "Terms of Service", "隐私权政策", "服务条款",
        "Close", "关闭", "閉じる", "Search", "搜索", "Menu", "菜单", "Google apps", "Google 应用",
        "Account", "账号", "帳戶", "Don't recognize something", "Don’t recognize something",
        "Find a lost device", "查找丢失的设备", "尋找遺失的裝置", "Manage all devices", "管理所有设备", "管理所有裝置",
    )
    NAV_SHORT_HELP_BLACKLIST = ("help", "about", "privacy", "terms", "帮助", "关于", "隐私", "条款", "說明", "隱私")
    DEVICE_CARD_HINTS = (
        "Windows", "Mac", "iPhone", "iPad", "Android", "Linux", "Chrome", "Edge", "Firefox", "Safari",
        "Pixel", "Samsung", "Xiaomi", "Redmi", "Huawei", "Honor", "OnePlus", "OPPO", "vivo",
        "session", "会话", "工作階段", "ago", "前",
    )

    @staticmethod
    def is_exact_device_activity_overview_path(url: str | None) -> bool:
        path = GoogleReauthPlanner.strip_query_and_fragment(url).rstrip("/").lower()
        return path.endswith("myaccount.google.com/device-activity")

    @staticmethod
    def is_device_detail_path(url: str | None) -> bool:
        low = (url or "").lower()
        return "/device-activity/id/" in low or "/device-activity/devices/" in low

    @classmethod
    def is_current_session_text(cls, text: str | None) -> bool:
        if not text:
            return False
        if _contains_any_ci(text, cls.STRICT_CURRENT_SESSION_KWS):
            return True
        if _contains_any_ci(text, cls.STANDALONE_CURRENT_DEVICE_KWS) and not cls.is_multi_session_group_card(text):
            return True
        return False

    @classmethod
    def is_multi_session_group_card(cls, card_name: str | None) -> bool:
        return bool(card_name and cls._MULTI_SESSION_RE.search(card_name))

    @classmethod
    def is_signed_out_text(cls, text: str | None) -> bool:
        return bool(text and _contains_any_ci(text, cls.SIGNED_OUT_STATUS_KWS))

    @classmethod
    def find_signed_out_divider_order_index(cls, snapshot: BrowserUiaPageSnapshot | None) -> int:
        if snapshot is None or not snapshot.text_nodes:
            return 10**9
        for tn in snapshot.text_nodes:
            if _contains_any_ci(tn.text, cls.SIGNED_OUT_DIVIDER_KWS):
                return tn.order_index
        return 10**9

    @classmethod
    def is_google_account_nav_or_chrome_button(cls, name: str | None) -> bool:
        n = (name or "").strip()
        if not n:
            return True
        low = n.lower()
        for exact in cls.NAV_EXACT_BLACKLIST:
            if low == exact.lower():
                return True
        if _contains_any_ci(n, cls.NAV_PHRASE_BLACKLIST):
            return True
        if len(n) <= 28 and not cls._contains_device_os_or_session_hint(n):
            if _contains_any_ci(n, cls.NAV_SHORT_HELP_BLACKLIST):
                return True
        return False

    @classmethod
    def _contains_device_os_or_session_hint(cls, text: str) -> bool:
        return _contains_any_ci(
            text, ("Windows", "Mac", "Linux", "Android", "iPhone", "iPad", "Chrome", "Safari", "Firefox", "session", "会话", "工作階段")
        )

    @classmethod
    def build_viewport_signature(cls, snapshot: BrowserUiaPageSnapshot | None) -> str:
        if snapshot is None:
            return ""
        parts = [GoogleReauthPlanner.strip_query_and_fragment(snapshot.address_bar_url)]
        for btn in snapshot.buttons[:12]:
            if _is_actionable(btn):
                parts.append(f"B:{cls.build_card_key(btn.name)}")
        for tn in snapshot.text_nodes[:10]:
            parts.append(f"T:{cls.build_card_key(tn.text)}")
        raw = "|".join(parts)
        return hashlib.sha1(raw.encode("utf-8", errors="ignore")).hexdigest()[:16]

    @classmethod
    def build_card_key(cls, card_name: str | None) -> str:
        s = cls._VOLATILE_TIME_RE.sub("", card_name or "")
        s = re.sub(r"\s+", " ", s).strip()
        return s[:160].lower()

    @classmethod
    def is_on_real_device_activity_overview(cls, snapshot: BrowserUiaPageSnapshot | None) -> bool:
        if snapshot is None or not snapshot.has_document_tree:
            return False
        url = snapshot.address_bar_url or ""
        text = snapshot.combined_document_text or ""
        return GoogleReauthPlanner.is_my_account_path(url, "device-activity") and (
            cls.is_exact_device_activity_overview_path(url)
            or _contains_any_ci(
                text,
                (
                    "Your devices", "Where you're signed in", "Where you\u2019ve signed in",
                    "Your current session", "您的设备", "您的裝置", "您当前登录的设备", "当前会话", "目前的工作階段",
                ),
            )
        )

    @classmethod
    def _looks_like_device_card_button(cls, btn: UiaNodeInfo) -> bool:
        if _contains_any_ci(btn.name, cls.DEVICE_CARD_HINTS):
            return True
        _, _, w, h = btn.rect
        return w >= 180 and h >= 48

    @classmethod
    def _find_sign_out_button(cls, buttons: Sequence[UiaNodeInfo]) -> UiaNodeInfo | None:
        sign_out_kws = (
            "Sign out", "退出登录", "登出", "ログアウト", "로그아웃",
            "Выйти", "Cerrar sesión", "Se déconnecter", "Abmelden", "Sair", "Keluar", "Đăng xuất",
        )
        exclude_kws = (
            "Sign out of all", "退出所有", "Signed out", "Cancel", "取消",
            "Learn more", "Help", "Don't recognize", "Don\u2019t recognize",
        )
        last: UiaNodeInfo | None = None
        for btn in buttons:
            if not _is_actionable(btn):
                continue
            n = btn.name.strip()
            if len(n) > 64 or _contains_any_ci(n, exclude_kws):
                continue
            low = n.lower()
            matched = any(
                low == kw.lower()
                or GoogleReauthPlanner.matches_action_button_label(n, kw, exclude_negative=True)
                or low.startswith(kw.lower() + " ")
                for kw in sign_out_kws
            )
            if matched and (last is None or btn.order_index >= last.order_index):
                last = btn
        return last

    @staticmethod
    def _find_back_button(buttons: Sequence[UiaNodeInfo]) -> UiaNodeInfo | None:
        return GoogleReauthPlanner.find_best_action_button_by_names(
            buttons, "Back", "Back to previous page", "返回", "返回上一页",
            "戻る", "뒤로", "Назад", "Atrás", "Retour", "Zurück", "Voltar", "Kembali", "Quay lại",
        )

    @staticmethod
    def _find_manage_all_devices(buttons: Sequence[UiaNodeInfo]) -> UiaNodeInfo | None:
        kws = ("Manage all devices", "Manage devices", "管理所有设备", "管理设备", "管理所有裝置", "管理裝置")
        for kw in kws:
            for btn in buttons:
                if _is_actionable(btn) and kw.lower() in btn.name.lower():
                    return btn
        return None

    @classmethod
    def decide_next_action(
        cls,
        snapshot: BrowserUiaPageSnapshot | None,
        has_email: bool,
        has_password: bool,
        has_two_fa: bool,
        history: DeviceKickHistory,
        utc_now: datetime,
        target_email: str | None = None,
    ) -> DeviceKickDecision:
        if snapshot is None or not snapshot.has_document_tree:
            return DeviceKickDecision("WaitingForPage", status_message="🤖 正在等待设备管理页面加载...")
        url = snapshot.address_bar_url or ""
        text = snapshot.combined_document_text or ""

        on_accounts = GoogleReauthPlanner.is_accounts_google_url(url)
        if (
            on_accounts
            or GoogleReauthPlanner.find_password_input(snapshot.inputs) is not None
            or GoogleReauthPlanner.find_totp_input(snapshot.inputs, url, text, False) is not None
        ):
            reauth = _delegate_reauth(
                snapshot,
                has_email=has_email,
                has_password=has_password,
                has_two_fa=has_two_fa,
                reauth_history=history.reauth,
                utc_now=utc_now,
                allow_totp_outside_accounts=True,
                target_email=target_email,
            )
            if reauth.action in ("NeedsManualVerification", "ClickChallengeOption", "FillPassword", "FillTotp", "FillEmail"):
                return DeviceKickDecision(reauth.action, target_node=reauth.target_node, status_message=reauth.status_message)
            if reauth.cooling_down:
                return DeviceKickDecision("WaitingForPage", status_message=reauth.status_message)
            if on_accounts:
                return DeviceKickDecision("WaitingForPage", status_message="🤖 正在等待 Google 身份验证...")

        if _contains_any_ci(
            text,
            (
                "Some apps might still have access", "某些应用可能仍具有访问权限",
                "部分应用可能仍具有访问权限", "部分應用程式可能仍有存取權",
                "一部のアプリに引き続きアクセス権", "일부 앱에 여전히 액세스 권한",
            ),
        ):
            ok_btn = GoogleReauthPlanner.find_best_action_button_by_names(
                snapshot.buttons, "OK", "确定", "知道了", "好", "Done", "完成"
            )
            if ok_btn is not None:
                return DeviceKickDecision("ConfirmModalOk", target_node=ok_btn, status_message="🤖 正在确认已退出弹窗...")

        last_sign_out = cls._find_sign_out_button(snapshot.buttons)
        is_detail = cls.is_device_detail_path(url) or (last_sign_out is not None)
        is_os_sub = GoogleReauthPlanner.is_my_account_path(url, "/device-activity/os/")

        cancel_btn = GoogleReauthPlanner.find_best_action_button_by_names(
            snapshot.buttons, "Cancel", "取消", "キャンセル", "취소", "Отмена", "Cancelar", "Annuler", "Abbrechen", "Batal", "Hủy"
        )
        if cancel_btn is not None and last_sign_out is not None and (
            is_detail or _contains_any_ci(text, ("Sign out on", "Sign out", "退出登录", "登出", "ログアウト", "로그아웃"))
        ):
            if cls.is_current_session_text(text) and not cls.is_multi_session_group_card(text):
                return DeviceKickDecision(
                    "NavigateBack",
                    target_node=cls._find_back_button(snapshot.buttons),
                    status_message="🛡️ 检测到当前会话受保护，自动返回设备列表...",
                )
            return DeviceKickDecision("ConfirmSignOut", target_node=last_sign_out, status_message="🤖 正在确认踢出该设备...")

        if is_detail and not is_os_sub:
            if cls.is_current_session_text(text) and not cls.is_multi_session_group_card(text):
                return DeviceKickDecision(
                    "NavigateBack",
                    target_node=cls._find_back_button(snapshot.buttons),
                    status_message="🛡️ 当前会话受保护跳过，返回设备列表...",
                )
            elapsed = (utc_now - history.last_action_utc).total_seconds()
            if history.confirm_sign_out_clicked_on_current_page:
                if cls.is_signed_out_text(text) or history.confirm_modal_ok_clicked_on_current_page or (last_sign_out is None and elapsed >= 0.7):
                    return DeviceKickDecision(
                        "NavigateBack",
                        target_node=cls._find_back_button(snapshot.buttons),
                        status_message="🤖 该设备已确认退出，返回列表继续检查...",
                    )
                if elapsed < 3.8:
                    return DeviceKickDecision("WaitingForPage", status_message="🤖 正在等待 Google 完成退出登录...")
                return DeviceKickDecision(
                    "NavigateBack",
                    target_node=cls._find_back_button(snapshot.buttons),
                    status_message="🤖 退出请求已提交，返回列表复核设备状态...",
                )

            if last_sign_out is not None:
                if history.detail_clicks_on_current_page == 0:
                    if elapsed < 1.0:
                        return DeviceKickDecision("WaitingForPage", status_message="🤖 已进入设备详情页，准备点击「退出登录」...")
                    return DeviceKickDecision("ClickSignOut", target_node=last_sign_out, status_message="🤖 正在点击「退出登录」踢出设备...")
                if history.detail_clicks_on_current_page == 1:
                    if elapsed < 3.0:
                        return DeviceKickDecision("WaitingForPage", status_message="🤖 正在等待退出确认弹窗加载...")
                    return DeviceKickDecision("ClickSignOut", target_node=last_sign_out, status_message="🤖 正在重新点击「退出登录」触发确认弹窗...")
                if elapsed < 3.2:
                    return DeviceKickDecision("WaitingForPage", status_message="🤖 正在等待踢出确认弹窗响应...")
            elif not cls.is_signed_out_text(text) and elapsed < 4.0:
                return DeviceKickDecision("WaitingForPage", status_message="🤖 正在等待设备详情页加载...")

            return DeviceKickDecision(
                "NavigateBack",
                target_node=cls._find_back_button(snapshot.buttons),
                status_message="🤖 该设备已处理完毕，返回列表继续检查...",
            )

        is_overview = cls.is_on_real_device_activity_overview(snapshot)
        if not is_overview and not is_os_sub:
            is_sec_hub = not GoogleReauthPlanner.is_my_account_path(url, "device-activity") and (
                GoogleReauthPlanner.is_my_account_path(url, "myaccount.google.com/security")
                or GoogleReauthPlanner.is_my_account_path(url, "security-checkup")
                or _contains_any_ci(text, ("Where you're signed in", "How you sign in to Google", "您的设备"))
            )
            if is_sec_hub:
                manage_btn = cls._find_manage_all_devices(snapshot.buttons)
                if manage_btn is not None:
                    if (utc_now - history.last_action_utc).total_seconds() < 1.5:
                        return DeviceKickDecision("WaitingForPage", status_message="🤖 正在跳转至所有设备列表...")
                    return DeviceKickDecision("ClickManageDevices", target_node=manage_btn, status_message="🤖 检测到位于安全总览页，正在点击「管理所有设备」...")
                if history.unchanged_scroll_count < 2 and history.security_scroll_count < 8:
                    if (utc_now - history.last_action_utc).total_seconds() < 0.6:
                        return DeviceKickDecision("WaitingForPage", status_message="🤖 正在等待安全页加载...")
                    return DeviceKickDecision("ScrollDown", status_message="🤖 正在安全页向下查找「管理所有设备」入口...")
            return DeviceKickDecision("WaitingForPage", status_message="🤖 正在等待设备活动页面加载...")

        if (utc_now - history.last_action_utc).total_seconds() < 0.35:
            return DeviceKickDecision("WaitingForPage", status_message="🤖 正在等待页面响应...")

        divider_order = cls.find_signed_out_divider_order_index(snapshot)
        for btn in snapshot.buttons:
            if not _is_actionable(btn) or btn.order_index >= divider_order:
                continue
            is_multi = cls.is_multi_session_group_card(btn.name)
            if not is_multi and len(btn.name) <= 45 and ("?" in btn.name or "？" in btn.name):
                continue
            if cls.is_google_account_nav_or_chrome_button(btn.name) or (not is_multi and cls.is_signed_out_text(btn.name)):
                continue
            _, _, bw, bh = btn.rect
            if btn.control_type_id == CONTROL_TYPE_HYPERLINK and 0 < bh < 36 and 0 < bw < 220:
                continue
            if cls.is_current_session_text(btn.name) and not is_multi:
                continue
            if not cls._looks_like_device_card_button(btn):
                continue
            card_key = cls.build_card_key(btn.name)
            if card_key in history.visited_card_keys:
                continue
            if history.last_clicked_card_key and card_key.lower() == history.last_clicked_card_key.lower() and (utc_now - history.last_card_click_utc).total_seconds() < 2.4:
                return DeviceKickDecision("WaitingForPage", card_visit_key=card_key, status_message="🤖 正在等待所选设备详情页打开...")
            return DeviceKickDecision(
                "ClickDeviceCard",
                target_node=btn,
                card_visit_key=card_key,
                status_message="🤖 正在展开同系统多会话组清理其他会话..." if is_multi else "🤖 正在打开其他设备详情准备踢出...",
            )

        if is_os_sub:
            if history.unchanged_scroll_count < 2 and history.scroll_attempts < 6 and history.total_scroll_count < 16:
                return DeviceKickDecision("ScrollDown", status_message="🤖 正在向下滚动检查本组剩余会话...")
            return DeviceKickDecision("NavigateBack", target_node=cls._find_back_button(snapshot.buttons), status_message="🤖 本组其他会话已清理，返回总设备列表...")

        for btn in snapshot.buttons:
            if not _is_actionable(btn) or btn.order_index >= divider_order:
                continue
            if _contains_any_ci(btn.name, ("More devices", "Show more", "更多设备", "显示更多")):
                expand_key = "__expand__" + cls.build_card_key(btn.name)
                if expand_key not in history.visited_card_keys:
                    return DeviceKickDecision("ClickExpandMore", target_node=btn, card_visit_key=expand_key, status_message="🤖 正在展开更多设备...")

        if divider_order == 10**9 and history.unchanged_scroll_count < 2 and history.total_scroll_count < 24:
            return DeviceKickDecision("ScrollDown", status_message="🤖 正在向下滚动到底部检查剩余活跃设备...")
        if (history.signed_out_count > 0 or history.has_navigated_back_after_scroll) and not history.verified_top_to_bottom_after_kick and history.top_rescan_count < 3:
            return DeviceKickDecision("ScrollToTop", status_message="🤖 正在回到顶部复核是否还有残留活跃设备...")
        if history.consecutive_clean_overview_polls >= 1:
            msg = (
                f"✓ 已踢出 {history.signed_out_count} 台其他设备并标为「已清退陌生设备」！"
                if history.signed_out_count > 0
                else "✓ 当前仅本机活跃，无其他在线设备！"
            )
            return DeviceKickDecision("Completed", status_message=msg)
        return DeviceKickDecision("WaitingForPage", status_message="🤖 正在二次确认是否还有残留活跃设备...", is_clean_overview_check=True)


# ---------------------------------------------------------------------------
# 3. PhoneChangeAutomationPlanner
# ---------------------------------------------------------------------------


@dataclass
class PhoneChangeHistory:
    reauth: GoogleReauthHistory = field(default_factory=GoogleReauthHistory)
    edit_or_add_clicks: int = 0
    last_edit_or_add_click_utc: datetime = _UTC_MIN
    phone_fill_attempts: int = 0
    last_phone_fill_utc: datetime = _UTC_MIN
    get_code_clicks: int = 0
    last_get_code_click_utc: datetime = _UTC_MIN
    sms_box_already_focused: bool = False
    submit_clicks: int = 0
    last_submit_click_utc: datetime = _UTC_MIN


@dataclass(frozen=True)
class PhoneChangeDecision:
    action: str  # WaitingForPage | ClickChallengeOption | FillEmail | FillPassword | FillTotp | NeedsManualVerification | ClickActionButton | FillPhoneNumber | WaitForSmsVerification | SaveBoundPhone | PhoneRejectedError
    target_node: UiaNodeInfo | None = None
    submit_button: UiaNodeInfo | None = None
    normalized_phone_to_type: str | None = None
    status_message: str = ""
    is_submit_click: bool = False


class PhoneChangeAutomationPlanner:
    """State-machine planner for changing/binding Google recovery phone."""

    GOOGLE_RECOVERY_PHONE_URL = "https://myaccount.google.com/signinoptions/rescuephone"
    _CN_MOBILE_RE = re.compile(r"^1[3-9]\d{9}$")

    @classmethod
    def normalize_phone_for_google_input(cls, raw_phone: str | None) -> str:
        trimmed = (raw_phone or "").strip()
        if not trimmed:
            return ""
        has_plus = trimmed.startswith("+")
        digits = "".join(ch for ch in trimmed if ch.isdigit())
        if not digits:
            return trimmed
        if has_plus:
            return "+" + digits
        if cls._CN_MOBILE_RE.match(digits):
            return "+86" + digits
        return digits

    @classmethod
    def does_page_show_phone(cls, page_text: str | None, target_phone: str | None) -> bool:
        if not page_text or not target_phone:
            return False
        page_digits = "".join(ch for ch in page_text if ch.isdigit())
        norm = cls.normalize_phone_for_google_input(target_phone)
        target_digits = "".join(ch for ch in norm if ch.isdigit())
        if len(target_digits) < 7:
            return False
        if target_digits in page_digits:
            return True
        if target_digits.startswith("86") and len(target_digits) == 13 and target_digits[2:] in page_digits:
            return True
        return False

    @staticmethod
    def find_sms_or_code_input(inputs: Sequence[UiaNodeInfo]) -> UiaNodeInfo | None:
        sole = None
        count = 0
        for inp in inputs:
            if not inp.is_enabled or inp.is_offscreen or inp.is_password:
                continue
            if _contains_any_ci(inp.name, ("Phone", "电话", "手机")) or (inp.value or "").lstrip().startswith("+"):
                continue
            count += 1
            if sole is None:
                sole = inp
            if _contains_any_ci(inp.name, ("Enter the code", "Enter code", "输入验证码", "验证码", "Code")):
                return inp
        return sole if count == 1 else None

    @staticmethod
    def find_phone_number_input(inputs: Sequence[UiaNodeInfo], looks_like_sms_step: bool) -> UiaNodeInfo | None:
        if looks_like_sms_step:
            return None
        sole = None
        count = 0
        for inp in inputs:
            if not inp.is_enabled or inp.is_offscreen or inp.is_password:
                continue
            count += 1
            if sole is None:
                sole = inp
            if _contains_any_ci(
                inp.name, ("Phone number", "Phone input", "Enter phone", "Recovery phone", "电话号码", "手机号")
            ):
                return inp
        return sole if count == 1 else None

    @staticmethod
    def find_phone_submit_button(buttons: Sequence[UiaNodeInfo]) -> UiaNodeInfo | None:
        return GoogleReauthPlanner.find_best_action_button_by_names(
            buttons, "Next", "下一步", "Continue", "继续", "Get code", "获取验证码",
            "Save", "保存", "儲存", "Confirm", "确认", "确定", "確定",
        )

    @staticmethod
    def find_confirm_save_button(buttons: Sequence[UiaNodeInfo]) -> UiaNodeInfo | None:
        return GoogleReauthPlanner.find_best_action_button_by_names(
            buttons, "Save phone number", "Save number", "Save",
            "保存电话号码", "保存手机号", "保存", "儲存", "Confirm", "确认", "确定", "確定",
        )

    @staticmethod
    def _find_open_edit_phone(buttons: Sequence[UiaNodeInfo]) -> UiaNodeInfo | None:
        kws = (
            "Add recovery phone", "添加辅助电话号码", "新增備援電話號碼", "Add now", "立即添加",
            "Edit recovery phone", "编辑辅助电话号码", "Edit", "编辑", "修改", "更改",
        )
        for btn in buttons:
            if not _is_actionable(btn) or DeviceKickAutomationPlanner.is_google_account_nav_or_chrome_button(btn.name):
                continue
            if _contains_any_ci(btn.name, ("Delete", "删除", "Remove", "移除")):
                continue
            if _contains_any_ci(btn.name, kws):
                return btn
        return None

    @classmethod
    def decide_next_action(
        cls,
        snapshot: BrowserUiaPageSnapshot | None,
        target_phone: str,
        has_email: bool,
        has_password: bool,
        has_two_fa: bool,
        history: PhoneChangeHistory,
        utc_now: datetime,
        target_email: str | None = None,
    ) -> PhoneChangeDecision:
        if snapshot is None or not snapshot.has_document_tree:
            return PhoneChangeDecision("WaitingForPage", status_message="🤖 正在等待手机设置页面加载...")
        url = snapshot.address_bar_url or ""
        text = snapshot.combined_document_text or ""
        normalized_input = cls.normalize_phone_for_google_input(target_phone)

        if _is_404_page(snapshot):
            return PhoneChangeDecision("PhoneRejectedError", status_message="⚠ 页面返回 404，请重试自动换绑手机")

        on_accounts = GoogleReauthPlanner.is_accounts_google_url(url)
        if on_accounts or GoogleReauthPlanner.find_password_input(snapshot.inputs) is not None:
            reauth = _delegate_reauth(
                snapshot,
                has_email=has_email,
                has_password=has_password,
                has_two_fa=has_two_fa,
                reauth_history=history.reauth,
                utc_now=utc_now,
                allow_totp_outside_accounts=False,
                target_email=target_email,
            )
            if reauth.action in ("NeedsManualVerification", "ClickChallengeOption", "FillPassword", "FillTotp", "FillEmail"):
                return PhoneChangeDecision(reauth.action, reauth.target_node, reauth.submit_button if reauth.action.startswith("Fill") else None, None, reauth.status_message)
            if reauth.cooling_down:
                return PhoneChangeDecision("WaitingForPage", status_message=reauth.status_message)
            if on_accounts:
                return PhoneChangeDecision("WaitingForPage", status_message="🤖 正在等待 Google 身份验证...")

        other_sec = any(
            GoogleReauthPlanner.is_my_account_path(url, p)
            for p in ("two-step-verification", "signinoptions/twosv", "signinoptions/two-step-verification", "recovery/email", "signinoptions/rescueemail", "device-activity")
        )
        is_phone_ctx = (
            GoogleReauthPlanner.is_my_account_path(url, "signinoptions/rescuephone")
            or GoogleReauthPlanner.is_my_account_path(url, "myaccount.google.com/phone")
            or (not on_accounts and not other_sec and _contains_any_ci(text, ("Recovery phone", "辅助电话号码", "備援電話號碼")))
        )
        if not is_phone_ctx:
            return PhoneChangeDecision("WaitingForPage", status_message="🤖 正在打开 Google 辅助手机设置页...")

        if _contains_any_ci(
            text,
            ("cannot be used", "无法使用此电话号码", "此电话号码无法用于验证", "Something went wrong", "Too many failed attempts", "尝试次数过多", "Invalid phone number", "电话号码无效"),
        ):
            return PhoneChangeDecision("PhoneRejectedError", status_message="⚠ Google 拒绝了该手机号或触发频率限制，请在网页查看提示")

        sms_input = cls.find_sms_or_code_input(snapshot.inputs)
        looks_like_sms = sms_input is not None and (
            _contains_any_ci(text, ("Enter the code", "Enter code", "输入验证码", "G-", "6-digit"))
            or ("verification code" in text.lower() and _contains_any_ci(text, ("sent", "已发送")))
        )
        if looks_like_sms and sms_input is not None:
            return PhoneChangeDecision(
                "WaitForSmsVerification",
                target_node=sms_input,
                submit_button=cls.find_phone_submit_button(snapshot.buttons),
                normalized_phone_to_type=normalized_input,
                status_message=f"📱 短信验证码已发送至 {normalized_input}，请在网页输入短信验证码（验证后自动保存）",
            )

        phone_input = cls.find_phone_number_input(snapshot.inputs, looks_like_sms)
        if phone_input is None:
            confirm_save = cls.find_confirm_save_button(snapshot.buttons)
            if confirm_save is not None:
                if history.submit_clicks < 6 and (utc_now - history.last_submit_click_utc).total_seconds() >= 1.5:
                    return PhoneChangeDecision("ClickActionButton", target_node=confirm_save, normalized_phone_to_type=normalized_input, status_message=f"🤖 正在点击「{confirm_save.name}」保存手机号...", is_submit_click=True)
                return PhoneChangeDecision("WaitingForPage", normalized_phone_to_type=normalized_input, status_message="🤖 正在等待手机号保存完成...")

            if _contains_any_ci(text, ("Verified", "已验证", "Phone number updated", "Recovery phone updated", "已更新")):
                done_btn = GoogleReauthPlanner.find_best_action_button_by_names(snapshot.buttons, "Done", "完成")
                if done_btn is not None:
                    if (utc_now - history.last_edit_or_add_click_utc).total_seconds() >= 1.5:
                        return PhoneChangeDecision("ClickActionButton", target_node=done_btn, normalized_phone_to_type=normalized_input, status_message="🤖 正在完成手机号验证确认...")
                    return PhoneChangeDecision("WaitingForPage", normalized_phone_to_type=normalized_input, status_message="🤖 正在等待手机号验证确认完成...")

            get_code = GoogleReauthPlanner.find_best_action_button_by_names(snapshot.buttons, "Get code", "获取验证码", "发送验证码", "Send", "获取代码")
            if get_code is not None:
                if history.get_code_clicks < 2 and (utc_now - history.last_get_code_click_utc).total_seconds() >= 4.0:
                    return PhoneChangeDecision("ClickActionButton", target_node=get_code, normalized_phone_to_type=normalized_input, status_message=f"🤖 正在自动点击「{get_code.name}」发送短信验证码...")
                return PhoneChangeDecision("WaitingForPage", normalized_phone_to_type=normalized_input, status_message="🤖 正在等待短信输入框出现...")
        else:
            submit_btn = cls.find_phone_submit_button(snapshot.buttons)
            if HumanInputMotionPlanner.does_input_value_match_expected(phone_input.value, normalized_input, is_phone=True):
                if submit_btn is not None and history.submit_clicks < 6 and (utc_now - history.last_submit_click_utc).total_seconds() >= 2.2:
                    return PhoneChangeDecision("ClickActionButton", target_node=submit_btn, normalized_phone_to_type=normalized_input, status_message=f"🤖 手机号 {normalized_input} 已填入，正在点击「{submit_btn.name}」...", is_submit_click=True)
                return PhoneChangeDecision("WaitingForPage", normalized_phone_to_type=normalized_input, status_message="🤖 手机号已填入，正在等待「下一步/保存」按钮可用..." if submit_btn is None else "🤖 正在等待下一步验证弹窗...")
            if history.phone_fill_attempts < 3 and (utc_now - history.last_phone_fill_utc).total_seconds() >= 4.0:
                return PhoneChangeDecision("FillPhoneNumber", target_node=phone_input, submit_button=submit_btn, normalized_phone_to_type=normalized_input, status_message=f"🤖 正在自动填入手机号 {normalized_input}...")
            return PhoneChangeDecision("WaitingForPage", normalized_phone_to_type=normalized_input, status_message="🤖 正在等待下一步验证弹窗...")

        has_unverified = _contains_any_ci(text, ("Pending verification", "Not verified", "Unverified", "待验证", "尚未验证", "未验证"))
        has_modal = cls.find_confirm_save_button(snapshot.buttons) is not None or GoogleReauthPlanner.find_best_action_button_by_names(snapshot.buttons, "Back button", "Cancel button") is not None
        if cls.does_page_show_phone(text, target_phone) and not has_unverified and not has_modal:
            return PhoneChangeDecision("SaveBoundPhone", normalized_phone_to_type=normalized_input, status_message=f"✓ 检测到手机号 {target_phone} 已绑定成功，正在保存...")

        open_edit = cls._find_open_edit_phone(snapshot.buttons)
        if open_edit is not None and history.edit_or_add_clicks < 3 and (utc_now - history.last_edit_or_add_click_utc).total_seconds() >= 4.0:
            return PhoneChangeDecision("ClickActionButton", target_node=open_edit, normalized_phone_to_type=normalized_input, status_message=f"🤖 正在自动点击「{open_edit.name}」...")

        return PhoneChangeDecision("WaitingForPage", normalized_phone_to_type=normalized_input, status_message="🤖 正在检测手机号设置页面状态...")


# ---------------------------------------------------------------------------
# 4. TwoFaRotateAutomationPlanner
# ---------------------------------------------------------------------------


@dataclass
class TwoFaRotateHistory:
    reauth: GoogleReauthHistory = field(default_factory=GoogleReauthHistory)
    pending_new_secret: str = ""
    start_button_clicks: int = 0
    last_start_button_click_utc: datetime = _UTC_MIN
    cant_scan_clicks: int = 0
    last_cant_scan_click_utc: datetime = _UTC_MIN
    next_after_key_clicks: int = 0
    last_next_after_key_click_utc: datetime = _UTC_MIN
    verify_code_submitted: bool = False
    verify_submit_attempts: int = 0
    last_verify_submit_utc: datetime = _UTC_MIN
    clock_synced_on_error: bool = False
    consecutive_needs_2fa_setup_polls: int = 0
    consecutive_post_verify_success_polls: int = 0


@dataclass(frozen=True)
class TwoFaRotateDecision:
    action: str  # WaitingForPage | ClickChallengeOption | FillEmail | FillPassword | FillOldTotp | NeedsManualVerification | ClickStartChangeOrSetup | ClickCantScan | CaptureKeyAndClickNext | FillNewTotpAndVerify | RetryWithClockSync | ClickBackToReadKey | SaveNewTwoFaAndFinish | FailedError
    target_node: UiaNodeInfo | None = None
    submit_button: UiaNodeInfo | None = None
    extracted_secret: str | None = None
    status_message: str = ""


class TwoFaRotateAutomationPlanner:
    """State-machine planner for rotating Google Authenticator 2FA secret safely."""

    GOOGLE_AUTHENTICATOR_URL = "https://myaccount.google.com/two-step-verification/authenticator"

    _GROUPED_B32_RE = re.compile(r"\b([A-Za-z2-7]{4}(?:[ \t]+[A-Za-z2-7]{4}){3,9})\b")
    _CONTIGUOUS_B32_RE = re.compile(r"^[A-Za-z2-7]{16,64}$")
    _KEY_PREFIX_RE = re.compile(
        r"^(?:key|secret(?:\s*key)?|setup\s*key|密钥|设置的密钥|金鑰)\s*[:：\-]?\s*",
        re.IGNORECASE,
    )
    _COMMON_WORDS = {
        "this", "that", "your", "code", "with", "from", "time", "have", "will", "into",
        "more", "step", "then", "open", "scan", "next", "back", "done", "copy", "need",
        "help", "apps", "keep", "safe", "sure", "send", "text", "make", "menu", "link",
        "sign", "only", "also", "used", "when", "here", "cant", "want", "mail", "work",
        "name", "account", "type", "save",
    }
    _KEY_CUES = ("key", "secret", "setup", "密钥", "金鑰", "设置的密钥", "manual", "手动", "キー", "키")

    @classmethod
    def try_extract_new_setup_key(
        cls, snapshot: BrowserUiaPageSnapshot | None, old_normalized_secret: str | None
    ) -> str | None:
        if snapshot is None:
            return None
        old_norm = normalize_secret(old_normalized_secret or "")
        raw_candidates: list[tuple[str, bool]] = []
        lines = [n.text for n in snapshot.text_nodes] if snapshot.text_nodes else (snapshot.combined_document_text or "").splitlines()
        last_cue = -100
        for i, raw in enumerate(lines):
            line = (raw or "").strip()
            if not line:
                continue
            has_cue = _contains_any_ci(line, cls._KEY_CUES)
            if has_cue:
                last_cue = i
            raw_candidates.append((line, has_cue or (i - last_cue) <= 3))
        for btn in snapshot.buttons:
            if (btn.name or "").strip():
                raw_candidates.append((btn.name.strip(), _contains_any_ci(btn.name, cls._KEY_CUES)))
        for inp in snapshot.inputs:
            if not inp.is_password and (inp.value or "").strip():
                raw_candidates.append((inp.value.strip(), True))

        best_secret: str | None = None
        best_score = -(10**9)

        def eval_candidate(raw_cand: str, is_grouped: bool, near_cue: bool) -> None:
            nonlocal best_secret, best_score
            norm = normalize_secret(raw_cand)
            if not norm or len(norm) < 16 or (old_norm and norm == old_norm):
                return
            distinct_chars = len(set(norm))
            has_digit = any("2" <= c <= "7" for c in norm)
            if distinct_chars < 6:
                return
            score = len(norm)
            if is_grouped:
                score += 40
            if near_cue:
                score += 35
            if has_digit:
                score += 20
            if len(norm) == 32:
                score += 18
            elif len(norm) == 16:
                score += 8
            if score > best_score:
                best_score = score
                best_secret = norm

        for raw, near_cue in raw_candidates:
            stripped = cls._KEY_PREFIX_RE.sub("", raw).strip()
            if not stripped:
                continue
            gm = cls._GROUPED_B32_RE.search(stripped)
            if gm:
                cand = gm.group(1)
                chunks = cand.split()
                word_cnt = sum(1 for c in chunks if len(c) == 4 and c.lower() in cls._COMMON_WORDS)
                if word_cnt <= 1:
                    eval_candidate(cand, True, near_cue)
            if cls._CONTIGUOUS_B32_RE.match(stripped):
                eval_candidate(stripped, False, near_cue)
        return best_secret

    @staticmethod
    def _is_destructive(name: str) -> bool:
        return _contains_any_ci(name, ("Remove", "移除", "Delete", "删除", "刪除", "Turn off", "关闭", "關閉"))

    @staticmethod
    def _find_cant_scan_button(buttons: Sequence[UiaNodeInfo]) -> UiaNodeInfo | None:
        kws = ("Can't scan it", "Can\u2019t scan it", "无法扫描", "無法掃描", "Enter a setup key", "输入设置密钥")
        for btn in buttons:
            if _is_actionable(btn) and _contains_any_ci(btn.name, kws):
                return btn
        return None

    @classmethod
    def _find_start_change_or_setup_button(cls, buttons: Sequence[UiaNodeInfo], url: str) -> UiaNodeInfo | None:
        primary = (
            "Change authenticator app", "更改身份验证器应用", "變更驗證器應用程式",
            "Change phone", "更换手机", "Set up authenticator", "设置身份验证器", "設定驗證器",
            "Add authenticator app", "添加身份验证器应用",
        )
        for btn in buttons:
            if _is_actionable(btn) and not cls._is_destructive(btn.name) and _contains_any_ci(btn.name, primary):
                return btn
        on_auth = GoogleReauthPlanner.is_my_account_path(url, "two-step-verification/authenticator")
        if not on_auth and any(
            GoogleReauthPlanner.is_my_account_path(url, p)
            for p in ("two-step-verification", "signinoptions/twosv", "signinoptions/two-step-verification", "myaccount.google.com/security")
        ):
            for btn in buttons:
                if _is_actionable(btn) and not cls._is_destructive(btn.name) and not DeviceKickAutomationPlanner.is_google_account_nav_or_chrome_button(btn.name):
                    if _contains_any_ci(btn.name, ("Authenticator", "身份验证器", "驗證器")):
                        return btn
            if GoogleReauthPlanner.is_my_account_path(url, "myaccount.google.com/security"):
                for btn in buttons:
                    if _is_actionable(btn) and not cls._is_destructive(btn.name) and not DeviceKickAutomationPlanner.is_google_account_nav_or_chrome_button(btn.name):
                        if not _contains_any_ci(btn.name, ("phone", "手机", "电话", "Turn on", "Learn more")) and _contains_any_ci(btn.name, ("2-Step Verification", "两步验证", "兩步驟驗證")):
                            return btn
        return None

    @staticmethod
    def find_verify_submit_button(buttons: Sequence[UiaNodeInfo]) -> UiaNodeInfo | None:
        return GoogleReauthPlanner.find_best_action_button_by_names(
            buttons, "Verify", "验证", "驗證", "Save", "保存", "儲存", "Next", "下一步"
        )

    @staticmethod
    def _find_verification_code_input(inputs: Sequence[UiaNodeInfo], url: str) -> UiaNodeInfo | None:
        on_auth = GoogleReauthPlanner.is_my_account_path(url, "two-step-verification/authenticator")
        sole = None
        cnt = 0
        for inp in inputs:
            if not inp.is_enabled or inp.is_offscreen or inp.is_password:
                continue
            cnt += 1
            if sole is None:
                sole = inp
            if _contains_any_ci(inp.name, ("Enter code", "Enter the code", "输入验证码", "6-digit", "6 位数", "Verify", "验证码", "Code")):
                return inp
        return sole if on_auth and cnt == 1 else None

    @classmethod
    def decide_next_action(
        cls,
        snapshot: BrowserUiaPageSnapshot | None,
        old_two_fa_secret: str | None,
        has_email: bool,
        has_password: bool,
        has_old_two_fa: bool,
        history: TwoFaRotateHistory,
        utc_now: datetime,
        target_email: str | None = None,
    ) -> TwoFaRotateDecision:
        if snapshot is None or not snapshot.has_document_tree:
            return TwoFaRotateDecision("WaitingForPage", status_message="🤖 正在等待身份验证器页面加载...")
        url = snapshot.address_bar_url or ""
        text = snapshot.combined_document_text or ""
        if _is_404_page(snapshot):
            return TwoFaRotateDecision("FailedError", status_message="⚠ 页面返回 404，请重试自动换绑 2FA")

        on_accounts = GoogleReauthPlanner.is_accounts_google_url(url)
        if on_accounts or GoogleReauthPlanner.find_password_input(snapshot.inputs) is not None:
            reauth = _delegate_reauth(
                snapshot,
                has_email=has_email,
                has_password=has_password,
                has_two_fa=has_old_two_fa,
                reauth_history=history.reauth,
                utc_now=utc_now,
                allow_totp_outside_accounts=False,
                target_email=target_email,
            )
            if reauth.action in ("NeedsManualVerification", "ClickChallengeOption", "FillPassword", "FillEmail"):
                return TwoFaRotateDecision(reauth.action, reauth.target_node, reauth.submit_button if reauth.action.startswith("Fill") else None, status_message=reauth.status_message)
            if reauth.action == "FillTotp":
                return TwoFaRotateDecision("FillOldTotp", reauth.target_node, reauth.submit_button, status_message=reauth.status_message)
            if reauth.cooling_down:
                return TwoFaRotateDecision("WaitingForPage", status_message=reauth.status_message)
            if on_accounts:
                return TwoFaRotateDecision("WaitingForPage", status_message="🤖 正在等待 Google 身份验证...")

        is_auth_ctx = (
            GoogleReauthPlanner.is_my_account_path(url, "two-step-verification/authenticator")
            or GoogleReauthPlanner.is_my_account_path(url, "two-step-verification")
            or GoogleReauthPlanner.is_my_account_path(url, "signinoptions/twosv")
            or GoogleReauthPlanner.is_my_account_path(url, "signinoptions/two-step-verification")
            or GoogleReauthPlanner.is_my_account_path(url, "myaccount.google.com/security")
            or _contains_any_ci(text, ("Authenticator", "身份验证器", "驗證器"))
        )
        if not is_auth_ctx:
            return TwoFaRotateDecision("WaitingForPage", status_message="🤖 正在打开 Google 身份验证器管理页...")

        code_input = cls._find_verification_code_input(snapshot.inputs, url)
        if history.verify_code_submitted and history.pending_new_secret:
            if _contains_any_ci(text, ("Wrong code", "Invalid code", "Try again", "验证码错误", "代码无效", "验证失败", "不正确")):
                if not history.clock_synced_on_error and history.verify_submit_attempts < 2:
                    return TwoFaRotateDecision("RetryWithClockSync", extracted_secret=history.pending_new_secret, status_message="⚠ 验证码未通过，正在对齐 Google 服务器时钟并重试...")
                if history.verify_submit_attempts >= 2:
                    return TwoFaRotateDecision("FailedError", extracted_secret=history.pending_new_secret, status_message="⚠ 新 2FA 验证码校验失败，已保留原密钥未覆盖，请手动核对")

            done_btn = GoogleReauthPlanner.find_best_action_button_by_names(snapshot.buttons, "Done", "完成")
            explicit_ok = _contains_any_ci(
                text,
                (
                    "Authenticator app added", "Authenticator app changed", "Authenticator app is ready",
                    "Authenticator has been changed", "已添加身份验证器", "已更改身份验证器",
                    "身份验证器应用已更改", "身份验证器应用已添加", "已變更驗證器", "Verified", "已验证",
                ),
            )
            if (explicit_ok or done_btn is not None) and code_input is None:
                return TwoFaRotateDecision("SaveNewTwoFaAndFinish", target_node=done_btn, extracted_secret=history.pending_new_secret, status_message="✓ 新 2FA 验证通过！正在保存新密钥并归档旧密钥...")

            cant_scan_vis = cls._find_cant_scan_button(snapshot.buttons) is not None
            overview_chg_vis = cls._find_start_change_or_setup_button(snapshot.buttons, url) is not None
            if code_input is None and (utc_now - history.last_verify_submit_utc).total_seconds() >= 2.0 and not cant_scan_vis and (overview_chg_vis or GoogleReauthPlanner.is_my_account_path(url, "two-step-verification/authenticator")):
                if history.consecutive_post_verify_success_polls >= 1:
                    return TwoFaRotateDecision("SaveNewTwoFaAndFinish", extracted_secret=history.pending_new_secret, status_message="✓ 新 2FA 已生效！正在保存新密钥并归档旧密钥...")
                return TwoFaRotateDecision("WaitingForPage", extracted_secret=history.pending_new_secret, status_message="🤖 正在二次确认新 2FA 已在 Google 生效...")
            if history.verify_submit_attempts < 2 and (utc_now - history.last_verify_submit_utc).total_seconds() >= 7.0:
                vbtn = GoogleReauthPlanner.find_best_action_button_by_names(snapshot.buttons, "Verify", "验证", "驗證", "Save", "保存")
                return TwoFaRotateDecision("FillNewTotpAndVerify", target_node=code_input, submit_button=vbtn, extracted_secret=history.pending_new_secret, status_message="🤖 正在重新填入新 2FA 验证码进行确认...")
            return TwoFaRotateDecision("WaitingForPage", extracted_secret=history.pending_new_secret, status_message="🤖 正在等待 Google 校验新 2FA 验证码...")

        if code_input is not None:
            if history.pending_new_secret:
                if history.verify_submit_attempts < 2 and (utc_now - history.last_verify_submit_utc).total_seconds() >= 7.0:
                    vbtn = GoogleReauthPlanner.find_best_action_button_by_names(snapshot.buttons, "Verify", "验证", "驗證", "Save", "保存")
                    return TwoFaRotateDecision("FillNewTotpAndVerify", target_node=code_input, submit_button=vbtn, extracted_secret=history.pending_new_secret, status_message="🤖 正在计算并自动填入新 2FA 验证码...")
                return TwoFaRotateDecision("WaitingForPage", extracted_secret=history.pending_new_secret, status_message="🤖 正在等待 Google 校验新 2FA 验证码...")
            back_btn = GoogleReauthPlanner.find_best_action_button_by_names(snapshot.buttons, "Back", "返回", "上一步")
            if back_btn is not None:
                return TwoFaRotateDecision("ClickBackToReadKey", target_node=back_btn, status_message="🤖 未读到新密钥，返回上一步自动提取...")

        old_norm = normalize_secret(old_two_fa_secret or "")
        extracted = cls.try_extract_new_setup_key(snapshot, old_norm)
        if extracted:
            next_btn = GoogleReauthPlanner.find_best_action_button_by_names(snapshot.buttons, "Next", "下一步")
            if next_btn is not None:
                if history.next_after_key_clicks < 3 and (utc_now - history.last_next_after_key_click_utc).total_seconds() >= 3.5:
                    return TwoFaRotateDecision("CaptureKeyAndClickNext", target_node=next_btn, extracted_secret=extracted, status_message="🤖 已自动读取新 2FA 密钥，点击「下一步」验证...")
                return TwoFaRotateDecision("WaitingForPage", extracted_secret=extracted, status_message="🤖 正在等待新 2FA 验证码输入框打开...")

        cant_scan = cls._find_cant_scan_button(snapshot.buttons)
        if cant_scan is not None:
            if history.cant_scan_clicks < 4 and (utc_now - history.last_cant_scan_click_utc).total_seconds() >= 2.5:
                return TwoFaRotateDecision("ClickCantScan", target_node=cant_scan, status_message=f"🤖 正在自动点击「{cant_scan.name}」显示密钥...")
            return TwoFaRotateDecision("WaitingForPage", status_message="🤖 正在等待新 2FA 密钥显示...")

        start_btn = cls._find_start_change_or_setup_button(snapshot.buttons, url)
        if start_btn is not None:
            if history.start_button_clicks < 5 and (utc_now - history.last_start_button_click_utc).total_seconds() >= 2.5:
                return TwoFaRotateDecision("ClickStartChangeOrSetup", target_node=start_btn, status_message=f"🤖 正在自动点击「{start_btn.name}」...")
            return TwoFaRotateDecision("WaitingForPage", status_message="🤖 正在等待二维码弹窗打开...")

        if BackupCodeAutomationPlanner.looks_like_needs_2fa_setup(url, text) and history.consecutive_needs_2fa_setup_polls >= 2:
            return TwoFaRotateDecision("FailedError", status_message="⚠ 该号尚未开启两步验证，请先开启两步验证后再自动换绑")
        return TwoFaRotateDecision("WaitingForPage", status_message="🤖 正在检测身份验证器页面状态...")


# ---------------------------------------------------------------------------
# 5. TwoSvPhoneReplaceAutomationPlanner
# ---------------------------------------------------------------------------


@dataclass
class TwoSvPhoneHistory:
    reauth: GoogleReauthHistory = field(default_factory=GoogleReauthHistory)
    add_or_change_clicks: int = 0
    last_add_or_change_click_utc: datetime = _UTC_MIN
    phone_fill_attempts: int = 0
    last_phone_fill_utc: datetime = _UTC_MIN
    get_code_clicks: int = 0
    last_get_code_click_utc: datetime = _UTC_MIN
    sms_box_already_focused: bool = False
    submit_clicks: int = 0
    last_submit_click_utc: datetime = _UTC_MIN
    remove_clicks: int = 0
    last_remove_click_utc: datetime = _UTC_MIN
    confirm_remove_clicks: int = 0
    last_confirm_remove_click_utc: datetime = _UTC_MIN
    cancel_turn_off_triggered: bool = False


@dataclass(frozen=True)
class TwoSvPhoneDecision:
    action: str  # WaitingForPage | ClickChallengeOption | FillEmail | FillPassword | FillTotp | NeedsManualVerification | ClickActionButton | FillPhoneNumber | WaitForSmsVerification | Completed | RejectedError
    target_node: UiaNodeInfo | None = None
    submit_button: UiaNodeInfo | None = None
    normalized_phone_to_type: str | None = None
    status_message: str = ""
    is_submit_click: bool = False
    is_get_code_click: bool = False
    is_remove_click: bool = False
    is_confirm_remove_click: bool = False
    is_turn_off_warning_cancel: bool = False


class TwoSvPhoneReplaceAutomationPlanner:
    """State-machine planner for replacing Google 2SV phone numbers safely."""

    GOOGLE_TWO_SV_PHONES_URL = "https://myaccount.google.com/two-step-verification/phone-numbers"
    _PHONE_TOKEN_RE = re.compile(r"(?:\+\d{1,3}[\s\-]?)?(?:[•\*]{2,}|(?:\d[\s\-]*){2,}\d)")

    @classmethod
    def _looks_like_other_phone_entry(cls, text: str, target_last4: str) -> bool:
        for m in cls._PHONE_TOKEN_RE.finditer(text or ""):
            token = m.group(0)
            digits = "".join(ch for ch in token if ch.isdigit())
            is_masked = ("•" in token or "*" in token) and len(digits) >= 2
            is_full = len(digits) >= 7
            if not is_masked and not is_full:
                continue
            if target_last4 and digits.endswith(target_last4):
                continue
            return True
        return False

    @classmethod
    def _analyze_phone_entries(
        cls, snapshot: BrowserUiaPageSnapshot, target_phone: str, target_shown_on_page: bool
    ) -> tuple[bool, UiaNodeInfo | None, int]:
        norm = PhoneChangeAutomationPlanner.normalize_phone_for_google_input(target_phone)
        target_digits = "".join(ch for ch in norm if ch.isdigit())
        target_last4 = target_digits[-4:] if len(target_digits) >= 4 else target_digits

        cand_removes: list[UiaNodeInfo] = []
        for btn in snapshot.buttons:
            if not _is_actionable(btn) or DeviceKickAutomationPlanner.is_google_account_nav_or_chrome_button(btn.name):
                continue
            if _contains_any_ci(btn.name, ("Turn off", "关闭两步验证", "停用")):
                continue
            if _contains_any_ci(btn.name, ("Remove", "Delete", "移除", "删除", "刪除", "削除", "삭제")):
                cand_removes.append(btn)

        target_order = -1
        has_other_text = False
        if snapshot.text_nodes:
            for tn in snapshot.text_nodes:
                if not (tn.text or "").strip():
                    continue
                if PhoneChangeAutomationPlanner.does_page_show_phone(tn.text, target_phone):
                    if target_order < 0:
                        target_order = tn.order_index
                    continue
                if cls._looks_like_other_phone_entry(tn.text, target_last4):
                    has_other_text = True
        elif not target_shown_on_page and cand_removes:
            has_other_text = True

        if not cand_removes:
            return (has_other_text, None, 0)

        safe_old = [
            btn
            for btn in cand_removes
            if not PhoneChangeAutomationPlanner.does_page_show_phone(btn.name, target_phone)
            and not (target_last4 and cls._PHONE_TOKEN_RE.search(btn.name) and target_last4 in btn.name)
        ]

        if target_shown_on_page:
            if not has_other_text and len(cand_removes) <= 1:
                return (False, None, len(cand_removes))
            if len(cand_removes) >= 2 and target_order >= 0:
                own_btn = None
                best_delta = 10**9
                for btn in cand_removes:
                    delta = btn.order_index - target_order
                    if 0 <= delta < best_delta:
                        best_delta = delta
                        own_btn = btn
                for btn in safe_old:
                    if btn is not own_btn:
                        return (True, btn, len(cand_removes))
            for btn in safe_old:
                if cls._looks_like_other_phone_entry(btn.name, target_last4):
                    return (True, btn, len(cand_removes))
            return (False, None, len(cand_removes))

        return (has_other_text or bool(safe_old), safe_old[0] if safe_old else None, len(cand_removes))

    @staticmethod
    def _has_bound_target_phone_button(buttons: Sequence[UiaNodeInfo], target_phone: str) -> bool:
        for btn in buttons:
            if not _is_actionable(btn) or DeviceKickAutomationPlanner.is_google_account_nav_or_chrome_button(btn.name):
                continue
            if _contains_any_ci(btn.name, ("Add", "Turn on", "Use ", "添加", "开启")):
                continue
            if PhoneChangeAutomationPlanner.does_page_show_phone(btn.name, target_phone):
                return True
        return False

    @staticmethod
    def _find_overview_phone_entry(buttons: Sequence[UiaNodeInfo], url: str) -> UiaNodeInfo | None:
        exclude = (
            "Recovery phone", "辅助电话", "辅助手机", "備援電話",
            "Turn off", "关闭", "關閉", "Passkey", "Authenticator",
            "Backup code", "Google prompt", "Delete", "Remove", "删除", "移除",
        )
        include = (
            "2-Step Verification phone", "Phone numbers", "Phone number",
            "Add a phone number", "Add phone number", "Voice or text message",
            "两步验证电话", "电话号码", "手机号", "手机号码", "语音或短信", "電話號碼", "兩步驟驗證電話",
        )
        for btn in buttons:
            if not _is_actionable(btn) or DeviceKickAutomationPlanner.is_google_account_nav_or_chrome_button(btn.name):
                continue
            if _contains_any_ci(btn.name, exclude):
                continue
            if _contains_any_ci(btn.name, include):
                return btn
        if GoogleReauthPlanner.is_my_account_path(url, "myaccount.google.com/security"):
            for btn in buttons:
                if not _is_actionable(btn) or DeviceKickAutomationPlanner.is_google_account_nav_or_chrome_button(btn.name):
                    continue
                if _contains_any_ci(btn.name, ("Recovery", "Turn off", "Turn on", "Learn more")):
                    continue
                if _contains_any_ci(btn.name, ("2-Step Verification", "两步验证", "兩步驟驗證")):
                    return btn
        return None

    @staticmethod
    def _find_add_or_change_phone(buttons: Sequence[UiaNodeInfo]) -> UiaNodeInfo | None:
        kws = (
            "Add phone number", "Add a phone number", "Add 2-Step Verification phone",
            "添加电话号码", "添加手机号", "新增電話號碼",
            "Use this phone", "Use recovery phone", "使用此电话号码",
            "Change phone", "Change", "Edit", "更改", "编辑", "修改",
        )
        for kw in kws:
            for btn in buttons:
                if not _is_actionable(btn) or DeviceKickAutomationPlanner.is_google_account_nav_or_chrome_button(btn.name):
                    continue
                if _contains_any_ci(btn.name, ("Remove", "Delete", "Turn off", "移除", "删除")):
                    continue
                if kw.lower() in btn.name.lower():
                    return btn
        return None

    @classmethod
    def decide_next_action(
        cls,
        snapshot: BrowserUiaPageSnapshot | None,
        target_phone: str,
        has_email: bool,
        has_password: bool,
        has_two_fa: bool,
        history: TwoSvPhoneHistory,
        utc_now: datetime,
        target_email: str | None = None,
    ) -> TwoSvPhoneDecision:
        normalized_input = PhoneChangeAutomationPlanner.normalize_phone_for_google_input(target_phone)
        if snapshot is None or not snapshot.has_document_tree:
            return TwoSvPhoneDecision("WaitingForPage", normalized_phone_to_type=normalized_input, status_message="🤖 正在等待 2FA 手机管理页面加载...")
        url = snapshot.address_bar_url or ""
        text = snapshot.combined_document_text or ""
        if _is_404_page(snapshot):
            return TwoSvPhoneDecision("RejectedError", normalized_phone_to_type=normalized_input, status_message="⚠ 2FA 手机页返回 404，请重试")

        on_accounts = GoogleReauthPlanner.is_accounts_google_url(url)
        if on_accounts or GoogleReauthPlanner.find_password_input(snapshot.inputs) is not None:
            reauth = _delegate_reauth(
                snapshot,
                has_email=has_email,
                has_password=has_password,
                has_two_fa=has_two_fa,
                reauth_history=history.reauth,
                utc_now=utc_now,
                allow_totp_outside_accounts=False,
                target_email=target_email,
            )
            if reauth.action in ("NeedsManualVerification", "ClickChallengeOption", "FillPassword", "FillTotp", "FillEmail"):
                return TwoSvPhoneDecision(reauth.action, reauth.target_node, reauth.submit_button if reauth.action.startswith("Fill") else None, normalized_input, reauth.status_message)
            if reauth.cooling_down:
                return TwoSvPhoneDecision("WaitingForPage", normalized_phone_to_type=normalized_input, status_message=reauth.status_message)
            if on_accounts:
                return TwoSvPhoneDecision("WaitingForPage", normalized_phone_to_type=normalized_input, status_message="🤖 正在等待 Google 身份验证...")

        explicit_phones = GoogleReauthPlanner.is_my_account_path(url, "two-step-verification/phone-numbers") or GoogleReauthPlanner.is_my_account_path(url, "two-step-verification/phone")
        top_hub = not explicit_phones and (
            GoogleReauthPlanner.is_my_account_path(url, "signinoptions/twosv")
            or GoogleReauthPlanner.is_my_account_path(url, "signinoptions/two-step-verification")
            or GoogleReauthPlanner.is_my_account_path(url, "myaccount.google.com/security")
            or (
                GoogleReauthPlanner.is_my_account_path(url, "two-step-verification")
                and not GoogleReauthPlanner.is_my_account_path(url, "two-step-verification/authenticator")
                and not GoogleReauthPlanner.is_my_account_path(url, "two-step-verification/backup-codes")
            )
        )
        other_sec = any(
            GoogleReauthPlanner.is_my_account_path(url, p)
            for p in ("signinoptions/rescuephone", "recovery/email", "signinoptions/rescueemail", "device-activity", "two-step-verification/authenticator", "two-step-verification/backup-codes")
        )
        is_ctx = explicit_phones or top_hub or (not on_accounts and not other_sec and _contains_any_ci(text, ("2-Step Verification phone", "Voice or text message", "两步验证电话", "语音或短信", "兩步驟驗證")))
        if not is_ctx:
            return TwoSvPhoneDecision("WaitingForPage", normalized_phone_to_type=normalized_input, status_message="🤖 正在打开 Google 2FA 手机设置页...")

        sms_input = PhoneChangeAutomationPlanner.find_sms_or_code_input(snapshot.inputs)
        looks_like_sms = sms_input is not None and (
            _contains_any_ci(text, ("Enter the code", "Enter code", "输入验证码", "G-", "6-digit"))
            or ("verification code" in text.lower() and _contains_any_ci(text, ("sent", "已发送")))
        )
        phone_input = PhoneChangeAutomationPlanner.find_phone_number_input(snapshot.inputs, looks_like_sms)
        has_phone_open = phone_input is not None

        if top_hub and not has_phone_open and not looks_like_sms:
            nav_btn = cls._find_overview_phone_entry(snapshot.buttons, url)
            if nav_btn is not None and history.add_or_change_clicks < 6 and (utc_now - history.last_add_or_change_click_utc).total_seconds() >= 2.5:
                return TwoSvPhoneDecision("ClickActionButton", target_node=nav_btn, normalized_phone_to_type=normalized_input, status_message=f"🤖 正在进入「{nav_btn.name}」管理 2FA 手机号...")
            return TwoSvPhoneDecision("WaitingForPage", normalized_phone_to_type=normalized_input, status_message="🤖 正在等待进入 2FA 手机号管理页...")

        if _contains_any_ci(text, ("cannot be used", "无法使用此电话号码", "此电话号码无法用于验证", "Too many failed attempts", "尝试次数过多", "Invalid phone number", "电话号码无效")):
            return TwoSvPhoneDecision("RejectedError", normalized_phone_to_type=normalized_input, status_message="⚠ Google 拒绝了该 2FA 手机号或触发频率限制，请在网页查看提示")

        if looks_like_sms and sms_input is not None:
            return TwoSvPhoneDecision(
                "WaitForSmsVerification",
                target_node=sms_input,
                submit_button=PhoneChangeAutomationPlanner.find_phone_submit_button(snapshot.buttons),
                normalized_phone_to_type=normalized_input,
                status_message=f"📱 2FA 短信验证码已发送至 {normalized_input}，请在网页输入短信验证码（验证后自动继续）",
            )

        has_turn_off_btn = (not has_phone_open and not looks_like_sms and sms_input is None and GoogleReauthPlanner.find_best_action_button_by_names(snapshot.buttons, "Turn off", "关闭", "關閉", "Turn off 2-Step Verification") is not None)
        is_turn_off = not has_phone_open and not looks_like_sms and sms_input is None and (has_turn_off_btn or _contains_any_ci(text, ("Turn off 2-Step Verification", "Turn off 2SV", "关闭两步验证", "停用兩步驟驗證")))
        if is_turn_off:
            cancel_btn = GoogleReauthPlanner.find_best_action_button_by_names(snapshot.buttons, "Cancel", "取消")
            if cancel_btn is not None:
                return TwoSvPhoneDecision("ClickActionButton", target_node=cancel_btn, normalized_phone_to_type=normalized_input, status_message="⚠ 删除原手机会关闭 2FA，正在取消并改为先添加你的手机号...", is_turn_off_warning_cancel=True)

        if history.remove_clicks > 0 and (utc_now - history.last_remove_click_utc).total_seconds() <= 12.0:
            confirm_del = GoogleReauthPlanner.find_best_action_button_by_names(snapshot.buttons, "Remove", "Delete", "OK", "确认", "确定", "移除", "删除", "刪除")
            looks_confirm = confirm_del is not None and (
                _contains_any_ci(text, ("Remove phone", "Delete phone", "Remove number", "移除电话号码", "删除电话号码", "Are you sure"))
                or GoogleReauthPlanner.find_best_action_button_by_names(snapshot.buttons, "Cancel", "取消") is not None
            )
            if looks_confirm and confirm_del is not None and history.confirm_remove_clicks < 8 and (utc_now - history.last_confirm_remove_click_utc).total_seconds() >= 2.0:
                return TwoSvPhoneDecision("ClickActionButton", target_node=confirm_del, normalized_phone_to_type=normalized_input, status_message="🤖 正在确认移除原 2FA 手机号...", is_confirm_remove_click=True)

        if phone_input is None and not looks_like_sms:
            confirm_save = PhoneChangeAutomationPlanner.find_confirm_save_button(snapshot.buttons)
            if confirm_save is not None:
                if history.submit_clicks < 6 and (utc_now - history.last_submit_click_utc).total_seconds() >= 1.5:
                    return TwoSvPhoneDecision("ClickActionButton", target_node=confirm_save, normalized_phone_to_type=normalized_input, status_message=f"🤖 正在点击「{confirm_save.name}」保存 2FA 手机号...", is_submit_click=True)
                return TwoSvPhoneDecision("WaitingForPage", normalized_phone_to_type=normalized_input, status_message="🤖 正在等待 2FA 手机号保存完成...")

            if _contains_any_ci(text, ("Verified", "已验证", "Phone number added", "已添加")):
                done_btn = GoogleReauthPlanner.find_best_action_button_by_names(snapshot.buttons, "Done", "完成", "Save", "保存")
                if done_btn is not None:
                    if (utc_now - history.last_add_or_change_click_utc).total_seconds() >= 1.5:
                        return TwoSvPhoneDecision("ClickActionButton", target_node=done_btn, normalized_phone_to_type=normalized_input, status_message="🤖 正在完成 2FA 手机号验证确认...", is_submit_click=True)
                    return TwoSvPhoneDecision("WaitingForPage", normalized_phone_to_type=normalized_input, status_message="🤖 正在等待 2FA 手机号验证确认完成...")

            get_code = GoogleReauthPlanner.find_best_action_button_by_names(snapshot.buttons, "Get code", "Send", "Send code", "获取验证码", "发送验证码", "获取代码")
            if get_code is not None:
                if history.get_code_clicks < 2 and (utc_now - history.last_get_code_click_utc).total_seconds() >= 4.0:
                    return TwoSvPhoneDecision("ClickActionButton", target_node=get_code, normalized_phone_to_type=normalized_input, status_message=f"🤖 正在自动点击「{get_code.name}」发送 2FA 短信验证码...", is_get_code_click=True)
                return TwoSvPhoneDecision("WaitingForPage", normalized_phone_to_type=normalized_input, status_message="🤖 正在等待 2FA 短信输入框出现...")
        elif phone_input is not None:
            submit_btn = PhoneChangeAutomationPlanner.find_phone_submit_button(snapshot.buttons)
            if HumanInputMotionPlanner.does_input_value_match_expected(phone_input.value, normalized_input, is_phone=True):
                if submit_btn is not None and history.submit_clicks < 6 and (utc_now - history.last_submit_click_utc).total_seconds() >= 2.2:
                    return TwoSvPhoneDecision("ClickActionButton", target_node=submit_btn, normalized_phone_to_type=normalized_input, status_message=f"🤖 2FA 手机号 {normalized_input} 已填入，正在点击「{submit_btn.name}」...", is_submit_click=True)
                return TwoSvPhoneDecision("WaitingForPage", normalized_phone_to_type=normalized_input, status_message="🤖 2FA 手机号已填入，正在等待「下一步/保存」按钮可用..." if submit_btn is None else "🤖 正在等待 2FA 短信验证弹窗...")
            if history.phone_fill_attempts < 3 and (utc_now - history.last_phone_fill_utc).total_seconds() >= 4.0:
                return TwoSvPhoneDecision("FillPhoneNumber", target_node=phone_input, submit_button=submit_btn, normalized_phone_to_type=normalized_input, status_message=f"🤖 正在向 2FA 手机添加页自动填入 {normalized_input}...")
            return TwoSvPhoneDecision("WaitingForPage", normalized_phone_to_type=normalized_input, status_message="🤖 正在等待 2FA 短信验证弹窗...")

        target_shown = PhoneChangeAutomationPlanner.does_page_show_phone(text, target_phone)
        has_other, old_remove_btn, total_remove = cls._analyze_phone_entries(snapshot, target_phone, target_shown)
        has_pending = _contains_any_ci(
            text,
            ("Pending verification", "Not verified", "Unverified", "Not used for 2-Step Verification", "No phone numbers", "You don't have any", "You haven't added", "待验证", "尚未验证", "未验证"),
        )
        has_bound_cue = _contains_any_ci(text, ("Verified", "已验证", "已驗證", "Added ", "已添加"))
        has_target_card = cls._has_bound_target_phone_button(snapshot.buttons, target_phone)
        has_confirmed_target = explicit_phones and target_shown and not has_pending and (total_remove >= 1 or (has_bound_cue and (has_target_card or history.phone_fill_attempts > 0)))

        if not has_confirmed_target:
            if not history.cancel_turn_off_triggered and old_remove_btn is not None:
                if history.remove_clicks < 8 and (utc_now - history.last_remove_click_utc).total_seconds() >= 2.8 and (utc_now - history.last_confirm_remove_click_utc).total_seconds() >= 2.8:
                    return TwoSvPhoneDecision("ClickActionButton", target_node=old_remove_btn, normalized_phone_to_type=normalized_input, status_message=f"🤖 正在点击「{old_remove_btn.name}」移除原 2FA 手机号...", is_remove_click=True)
                return TwoSvPhoneDecision("WaitingForPage", normalized_phone_to_type=normalized_input, status_message="🤖 正在等待原 2FA 手机号移除完成...")
            add_btn = cls._find_add_or_change_phone(snapshot.buttons)
            if add_btn is not None and history.add_or_change_clicks < 4 and (utc_now - history.last_add_or_change_click_utc).total_seconds() >= 3.5:
                return TwoSvPhoneDecision("ClickActionButton", target_node=add_btn, normalized_phone_to_type=normalized_input, status_message=f"🤖 正在点击「{add_btn.name}」添加你的 2FA 手机号...")
            return TwoSvPhoneDecision("WaitingForPage", normalized_phone_to_type=normalized_input, status_message="🤖 正在等待添加 2FA 手机号按钮...")

        if has_other and old_remove_btn is not None:
            if history.remove_clicks < 8 and (utc_now - history.last_remove_click_utc).total_seconds() >= 2.8 and (utc_now - history.last_confirm_remove_click_utc).total_seconds() >= 2.8:
                return TwoSvPhoneDecision("ClickActionButton", target_node=old_remove_btn, normalized_phone_to_type=normalized_input, status_message="🤖 新 2FA 手机已生效，正在移除旧手机残留...", is_remove_click=True)
            return TwoSvPhoneDecision("WaitingForPage", normalized_phone_to_type=normalized_input, status_message="🤖 正在等待旧 2FA 手机号移除完成...")

        return TwoSvPhoneDecision("Completed", normalized_phone_to_type=normalized_input, status_message=f"✓ 2FA 手机号已替换为 {target_phone}！")


# ---------------------------------------------------------------------------
# 6. RecoveryEmailChangeAutomationPlanner
# ---------------------------------------------------------------------------


@dataclass
class RecoveryEmailHistory:
    reauth: GoogleReauthHistory = field(default_factory=GoogleReauthHistory)
    edit_or_add_clicks: int = 0
    last_edit_or_add_click_utc: datetime = _UTC_MIN
    email_fill_attempts: int = 0
    last_email_fill_utc: datetime = _UTC_MIN
    email_code_box_already_focused: bool = False
    submit_clicks: int = 0
    last_submit_click_utc: datetime = _UTC_MIN


@dataclass(frozen=True)
class RecoveryEmailDecision:
    action: str  # WaitingForPage | ClickChallengeOption | FillAccountEmail | FillPassword | FillTotp | NeedsManualVerification | ClickActionButton | FillRecoveryEmail | WaitForEmailCodeVerification | SaveRecoveryEmail | RejectedError
    target_node: UiaNodeInfo | None = None
    submit_button: UiaNodeInfo | None = None
    target_recovery_email: str | None = None
    status_message: str = ""
    is_submit_click: bool = False


class RecoveryEmailChangeAutomationPlanner:
    """State-machine planner for changing/verifying Google recovery email."""

    GOOGLE_RECOVERY_EMAIL_URL = "https://myaccount.google.com/recovery/email"

    @staticmethod
    def find_email_code_input(inputs: Sequence[UiaNodeInfo]) -> UiaNodeInfo | None:
        sole = None
        cnt = 0
        for inp in inputs:
            if not inp.is_enabled or inp.is_offscreen or inp.is_password:
                continue
            if _contains_any_ci(inp.name, ("Enter the code", "Enter code", "验证码", "Code")):
                return inp
            if not _contains_any_ci(inp.name, ("email", "邮箱", "电子邮件")):
                cnt += 1
                if sole is None:
                    sole = inp
        return sole if cnt == 1 else None

    @classmethod
    def _find_recovery_email_input(cls, inputs: Sequence[UiaNodeInfo], looks_like_code_step: bool) -> UiaNodeInfo | None:
        if looks_like_code_step and cls.find_email_code_input(inputs) is not None:
            return None
        sole = None
        cnt = 0
        for inp in inputs:
            if not inp.is_enabled or inp.is_offscreen or inp.is_password:
                continue
            if _contains_any_ci(inp.name, ("code", "验证码")):
                continue
            cnt += 1
            if sole is None:
                sole = inp
            if _contains_any_ci(inp.name, ("Recovery email", "Your recovery email", "email", "辅助邮箱", "电子邮件")):
                return inp
        return sole if (not looks_like_code_step and cnt == 1) else None

    @staticmethod
    def find_email_submit_button(buttons: Sequence[UiaNodeInfo]) -> UiaNodeInfo | None:
        return GoogleReauthPlanner.find_best_action_button_by_names(
            buttons, "Save", "保存", "儲存", "Next", "下一步", "Continue", "继续", "Verify", "验证", "驗證"
        )

    @staticmethod
    def _find_open_edit_email(buttons: Sequence[UiaNodeInfo]) -> UiaNodeInfo | None:
        kws = ("Add a recovery email", "Add recovery email", "添加辅助邮箱", "新增備援電子郵件", "Edit recovery email", "编辑辅助邮箱", "Edit", "编辑", "更改", "修改")
        for kw in kws:
            for btn in buttons:
                if not _is_actionable(btn) or DeviceKickAutomationPlanner.is_google_account_nav_or_chrome_button(btn.name):
                    continue
                if _contains_any_ci(btn.name, ("Delete", "Remove", "删除", "移除")):
                    continue
                if kw.lower() in btn.name.lower():
                    return btn
        return None

    @classmethod
    def decide_next_action(
        cls,
        snapshot: BrowserUiaPageSnapshot | None,
        target_recovery_email: str,
        has_account_email: bool,
        has_password: bool,
        has_two_fa: bool,
        history: RecoveryEmailHistory,
        utc_now: datetime,
        target_email: str | None = None,
    ) -> RecoveryEmailDecision:
        if snapshot is None or not snapshot.has_document_tree:
            return RecoveryEmailDecision("WaitingForPage", status_message="🤖 正在等待辅助邮箱设置页面加载...")
        url = snapshot.address_bar_url or ""
        text = snapshot.combined_document_text or ""
        normalized_target = (target_recovery_email or "").strip()

        if _is_404_page(snapshot):
            return RecoveryEmailDecision("RejectedError", target_recovery_email=normalized_target, status_message="⚠ 辅助邮箱页面返回 404，请重试")

        on_accounts = GoogleReauthPlanner.is_accounts_google_url(url)
        if on_accounts or GoogleReauthPlanner.find_password_input(snapshot.inputs) is not None:
            reauth = _delegate_reauth(
                snapshot,
                has_email=has_account_email,
                has_password=has_password,
                has_two_fa=has_two_fa,
                reauth_history=history.reauth,
                utc_now=utc_now,
                allow_totp_outside_accounts=False,
                target_email=target_email,
            )
            if reauth.action in ("NeedsManualVerification", "ClickChallengeOption", "FillPassword", "FillTotp"):
                return RecoveryEmailDecision(reauth.action, reauth.target_node, reauth.submit_button if reauth.action.startswith("Fill") else None, normalized_target, reauth.status_message)
            if reauth.action == "FillEmail":
                return RecoveryEmailDecision("FillAccountEmail", reauth.target_node, reauth.submit_button, normalized_target, reauth.status_message)
            if reauth.cooling_down:
                return RecoveryEmailDecision("WaitingForPage", target_recovery_email=normalized_target, status_message=reauth.status_message)
            if on_accounts:
                return RecoveryEmailDecision("WaitingForPage", target_recovery_email=normalized_target, status_message="🤖 正在等待 Google 身份验证...")

        other_sec = any(
            GoogleReauthPlanner.is_my_account_path(url, p)
            for p in ("signinoptions/rescuephone", "two-step-verification", "signinoptions/twosv", "signinoptions/two-step-verification", "device-activity")
        )
        is_ctx = (
            GoogleReauthPlanner.is_my_account_path(url, "recovery/email")
            or GoogleReauthPlanner.is_my_account_path(url, "signinoptions/rescueemail")
            or (not on_accounts and not other_sec and _contains_any_ci(text, ("Recovery email", "辅助邮箱", "備援電子郵件")))
        )
        if not is_ctx:
            return RecoveryEmailDecision("WaitingForPage", target_recovery_email=normalized_target, status_message="🤖 正在打开 Google 辅助邮箱设置页...")

        if _contains_any_ci(text, ("Enter a valid email", "请输入有效的电子邮件地址", "cannot be the same as", "cannot be used", "Too many failed attempts", "尝试次数过多")):
            return RecoveryEmailDecision("RejectedError", target_recovery_email=normalized_target, status_message="⚠ Google 提示该辅助邮箱无效或触发限制，请在网页查看提示")

        looks_like_code = _contains_any_ci(
            text, ("Verify your recovery email", "Enter the code", "Enter code", "verification code", "sent a verification code", "输入验证码", "验证您的辅助邮箱", "已向您的邮箱", "6-digit")
        )
        if looks_like_code:
            code_in = cls.find_email_code_input(snapshot.inputs)
            if code_in is not None:
                return RecoveryEmailDecision(
                    "WaitForEmailCodeVerification",
                    target_node=code_in,
                    submit_button=cls.find_email_submit_button(snapshot.buttons),
                    target_recovery_email=normalized_target,
                    status_message=f"📧 邮箱验证码已发送至 {normalized_target}，请查收邮件并在网页输入验证码（验证后自动保存）",
                )

        if _contains_any_ci(text, ("Verified", "已验证", "Recovery email updated", "已更新")):
            done_btn = GoogleReauthPlanner.find_best_action_button_by_names(snapshot.buttons, "Done", "完成")
            if done_btn is not None and (utc_now - history.last_edit_or_add_click_utc).total_seconds() >= 2.0:
                return RecoveryEmailDecision("ClickActionButton", target_node=done_btn, target_recovery_email=normalized_target, status_message="🤖 正在完成辅助邮箱验证确认...")

        email_in = cls._find_recovery_email_input(snapshot.inputs, looks_like_code)
        if email_in is not None:
            submit_btn = cls.find_email_submit_button(snapshot.buttons)
            if HumanInputMotionPlanner.does_input_value_match_expected(email_in.value, normalized_target, is_phone=False):
                if submit_btn is not None and history.submit_clicks < 5 and (utc_now - history.last_submit_click_utc).total_seconds() >= 2.2:
                    return RecoveryEmailDecision("ClickActionButton", target_node=submit_btn, target_recovery_email=normalized_target, status_message=f"🤖 辅助邮箱 {normalized_target} 已填入，正在点击「{submit_btn.name}」...", is_submit_click=True)
                return RecoveryEmailDecision("WaitingForPage", target_recovery_email=normalized_target, status_message="🤖 辅助邮箱已填入，正在等待「下一步/保存」按钮可用..." if submit_btn is None else "🤖 正在等待辅助邮箱验证弹窗...")
            if history.email_fill_attempts < 3 and (utc_now - history.last_email_fill_utc).total_seconds() >= 4.0:
                return RecoveryEmailDecision("FillRecoveryEmail", target_node=email_in, submit_button=submit_btn, target_recovery_email=normalized_target, status_message=f"🤖 正在自动填入辅助邮箱 {normalized_target}...")
            return RecoveryEmailDecision("WaitingForPage", target_recovery_email=normalized_target, status_message="🤖 正在等待辅助邮箱验证弹窗...")

        has_unverified = _contains_any_ci(text, ("Pending verification", "Unverified", "待验证", "尚未验证"))
        if normalized_target and normalized_target.lower() in text.lower() and not has_unverified:
            return RecoveryEmailDecision("SaveRecoveryEmail", target_recovery_email=normalized_target, status_message=f"✓ 检测到辅助邮箱 {normalized_target} 已绑定验证，正在保存...")

        edit_btn = cls._find_open_edit_email(snapshot.buttons)
        if edit_btn is not None and history.edit_or_add_clicks < 3 and (utc_now - history.last_edit_or_add_click_utc).total_seconds() >= 4.0:
            return RecoveryEmailDecision("ClickActionButton", target_node=edit_btn, target_recovery_email=normalized_target, status_message=f"🤖 正在自动点击「{edit_btn.name}」...")

        return RecoveryEmailDecision("WaitingForPage", target_recovery_email=normalized_target, status_message="🤖 正在检测辅助邮箱设置页面状态...")


__all__ = [
    "HumanInputMotionPlanner",
    "BackupCodeAutoHistory",
    "BackupCodeAutoDecision",
    "BackupCodeAutomationPlanner",
    "DeviceKickHistory",
    "DeviceKickDecision",
    "DeviceKickAutomationPlanner",
    "PhoneChangeHistory",
    "PhoneChangeDecision",
    "PhoneChangeAutomationPlanner",
    "TwoFaRotateHistory",
    "TwoFaRotateDecision",
    "TwoFaRotateAutomationPlanner",
    "TwoSvPhoneHistory",
    "TwoSvPhoneDecision",
    "TwoSvPhoneReplaceAutomationPlanner",
    "RecoveryEmailHistory",
    "RecoveryEmailDecision",
    "RecoveryEmailChangeAutomationPlanner",
]
