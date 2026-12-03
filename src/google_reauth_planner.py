"""Pure state-machine planners for Google Sign-In, Reauth, Speedbump, and OAuth Consent automation.

Shared cleanly between Headless CDP automation and Win32 UIAutomation with zero OS dependencies.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
import re
from typing import Sequence

CONTROL_TYPE_BUTTON = 50000
CONTROL_TYPE_CHECKBOX = 50002
CONTROL_TYPE_EDIT = 50004
CONTROL_TYPE_HYPERLINK = 50005
CONTROL_TYPE_TEXT = 50020


@dataclass(frozen=True)
class UiaNodeInfo:
    control_type_id: int
    name: str = ""
    automation_id: str = ""
    value: str = ""
    is_password: bool = False
    is_enabled: bool = True
    is_offscreen: bool = False
    has_keyboard_focus: bool = False
    rect: tuple[int, int, int, int] = (0, 0, 1, 1)  # x, y, w, h
    order_index: int = 0
    is_checked: bool | None = None


@dataclass(frozen=True)
class UiaTextNode:
    text: str
    order_index: int


@dataclass
class BrowserUiaPageSnapshot:
    window_title: str = ""
    address_bar_url: str = ""
    has_document_tree: bool = False
    combined_document_text: str = ""
    buttons: list[UiaNodeInfo] = field(default_factory=list)
    inputs: list[UiaNodeInfo] = field(default_factory=list)
    text_nodes: list[UiaTextNode] = field(default_factory=list)
    walked_node_count: int = 0
    walk_elapsed_ms: int = 0
    walk_truncated: bool = False


@dataclass
class GoogleReauthHistory:
    email_attempts: int = 0
    last_email_attempt_utc: datetime = field(default_factory=lambda: datetime.min.replace(tzinfo=timezone.utc))
    password_attempts: int = 0
    last_password_attempt_utc: datetime = field(default_factory=lambda: datetime.min.replace(tzinfo=timezone.utc))
    totp_attempts: int = 0
    last_totp_attempt_utc: datetime = field(default_factory=lambda: datetime.min.replace(tzinfo=timezone.utc))
    challenge_option_clicks: int = 0
    last_challenge_option_click_utc: datetime = field(default_factory=lambda: datetime.min.replace(tzinfo=timezone.utc))
    recovery_email_attempts: int = 0
    last_recovery_email_attempt_utc: datetime = field(default_factory=lambda: datetime.min.replace(tzinfo=timezone.utc))


@dataclass(frozen=True)
class GoogleReauthDecision:
    action: str  # None | FillEmail | FillPassword | FillTotp | ClickChallengeOption | NeedsManualVerification | FillRecoveryEmail
    target_node: UiaNodeInfo | None = None
    submit_button: UiaNodeInfo | None = None
    cooling_down: bool = False
    status_message: str = ""


@dataclass
class GoogleOAuthAutoHistory:
    reauth: GoogleReauthHistory = field(default_factory=GoogleReauthHistory)
    consent_check_clicks: int = 0
    last_consent_check_click_utc: datetime = field(default_factory=lambda: datetime.min.replace(tzinfo=timezone.utc))
    consent_approve_clicks: int = 0
    last_consent_approve_click_utc: datetime = field(default_factory=lambda: datetime.min.replace(tzinfo=timezone.utc))
    speedbump_clicks: int = 0
    last_speedbump_click_utc: datetime = field(default_factory=lambda: datetime.min.replace(tzinfo=timezone.utc))
    scroll_down_count: int = 0
    last_scroll_down_utc: datetime = field(default_factory=lambda: datetime.min.replace(tzinfo=timezone.utc))
    consecutive_completed_polls: int = 0


@dataclass(frozen=True)
class GoogleOAuthAutoDecision:
    action: str
    target_node: UiaNodeInfo | None = None
    submit_button: UiaNodeInfo | None = None
    status_message: str = ""


_ACCOUNT_CHOOSER_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")


class GoogleReauthPlanner:
    """Shared Google sign-in / password / TOTP / prompt-bypass / recovery email planner."""

    @staticmethod
    def with_english_locale(url: str | None) -> str:
        if not url or not url.strip():
            return ""
        trimmed = url.strip()
        without_frag, hash_sep, frag = trimmed.partition("#")
        frag_part = hash_sep + frag if hash_sep else ""
        if "?" in without_frag:
            query = without_frag.split("?", 1)[1].lower()
            if query.startswith("hl=") or "&hl=" in query:
                return trimmed
            return without_frag + "&hl=en" + frag_part
        return without_frag + "?hl=en" + frag_part

    @staticmethod
    def strip_query_and_fragment(url: str | None) -> str:
        if not url or not url.strip():
            return ""
        trimmed = url.strip()
        cut = min(
            [idx for idx in (trimmed.find("?"), trimmed.find("#")) if idx >= 0],
            default=-1,
        )
        return trimmed[:cut] if cut >= 0 else trimmed

    @classmethod
    def is_accounts_google_url(cls, url: str | None) -> bool:
        return "accounts.google.com" in cls.strip_query_and_fragment(url).lower()

    @classmethod
    def is_my_account_path(cls, url: str | None, path_fragment: str) -> bool:
        if not url or not path_fragment or cls.is_accounts_google_url(url):
            return False
        return path_fragment.lower() in cls.strip_query_and_fragment(url).lower()

    @staticmethod
    def _normalize_email(email: str) -> str:
        s = (email or "").strip().lower()
        if "@" not in s:
            return s
        local, domain = s.split("@", 1)
        if domain == "googlemail.com":
            domain = "gmail.com"
        if domain == "gmail.com":
            local = local.replace(".", "")
        return f"{local}@{domain}"

    @classmethod
    def matches_action_button_label(
        cls, raw_button_name: str | None, target_keyword: str | None, exclude_negative: bool = True
    ) -> bool:
        if not raw_button_name or not raw_button_name.strip() or not target_keyword or not target_keyword.strip():
            return False
        trimmed_raw = raw_button_name.strip()
        if len(trimmed_raw) > 48:
            return False
        cleaned = trimmed_raw.rstrip(".。!！").strip()
        target = target_keyword.strip().rstrip(".。!！")
        if not cleaned or not target:
            return False
        clow, tlow = cleaned.lower(), target.lower()
        if clow == tlow:
            return True

        if exclude_negative:
            is_cancel_or_back = tlow in (
                "cancel", "取消", "キャンセル", "취소", "back", "戻る", "뒤로"
            ) or tlow.startswith(("back ", "返回"))
            if not is_cancel_or_back:
                for bad in (
                    "cancel", "取消", "learn more", "help", "privacy", "terms",
                    "turn off", "delete", "remove", "删除", "移除", "forgot", "忘记",
                ):
                    if bad in clow:
                        return False

        if clow == f"{tlow} button" or clow.startswith(f"{tlow} "):
            return True
        if any(ord(ch) > 0x7F for ch in target) and len(target) >= 2 and clow.startswith(tlow):
            return True
        return False

    @classmethod
    def find_best_action_button_by_names(
        cls, buttons: Sequence[UiaNodeInfo], *names: str
    ) -> UiaNodeInfo | None:
        if not buttons or not names:
            return None
        for target in names:
            norm_t = target.strip().rstrip(".。!！").lower()
            exact_last = None
            for btn in buttons:
                if not btn.is_enabled or btn.is_offscreen or not btn.name.strip():
                    continue
                cleaned = btn.name.strip().rstrip(".。!！").strip().lower()
                if cleaned == norm_t:
                    exact_last = btn
            if exact_last is not None:
                return exact_last

        for target in names:
            label_last = None
            for btn in buttons:
                if not btn.is_enabled or btn.is_offscreen or not btn.name.strip():
                    continue
                if cls.matches_action_button_label(btn.name, target):
                    label_last = btn
            if label_last is not None:
                return label_last
        return None

    @classmethod
    def find_submit_button(cls, buttons: Sequence[UiaNodeInfo]) -> UiaNodeInfo | None:
        return cls.find_best_action_button_by_names(
            buttons,
            "Next", "下一步", "繼續", "次へ", "다음", "Далее", "Siguiente", "Suivant", "Weiter",
            "Verify", "验证", "驗證",
        )

    @classmethod
    def find_password_input(cls, inputs: Sequence[UiaNodeInfo]) -> UiaNodeInfo | None:
        for inp in inputs:
            if not inp.is_enabled or inp.is_offscreen:
                continue
            if inp.is_password:
                return inp
            low = inp.name.lower()
            if (
                "enter your password" in low
                or "输入您的密码" in inp.name
                or "password" in low
                or "密码" in inp.name
            ):
                return inp
        return None

    @classmethod
    def find_totp_input(
        cls,
        inputs: Sequence[UiaNodeInfo],
        url: str,
        text: str,
        allow_outside_accounts_host: bool = True,
    ) -> UiaNodeInfo | None:
        on_accounts = cls.is_accounts_google_url(url)
        low_text = (text or "").lower()
        explicit_auth = (
            "google authenticator" in low_text
            or "authenticator app" in low_text
            or "身份验证器" in (text or "")
        )
        if not allow_outside_accounts_host and not on_accounts and not explicit_auth:
            return None
        is_totp_url = "challenge/totp" in cls.strip_query_and_fragment(url).lower()
        is_totp_text = (
            explicit_auth
            or "6-digit" in low_text
            or "6 位数" in (text or "")
            or "2-step verification" in low_text
            or "两步验证" in (text or "")
        )
        if not is_totp_url and not is_totp_text:
            return None

        visible_non_pwd: list[UiaNodeInfo] = []
        for inp in inputs:
            if not inp.is_enabled or inp.is_offscreen or inp.is_password:
                continue
            visible_non_pwd.append(inp)
            low_n = inp.name.lower()
            if (
                "enter code" in low_n
                or "输入验证码" in inp.name
                or "code" in low_n
                or "验证码" in inp.name
            ):
                return inp
        if is_totp_url and len(visible_non_pwd) == 1:
            return visible_non_pwd[0]
        return None

    @classmethod
    def find_recovery_email_input(
        cls, inputs: Sequence[UiaNodeInfo], url: str, text: str
    ) -> UiaNodeInfo | None:
        base_url = cls.strip_query_and_fragment(url).lower()
        is_kpe = "challenge/kpe" in base_url
        low_t = (text or "").lower()
        is_rec_text = any(
            k in low_t
            for k in ("confirm your recovery email", "enter recovery email", "enter your recovery email")
        ) or any(k in (text or "") for k in ("确认您的辅助邮箱", "输入您的辅助邮箱", "確認您的備援電子郵件"))
        if not is_kpe and not is_rec_text:
            return None
        visible_non_pwd: list[UiaNodeInfo] = []
        for inp in inputs:
            if not inp.is_enabled or inp.is_offscreen or inp.is_password:
                continue
            visible_non_pwd.append(inp)
            low_n = inp.name.lower()
            if (
                "enter recovery" in low_n
                or "recovery email" in low_n
                or "email" in low_n
                or any(k in inp.name for k in ("辅助邮箱", "備援電子郵件", "邮箱"))
            ):
                return inp
        if is_kpe and len(visible_non_pwd) == 1:
            return visible_non_pwd[0]
        return None

    @staticmethod
    def find_email_input(inputs: Sequence[UiaNodeInfo]) -> UiaNodeInfo | None:
        for inp in inputs:
            if not inp.is_enabled or inp.is_offscreen or inp.is_password:
                continue
            low_n = inp.name.lower()
            if (
                "email or phone" in low_n
                or "enter your email" in low_n
                or any(k in inp.name for k in ("电子邮件", "邮箱", "電子郵件", "メールアドレス", "이메일"))
            ):
                return inp
        return None

    @classmethod
    def is_manual_challenge_page(
        cls, url: str, text: str, inputs: Sequence[UiaNodeInfo]
    ) -> bool:
        base_low = cls.strip_query_and_fragment(url).lower()
        if any(p in base_low for p in ("challenge/iap", "challenge/ipp", "/signin/rejected", "/uplevelingstep")):
            return True
        low_t = (text or "").lower()
        if (
            "couldn't sign you in" in low_t
            or "couldn’t sign you in" in low_t
            or "无法让您登录" in (text or "")
            or "recaptcha" in low_t
            or "人机身份验证" in (text or "")
        ):
            return True
        is_phone_settings = any(
            cls.is_my_account_path(url, p)
            for p in (
                "signinoptions/rescuephone",
                "myaccount.google.com/phone",
                "two-step-verification/phone-numbers",
                "two-step-verification/phone",
                "signinoptions/twosv",
                "signinoptions/two-step-verification",
            )
        )
        has_phone_prompt = "enter a phone number" in low_t or "输入电话号码" in (text or "")
        return not is_phone_settings and has_phone_prompt and cls.find_password_input(inputs) is None

    @staticmethod
    def _find_more_ways_button(buttons: Sequence[UiaNodeInfo]) -> UiaNodeInfo | None:
        keywords = (
            "More ways to verify", "Try another way", "更多验证方式", "尝试其他方式",
            "改用其他方式验证", "改用其他方式", "试试其他方式", "更多驗證方式", "嘗試其他方式",
            "別の方法を試す", "他の確認方法", "다른 방법 시도", "Другой способ",
            "Probar de otra manera", "Autre méthode", "Andere Methode",
        )
        for btn in buttons:
            if not btn.is_enabled or btn.is_offscreen or not btn.name.strip():
                continue
            low = btn.name.lower()
            if any(k.lower() in low for k in keywords):
                return btn
        return None

    @staticmethod
    def _find_preferred_challenge_option(
        buttons: Sequence[UiaNodeInfo], has_2fa: bool, has_pwd: bool, has_rec: bool
    ) -> tuple[UiaNodeInfo | None, str]:
        if has_2fa:
            for btn in buttons:
                if not btn.is_enabled or btn.is_offscreen or not btn.name.strip():
                    continue
                if "learn more" in btn.name.lower() or "了解详情" in btn.name:
                    continue
                if any(k in btn.name.lower() for k in ("authenticator",)) or any(
                    k in btn.name for k in ("身份验证器", "动态口令", "驗證器")
                ):
                    return btn, "🤖 正在选择 2FA 身份验证器验证..."
        if has_pwd:
            for btn in buttons:
                if not btn.is_enabled or btn.is_offscreen or not btn.name.strip():
                    continue
                n = btn.name.strip()
                nl = n.lower()
                if any(b in nl for b in ("forgot", "learn more")) or any(b in n for b in ("忘记", "了解详情")):
                    continue
                if (
                    "enter your password" in nl
                    or "confirm your password" in nl
                    or nl == "password"
                    or any(k in n for k in ("输入您的密码", "使用密码"))
                    or n == "密码"
                ):
                    return btn, "🤖 正在选择密码验证..."
        if has_rec:
            for btn in buttons:
                if not btn.is_enabled or btn.is_offscreen or not btn.name.strip():
                    continue
                n = btn.name.strip()
                nl = n.lower()
                if "learn more" in nl or "了解详情" in n:
                    continue
                if (
                    "confirm your recovery email" in nl
                    or "enter your recovery email" in nl
                    or any(k in n for k in ("确认您的辅助邮箱", "确认辅助邮箱", "確認您的備援電子郵件"))
                ):
                    return btn, "🤖 正在选择辅助邮箱确认验证..."
        return None, ""

    @staticmethod
    def _is_excluded_chooser_button(name: str) -> bool:
        t = (name or "").strip()
        if not t:
            return True
        tl = t.lower()
        for kw in (
            "help", "privacy", "terms", "learn more", "switch account", "selected.",
            "remove account", "remove an account",
            "帮助", "隐私", "条款", "了解详情", "切换账号", "切換帳戶",
            "ヘルプ", "プライバシー", "規約", "도움말", "개인정보",
            "移除", "删除", "刪除", "削除", "삭제", "удалить", "quitar", "eliminar", "supprimer", "entfernen",
        ):
            if kw in tl:
                return True
        return tl.startswith("remove ")

    @classmethod
    def _find_account_chooser_option(
        cls, buttons: Sequence[UiaNodeInfo], target_email: str | None, has_email: bool
    ) -> tuple[UiaNodeInfo | None, str, bool]:
        use_another_kws = (
            "use another account", "使用其他账号", "使用其他帐户", "使用其他帳戶", "使用其他帳號",
            "別のアカウントを使用", "다른 계정 사용", "использовать другой аккаунт",
            "сменить аккаунт", "usar otra cuenta", "utiliser un autre compte", "anderes konto verwenden",
        )
        account_btns: list[tuple[UiaNodeInfo, list[str]]] = []
        use_another_btn: UiaNodeInfo | None = None

        for btn in buttons:
            if not btn.is_enabled or btn.is_offscreen or not btn.name.strip():
                continue
            if cls._is_excluded_chooser_button(btn.name):
                continue
            emails = _ACCOUNT_CHOOSER_EMAIL_RE.findall(btn.name)
            if emails:
                account_btns.append((btn, emails))
                continue
            if use_another_btn is None and any(kw in btn.name.lower() for kw in use_another_kws):
                use_another_btn = btn

        if target_email and target_email.strip():
            trimmed = target_email.strip()
            for btn, emails in account_btns:
                if any(em.lower() == trimmed.lower() for em in emails):
                    return btn, f"🤖 检测到账号选择页，自动选择 {trimmed} 继续登录...", False
            norm_t = cls._normalize_email(trimmed)
            for btn, emails in account_btns:
                if any(cls._normalize_email(em) == norm_t for em in emails):
                    return btn, f"🤖 检测到账号选择页，自动选择 {trimmed} 继续登录...", False
            if has_email and use_another_btn is not None:
                return use_another_btn, "🤖 账号选择页未列出当前账号，自动点击「Use another account」...", False
            if account_btns:
                return None, "⚠ 账号选择页未找到当前目标账号，请手动选择或登录...", True
            return None, "🤖 正在等待账号选择列表加载...", False

        if len(account_btns) == 1:
            return account_btns[0][0], "🤖 检测到账号选择页，自动选择账号继续登录...", False
        if not account_btns and has_email and use_another_btn is not None:
            return use_another_btn, "🤖 检测到账号选择页，自动点击「Use another account」...", False
        if len(account_btns) > 1:
            return None, "⚠ 账号选择页存在多个账号，请手动选择目标账号...", True
        return None, "🤖 正在等待账号选择列表加载...", False

    @classmethod
    def decide_reauth(
        cls,
        snapshot: BrowserUiaPageSnapshot,
        has_email: bool,
        has_password: bool,
        has_two_fa: bool,
        history: GoogleReauthHistory,
        utc_now: datetime,
        allow_totp_outside_accounts_host: bool = True,
        target_email: str | None = None,
        has_recovery_email: bool = False,
    ) -> GoogleReauthDecision:
        url = snapshot.address_bar_url or ""
        base_url = cls.strip_query_and_fragment(url).lower()
        text = snapshot.combined_document_text or ""
        low_text = text.lower()

        if cls.is_manual_challenge_page(url, text, snapshot.inputs):
            return GoogleReauthDecision(
                "NeedsManualVerification",
                status_message="⚠ 检测到额外验证，请手动通过后将自动继续...",
            )

        if (
            "challenge/selection" in base_url
            or any(
                k in low_text
                for k in (
                    "choose how you want to sign in",
                    "choose how you’ll sign in",
                    "choose how you'll sign in",
                    "select a way to verify",
                    "choose how to verify",
                )
            )
            or "选择验证方式" in text
            or "选择登录方式" in text
        ):
            opt_btn, opt_msg = cls._find_preferred_challenge_option(
                snapshot.buttons, has_two_fa, has_password, has_recovery_email
            )
            if opt_btn is not None:
                if (
                    history.challenge_option_clicks < 5
                    and (utc_now - history.last_challenge_option_click_utc).total_seconds() >= 3.5
                ):
                    return GoogleReauthDecision("ClickChallengeOption", opt_btn, None, False, opt_msg)
                return GoogleReauthDecision("None", cooling_down=True, status_message="🤖 正在等待验证方式界面加载...")
            return GoogleReauthDecision(
                "NeedsManualVerification", status_message="⚠ 未找到可用的 2FA/密码验证选项，请手动完成验证..."
            )

        if (
            any(p in base_url for p in ("challenge/dp", "challenge/az", "challenge/pk", "challenge/sk"))
            or any(k in low_text for k in ("tap yes", "google prompt", "check your ", "use your passkey"))
            or any(k in text for k in ("点按「是」", "点击「是」", "使用通行密钥"))
        ):
            if has_two_fa or has_password or has_recovery_email:
                more_btn = cls._find_more_ways_button(snapshot.buttons)
                if more_btn is not None:
                    if (
                        history.challenge_option_clicks < 5
                        and (utc_now - history.last_challenge_option_click_utc).total_seconds() >= 3.5
                    ):
                        return GoogleReauthDecision(
                            "ClickChallengeOption",
                            more_btn,
                            None,
                            False,
                            "🤖 检测到旧设备推送验证，自动点击「More ways to verify」切 2FA...",
                        )
                    return GoogleReauthDecision("None", cooling_down=True, status_message="🤖 正在切换验证方式列表...")
            return GoogleReauthDecision(
                "NeedsManualVerification",
                status_message="⚠ 需通过旧设备推送或手动切换验证方式，完成后将自动继续...",
            )

        has_auth_input = (
            cls.find_password_input(snapshot.inputs) is not None
            or cls.find_email_input(snapshot.inputs) is not None
            or cls.find_totp_input(snapshot.inputs, url, text, False) is not None
        )
        is_chooser_url = any(
            p in base_url for p in ("/accountchooser", "/oauthchooseaccount", "/chooseaccount")
        )
        is_chooser_text = cls.is_accounts_google_url(url) and (
            "choose an account" in low_text
            or any(
                k in text
                for k in (
                    "选择账号", "选择帐户", "選擇帳戶", "選擇帳號",
                    "アカウントの選択", "계정 선택",
                )
            )
            or any(
                k in low_text
                for k in (
                    "выберите аккаунт", "elegir una cuenta", "elige una cuenta",
                    "sélectionner un compte", "choisir un compte", "konto auswählen",
                )
            )
        )
        if not has_auth_input and (is_chooser_url or is_chooser_text):
            cbtn, cmsg, need_manual = cls._find_account_chooser_option(
                snapshot.buttons, target_email, has_email
            )
            if cbtn is not None:
                if (
                    history.challenge_option_clicks < 5
                    and (utc_now - history.last_challenge_option_click_utc).total_seconds() >= 3.5
                ):
                    return GoogleReauthDecision("ClickChallengeOption", cbtn, None, False, cmsg)
                return GoogleReauthDecision("None", cooling_down=True, status_message="🤖 正在等待账号选择跳转...")
            if need_manual:
                return GoogleReauthDecision("NeedsManualVerification", status_message=cmsg)
            return GoogleReauthDecision("None", cooling_down=True, status_message=cmsg)

        submit_btn = cls.find_submit_button(snapshot.buttons)

        if has_password:
            pwd_in = cls.find_password_input(snapshot.inputs)
            if pwd_in is not None:
                if (
                    history.password_attempts < 2
                    and (utc_now - history.last_password_attempt_utc).total_seconds() >= 7.0
                ):
                    return GoogleReauthDecision(
                        "FillPassword", pwd_in, submit_btn, False, "🤖 正在自动通过密码验证..."
                    )
                return GoogleReauthDecision("None", cooling_down=True, status_message="🤖 正在等待密码验证响应...")

        if has_two_fa:
            totp_in = cls.find_totp_input(
                snapshot.inputs, url, text, allow_totp_outside_accounts_host
            )
            if totp_in is not None:
                if (
                    history.totp_attempts < 2
                    and (utc_now - history.last_totp_attempt_utc).total_seconds() >= 9.0
                ):
                    return GoogleReauthDecision(
                        "FillTotp", totp_in, submit_btn, False, "🤖 正在自动通过 2FA 验证..."
                    )
                return GoogleReauthDecision("None", cooling_down=True, status_message="🤖 正在等待 2FA 验证响应...")

        if has_recovery_email:
            rec_in = cls.find_recovery_email_input(snapshot.inputs, url, text)
            if rec_in is not None:
                if (
                    history.recovery_email_attempts < 2
                    and (utc_now - history.last_recovery_email_attempt_utc).total_seconds() >= 7.0
                ):
                    return GoogleReauthDecision(
                        "FillRecoveryEmail", rec_in, submit_btn, False, "🤖 正在自动填入辅助邮箱完成验证..."
                    )
                return GoogleReauthDecision("None", cooling_down=True, status_message="🤖 正在等待辅助邮箱验证响应...")

        if has_email and any(
            p in base_url
            for p in (
                "signin/identifier", "/identifier", "servicelogin",
                "addsession", "interactivelogin", "/o/oauth2/", "/signin/oauth",
            )
        ):
            em_in = cls.find_email_input(snapshot.inputs)
            if em_in is not None:
                if (
                    history.email_attempts < 2
                    and (utc_now - history.last_email_attempt_utc).total_seconds() >= 7.0
                ):
                    return GoogleReauthDecision(
                        "FillEmail", em_in, submit_btn, False, "🤖 正在自动填入登录邮箱..."
                    )
                return GoogleReauthDecision("None", cooling_down=True, status_message="🤖 正在等待登录跳转...")

        return GoogleReauthDecision("None")


class GoogleOAuthLoginAutomationPlanner:
    """End-to-end Google Sign-In + OAuth 2.0 Consent automation planner."""

    SELECT_ALL_KEYWORDS = (
        "Select all", "全选", "全選", "すべて選択", "모두 선택",
        "Выбрать все", "Seleccionar todo", "Tout sélectionner", "Alle auswählen",
    )
    NON_SCOPE_EXCLUSIONS = (
        "show password", "显示密码", "顯示密碼", "don't ask", "don’t ask",
        "不再询问", "不再詢問", "remember", "stay signed in", "保持登录",
    )
    OAUTH_APPROVE_BUTTONS = (
        "Allow", "Continue", "允许", "允許", "继续", "繼續", "許可", "続行",
        "허용", "계속", "Разрешить", "Продолжить", "Permitir", "Continuar",
        "Autoriser", "Continuer", "Zulassen", "Weiter",
    )
    FIRST_PARTY_SIGNIN_BUTTONS = (
        "Sign in", "登录", "登入", "ログイン", "로그인", "Войти",
        "Iniciar sesión", "Se connecter", "Anmelden", "Confirm", "确认", "確認",
    )
    SPEEDBUMP_DISMISS_BUTTONS = (
        "Not now", "暂时不用", "暫時不用", "Skip", "跳过", "跳過", "No thanks", "不用了",
        "Confirm", "确认", "確認", "I understand", "我了解", "我明白了",
        "Done", "完成", "Got it", "知道了", "後で", "나중에", "Не сейчас",
    )

    @staticmethod
    def is_loopback_oauth_callback_url(url: str | None) -> bool:
        if not url or not url.strip():
            return False
        base = GoogleReauthPlanner.strip_query_and_fragment(url).lower()
        return (
            base.startswith("http://127.0.0.1:") or base.startswith("http://localhost:")
        ) and "/oauth2callback" in base

    @staticmethod
    def is_oauth_error_context(url: str | None, text: str | None) -> bool:
        base = GoogleReauthPlanner.strip_query_and_fragment(url).lower()
        if "/signin/oauth/error" in base or "/o/oauth2/error" in base:
            return True
        if not GoogleReauthPlanner.is_accounts_google_url(url):
            return False
        doc = (text or "").lower()
        return any(
            k in doc
            for k in ("access blocked", "authorization error", "error 400:", "error 403:", "授权错误", "访问已被阻止")
        )

    @staticmethod
    def is_oauth_first_party_native_context(url: str | None, text: str | None) -> bool:
        base = GoogleReauthPlanner.strip_query_and_fragment(url).lower()
        if any(
            p in base
            for p in ("/signin/oauth/v3/firstparty", "/signin/oauth/v2/firstparty", "/signin/oauth/firstparty")
        ):
            return True
        if not GoogleReauthPlanner.is_accounts_google_url(url):
            return False
        doc = text or ""
        dl = doc.lower()
        return (
            "make sure that you downloaded this app from google" in dl
            or "don't sign in to " in dl
            or "don’t sign in to " in dl
            or "请确保您是从 google 下载" in dl
            or "請確認您是從 google 下載" in dl
            or "google からこのアプリをダウンロード" in dl
        )

    @classmethod
    def is_oauth_consent_context(cls, url: str | None, text: str | None) -> bool:
        if cls.is_oauth_first_party_native_context(url, text):
            return True
        base = GoogleReauthPlanner.strip_query_and_fragment(url).lower()
        if "/signin/oauth/error" not in base and any(
            p in base
            for p in (
                "/signin/oauth/v3/consent", "/signin/oauth/id", "/signin/oauth/consent",
                "/signin/oauth/legacy/consent", "/signin/oauth/v2/consentsummary",
                "/signin/oauth/", "/o/oauth2/auth", "/o/oauth2/v2/auth",
            )
        ):
            return True
        if not GoogleReauthPlanner.is_accounts_google_url(url):
            return False
        doc = text or ""
        dl = doc.lower()
        return (
            any(k in dl for k in ("wants to access your google account", "wants additional access", "sign in to ", "select what ", "make sure you trust "))
            or "想要访问您的 google" in dl
            or "想要存取您的 google" in dl
            or ("选择" in doc and "可以访问" in doc)
            or "google アカウントへのアクセス" in dl
            or "google 계정에 액세스" in dl
        )

    @staticmethod
    def detect_terminal_login_error(url: str | None, text: str | None) -> str | None:
        base = GoogleReauthPlanner.strip_query_and_fragment(url).lower()
        if "/signin/rejected" in base:
            return "⚠ Google 登录请求被风控拦截（signin/rejected），将改用可见窗口手动完成"
        if "/signin/disabled" in base or "/accounts/disabledaccount" in base:
            return "⚠ 该 Google 账号已被停用，已终止后台登录"
        if "/signin/deletedaccount" in base:
            return "⚠ 该 Google 账号已被删除，已终止后台登录"
        if not GoogleReauthPlanner.is_accounts_google_url(url):
            return None
        doc = text or ""
        dl = doc.lower()
        if "this browser or app may not be secure" in dl or "此浏览器或应用可能不安全" in doc:
            return "⚠ Google 提示当前无头浏览器环境受限（browser may not be secure），请改用可见窗口"
        if (
            "your account has been disabled" in dl
            or "this account was deleted" in dl
            or any(k in doc for k in ("您的账号已被停用", "您的账户已被停用", "此账号已被停用", "账号已被删除"))
        ):
            return "⚠ Google 提示该账号已被停用或删除，已自动终止"
        if (
            "wrong password" in dl
            or "try again or click forgot password" in dl
            or any(k in doc for k in ("密码错误", "密码不正确", "密碼錯誤", "密碼不正確"))
        ):
            return "⚠ Google 提示密码错误，已终止自动登录，请核对已保存密码"
        if (
            "couldn't find your google account" in dl
            or "couldn’t find your google account" in dl
            or any(k in doc for k in ("找不到您的 Google 账号", "找不到您的 Google 账户", "找不到您的 Google 帳戶", "无法找到您的 Google 账号"))
        ):
            return "⚠ Google 提示找不到该账号，请核对邮箱地址"
        return None

    @classmethod
    def is_post_login_speedbump_context(cls, url: str | None, text: str | None) -> bool:
        if cls.is_oauth_consent_context(url, text):
            return False
        base = GoogleReauthPlanner.strip_query_and_fragment(url).lower()
        if any(p in base for p in ("/speedbump", "/gds/", "/interstitials/", "/signin/newfeatures")):
            return True
        if not GoogleReauthPlanner.is_accounts_google_url(url):
            return False
        doc = text or ""
        dl = doc.lower()
        return any(
            k in dl
            for k in (
                "simplify your sign-in", "with passkeys", "use passkeys",
                "protect your account", "confirm your recovery",
                "keep your account secure", "welcome to your new account",
            )
        ) or any(k in doc for k in ("简化登录", "使用通行密钥", "保护您的账号", "确认您的恢复信息", "欢迎使用您的新账号"))

    @staticmethod
    def is_signed_in_google_destination_url(url: str | None) -> bool:
        if not url or not url.strip() or GoogleReauthPlanner.is_accounts_google_url(url):
            return False
        base = GoogleReauthPlanner.strip_query_and_fragment(url).lower()
        return (
            any(h in base for h in ("myaccount.google.com", "mail.google.com", "console.cloud.google.com", "drive.google.com"))
            or base.startswith("https://www.google.com")
        )

    @classmethod
    def _find_unchecked_scope_checkbox(cls, buttons: Sequence[UiaNodeInfo]) -> UiaNodeInfo | None:
        first_box = None
        for btn in buttons:
            if (
                btn.control_type_id != CONTROL_TYPE_CHECKBOX
                or not btn.is_enabled
                or btn.is_offscreen
                or btn.is_checked is not False
            ):
                continue
            low = btn.name.strip().lower()
            if any(ex in low for ex in cls.NON_SCOPE_EXCLUSIONS):
                continue
            if any(kw.lower() in low for kw in cls.SELECT_ALL_KEYWORDS):
                return btn
            if first_box is None:
                first_box = btn
        return first_box

    @classmethod
    def decide_next_action(
        cls,
        snapshot: BrowserUiaPageSnapshot | None,
        has_email: bool,
        has_password: bool,
        has_two_fa: bool,
        has_recovery_email: bool,
        oauth_mode: bool,
        history: GoogleOAuthAutoHistory,
        utc_now: datetime,
        target_email: str | None = None,
    ) -> GoogleOAuthAutoDecision:
        if snapshot is None or not snapshot.has_document_tree:
            return GoogleOAuthAutoDecision("WaitingForPage", status_message="🤖 正在等待浏览器页面加载...")

        url = snapshot.address_bar_url or ""
        text = snapshot.combined_document_text or ""

        if oauth_mode and cls.is_loopback_oauth_callback_url(url):
            return GoogleOAuthAutoDecision("Completed", status_message="✓ 检测到 OAuth 本地回调，正在换取 RT...")
        if oauth_mode and cls.is_oauth_error_context(url, text):
            return GoogleOAuthAutoDecision(
                "OAuthErrorBlocked", status_message="⚠ Google 返回 OAuth 授权错误（Access blocked），请查看浏览器提示"
            )
        term_err = cls.detect_terminal_login_error(url, text)
        if term_err:
            return GoogleOAuthAutoDecision("TerminalLoginError", status_message=term_err)

        submit_btn = GoogleReauthPlanner.find_submit_button(snapshot.buttons)
        reauth = GoogleReauthPlanner.decide_reauth(
            snapshot,
            has_email,
            has_password,
            has_two_fa,
            history.reauth,
            utc_now,
            allow_totp_outside_accounts_host=False,
            target_email=target_email,
            has_recovery_email=has_recovery_email,
        )
        if reauth.action in (
            "NeedsManualVerification",
            "ClickChallengeOption",
            "FillPassword",
            "FillTotp",
            "FillRecoveryEmail",
            "FillEmail",
        ):
            sub = submit_btn if reauth.action.startswith("Fill") else None
            return GoogleOAuthAutoDecision(reauth.action, reauth.target_node, sub, reauth.status_message)
        if reauth.cooling_down:
            return GoogleOAuthAutoDecision("WaitingForPage", status_message=reauth.status_message)

        # 4. OAuth Consent / Scopes screen
        if oauth_mode and cls.is_oauth_consent_context(url, text):
            unchecked = cls._find_unchecked_scope_checkbox(snapshot.buttons)
            if unchecked is not None:
                if (
                    history.consent_check_clicks < 8
                    and (utc_now - history.last_consent_check_click_utc).total_seconds() >= 1.2
                ):
                    return GoogleOAuthAutoDecision(
                        "ClickOAuthCheckBox",
                        unchecked,
                        None,
                        f"🤖 正在自动勾选授权权限「{unchecked.name}」...",
                    )
                return GoogleOAuthAutoDecision("WaitingForPage", status_message="🤖 正在等待授权复选框状态更新...")

            approve_btn = GoogleReauthPlanner.find_best_action_button_by_names(
                snapshot.buttons, *cls.OAUTH_APPROVE_BUTTONS
            )
            if approve_btn is None:
                has_editable = any(i.is_enabled and not i.is_offscreen for i in snapshot.inputs)
                consent_base = GoogleReauthPlanner.strip_query_and_fragment(url).lower()
                if not has_editable and (
                    cls.is_oauth_first_party_native_context(url, text) or "/signin/oauth/" in consent_base
                ):
                    approve_btn = GoogleReauthPlanner.find_best_action_button_by_names(
                        snapshot.buttons, *cls.FIRST_PARTY_SIGNIN_BUTTONS
                    )

            if approve_btn is not None:
                if (
                    history.consent_approve_clicks < 6
                    and (utc_now - history.last_consent_approve_click_utc).total_seconds() >= 2.2
                ):
                    return GoogleOAuthAutoDecision(
                        "ClickOAuthContinueOrAllow",
                        approve_btn,
                        None,
                        f"🤖 正在自动点击「{approve_btn.name}」确认 OAuth 授权...",
                    )
                return GoogleOAuthAutoDecision("WaitingForPage", status_message="🤖 正在等待 OAuth 授权跳转回调...")

            if (
                history.scroll_down_count < 4
                and (utc_now - history.last_scroll_down_utc).total_seconds() >= 1.5
            ):
                return GoogleOAuthAutoDecision("ScrollDownForConsent", status_message="🤖 授权按钮在下方，正在自动向下滚动...")
            return GoogleOAuthAutoDecision("WaitingForPage", status_message="🤖 正在等待 OAuth 授权确认页响应...")

        # 5. Speedbump
        if cls.is_post_login_speedbump_context(url, text):
            sp_btn = GoogleReauthPlanner.find_best_action_button_by_names(
                snapshot.buttons, *cls.SPEEDBUMP_DISMISS_BUTTONS
            )
            if (
                sp_btn is not None
                and history.speedbump_clicks < 4
                and (utc_now - history.last_speedbump_click_utc).total_seconds() >= 2.5
            ):
                return GoogleOAuthAutoDecision(
                    "ClickSpeedbumpDismiss", sp_btn, None, f"🤖 检测到登录后引导页，自动点击「{sp_btn.name}」..."
                )
            return GoogleOAuthAutoDecision("WaitingForPage", status_message="🤖 正在等待登录引导页跳转...")

        # 6. Login-only destination settled
        if not oauth_mode and cls.is_signed_in_google_destination_url(url):
            if history.consecutive_completed_polls >= 1:
                return GoogleOAuthAutoDecision("Completed", status_message="✓ Google 账号已自动登录成功！")
            return GoogleOAuthAutoDecision("WaitingForPage", status_message="🤖 正在确认 Google 登录态...")

        return GoogleOAuthAutoDecision("WaitingForPage", status_message="🤖 正在等待 Google 登录/授权页面响应...")
