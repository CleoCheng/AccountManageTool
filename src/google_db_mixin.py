"""Google Workbench & AGBAK1 database mixin matching AccountManager C# DTO & backfill contracts."""

from __future__ import annotations

from datetime import datetime
import json
from pathlib import Path
import re
import time
from typing import Any

from src.archive_import_service import (
    ArchiveImportPreviewResult,
    format_account_export,
    inspect_openai_credential,
    inspect_rt_json,
    join_multi_account_export_lines,
    parse_archive_files,
    parse_batch_text,
)
from src.backup_codes_service import normalize_for_storage as normalize_backup_codes
from src.crypto_service import CryptoService
from src.fingerprint_service import (
    are_same_country_name,
    ensure_or_generate_fingerprint,
    is_unsupported_antigravity_region,
    resolve_timezone_and_locale_by_region,
    serialize_fingerprint,
)
from src.google_browser_kernels import build_browser_kernel_status
from src.totp_service import get_current_and_next_code, is_valid_base32, normalize_secret

SCAN_QR_WARMING_GROUP_NAME = "扫码养号"
DEFAULT_PINNED_RECOVERY_EMAIL = "2725253995@qq.com"
DEFAULT_PINNED_PHONE = "13321473005"

GROUP_COLOR_PALETTE = ["indigo", "emerald", "amber", "rose", "cyan", "violet", "sky"]
SUBSCRIPTION_COLOR_PALETTE = [
    "purple", "indigo", "blue", "cyan", "emerald", "amber", "rose", "sky", "fuchsia", "teal"
]
BUILT_IN_SUBSCRIPTION_KEYS = {
    "pixel_6m", "pixel_12m", "pixel_24m", "jio_18m", "student_12m", "ultra", "google_one"
}

GOOGLE_ACCOUNT_MIGRATIONS: dict[str, str] = {
    "account_title": "ALTER TABLE accounts ADD COLUMN account_title TEXT NOT NULL DEFAULT ''",
    "group_name": "ALTER TABLE accounts ADD COLUMN group_name TEXT NOT NULL DEFAULT ''",
    "recovery_password": "ALTER TABLE accounts ADD COLUMN recovery_password TEXT NOT NULL DEFAULT ''",
    "backup_codes": "ALTER TABLE accounts ADD COLUMN backup_codes TEXT NOT NULL DEFAULT ''",
    "phone": "ALTER TABLE accounts ADD COLUMN phone TEXT NOT NULL DEFAULT ''",
    "batch_tag": "ALTER TABLE accounts ADD COLUMN batch_tag TEXT NOT NULL DEFAULT ''",
    "tags": "ALTER TABLE accounts ADD COLUMN tags TEXT NOT NULL DEFAULT ''",
    "security_status": "ALTER TABLE accounts ADD COLUMN security_status TEXT NOT NULL DEFAULT 'unmodified'",
    "sec_pwd_changed": "ALTER TABLE accounts ADD COLUMN sec_pwd_changed INTEGER NOT NULL DEFAULT 0",
    "sec_recovery_changed": "ALTER TABLE accounts ADD COLUMN sec_recovery_changed INTEGER NOT NULL DEFAULT 0",
    "sec_2fa_reset": "ALTER TABLE accounts ADD COLUMN sec_2fa_reset INTEGER NOT NULL DEFAULT 0",
    "sec_devices_cleared": "ALTER TABLE accounts ADD COLUMN sec_devices_cleared INTEGER NOT NULL DEFAULT 0",
    "security_updated_at": "ALTER TABLE accounts ADD COLUMN security_updated_at TEXT NOT NULL DEFAULT ''",
    "rt_status": "ALTER TABLE accounts ADD COLUMN rt_status TEXT NOT NULL DEFAULT 'none'",
    "rt_tier": "ALTER TABLE accounts ADD COLUMN rt_tier TEXT NOT NULL DEFAULT ''",
    "rt_json": "ALTER TABLE accounts ADD COLUMN rt_json TEXT NOT NULL DEFAULT ''",
    "rt_token": "ALTER TABLE accounts ADD COLUMN rt_token TEXT NOT NULL DEFAULT ''",
    "rt_email_match": "ALTER TABLE accounts ADD COLUMN rt_email_match TEXT NOT NULL DEFAULT ''",
    "rt_updated_at": "ALTER TABLE accounts ADD COLUMN rt_updated_at TEXT NOT NULL DEFAULT ''",
    "openai_plan": "ALTER TABLE accounts ADD COLUMN openai_plan TEXT NOT NULL DEFAULT 'none'",
    "openai_auth_type": "ALTER TABLE accounts ADD COLUMN openai_auth_type TEXT NOT NULL DEFAULT 'password'",
    "openai_access_token": "ALTER TABLE accounts ADD COLUMN openai_access_token TEXT NOT NULL DEFAULT ''",
    "openai_api_key": "ALTER TABLE accounts ADD COLUMN openai_api_key TEXT NOT NULL DEFAULT ''",
    "openai_plan_expire_at": "ALTER TABLE accounts ADD COLUMN openai_plan_expire_at TEXT NOT NULL DEFAULT ''",
    "openai_notes": "ALTER TABLE accounts ADD COLUMN openai_notes TEXT NOT NULL DEFAULT ''",
    "subscription_plan": "ALTER TABLE accounts ADD COLUMN subscription_plan TEXT NOT NULL DEFAULT ''",
    "account_status": "ALTER TABLE accounts ADD COLUMN account_status TEXT NOT NULL DEFAULT 'normal'",
    "game_tags": "ALTER TABLE accounts ADD COLUMN game_tags TEXT NOT NULL DEFAULT ''",
    "issue_notes": "ALTER TABLE accounts ADD COLUMN issue_notes TEXT NOT NULL DEFAULT ''",
    "gcp_status": "ALTER TABLE accounts ADD COLUMN gcp_status TEXT NOT NULL DEFAULT 'none'",
    "gcp_project_id": "ALTER TABLE accounts ADD COLUMN gcp_project_id TEXT NOT NULL DEFAULT ''",
    "gcp_expiry_date": "ALTER TABLE accounts ADD COLUMN gcp_expiry_date TEXT NOT NULL DEFAULT ''",
    "gcp_notes": "ALTER TABLE accounts ADD COLUMN gcp_notes TEXT NOT NULL DEFAULT ''",
    "sale_status": "ALTER TABLE accounts ADD COLUMN sale_status TEXT NOT NULL DEFAULT 'warming'",
    "sale_type": "ALTER TABLE accounts ADD COLUMN sale_type TEXT NOT NULL DEFAULT ''",
    "buyer_info": "ALTER TABLE accounts ADD COLUMN buyer_info TEXT NOT NULL DEFAULT ''",
    "cost_price": "ALTER TABLE accounts ADD COLUMN cost_price REAL NULL",
    "sale_price": "ALTER TABLE accounts ADD COLUMN sale_price REAL NULL",
    "sold_at": "ALTER TABLE accounts ADD COLUMN sold_at TEXT NOT NULL DEFAULT ''",
    "sale_notes": "ALTER TABLE accounts ADD COLUMN sale_notes TEXT NOT NULL DEFAULT ''",
    "delivery_snapshot": "ALTER TABLE accounts ADD COLUMN delivery_snapshot TEXT NOT NULL DEFAULT ''",
    "browser_lang": "ALTER TABLE accounts ADD COLUMN browser_lang TEXT NOT NULL DEFAULT ''",
    "browser_last_opened_at": "ALTER TABLE accounts ADD COLUMN browser_last_opened_at TEXT NOT NULL DEFAULT ''",
    "browser_open_count": "INTEGER NOT NULL DEFAULT 0",
    "fingerprint_json": "ALTER TABLE accounts ADD COLUMN fingerprint_json TEXT NOT NULL DEFAULT ''",
}
GOOGLE_ACCOUNT_MIGRATIONS["browser_open_count"] = (
    "ALTER TABLE accounts ADD COLUMN browser_open_count INTEGER NOT NULL DEFAULT 0"
)

CREDENTIAL_HISTORY_MIGRATIONS: dict[str, str] = {
    "field_name": "ALTER TABLE credential_history ADD COLUMN field_name TEXT NOT NULL DEFAULT ''",
    "old_value_enc": "ALTER TABLE credential_history ADD COLUMN old_value_enc TEXT NOT NULL DEFAULT ''",
    "new_value_enc": "ALTER TABLE credential_history ADD COLUMN new_value_enc TEXT NOT NULL DEFAULT ''",
    "change_note": "ALTER TABLE credential_history ADD COLUMN change_note TEXT NOT NULL DEFAULT ''",
    "changed_at": "ALTER TABLE credential_history ADD COLUMN changed_at TEXT NOT NULL DEFAULT ''",
}

DEFAULT_APP_META: dict[str, str] = {
    "totp_offset_seconds": "0",
    "default_export_template": "{email}----{password}----{twoFaSecret}",
    "smart_totp_copy": "true",
    "mask_sensitive_fields": "true",
    "mask_email_account": "false",
    "preferred_browser": "auto",
    "custom_browser_path": "",
    "camoufox_path": "",
    "default_start_url": "https://myaccount.google.com/",
    "default_browser_lang": "match_region",
    "oauth_client_id": "",
    "oauth_scopes": "openid email profile",
    "url_interception_enabled": "true",
    "auto_check_gcp_on_warmup": "false",
    "enable_google_qr_sms_helper": "false",
    "google_proxy_enabled": "false",
    "auto_probe_geo_on_launch": "true",
}

SENSITIVE_ACCOUNT_TEXT_COLUMNS = (
    "password",
    "recovery_password",
    "secret_key",
    "backup_codes",
    "rt_json",
    "rt_token",
    "openai_access_token",
    "openai_api_key",
    "delivery_snapshot",
)


def normalize_platform_dto(raw: str | None) -> str:
    v = (raw or "").strip().lower()
    if v in ("google",):
        return "google"
    if v in ("chatgpt", "openai", "gpt"):
        return "chatgpt"
    if v in ("claude", "anthropic"):
        return "claude"
    return "other"


def platform_to_account_type(platform: str | None, existing_account_type: str = "") -> str:
    p = normalize_platform_dto(platform)
    if p == "google":
        return "Google"
    if p == "chatgpt":
        return "ChatGPT"
    if p == "claude":
        return "Claude"
    if existing_account_type and normalize_platform_dto(existing_account_type) == "other":
        return existing_account_type
    return "Other"


def account_type_to_platform(account_type: str | None) -> str:
    low = (account_type or "").strip().lower()
    if low == "google":
        return "google"
    if low in ("chatgpt", "openai", "gpt"):
        return "chatgpt"
    if low in ("claude", "anthropic"):
        return "claude"
    return "other"


def normalize_gmail_address(email: str | None) -> str:
    if not email or not str(email).strip():
        return ""
    clean = str(email).strip().lower()
    if "@" not in clean:
        return clean
    local, domain = clean.split("@", 1)
    if domain in ("gmail.com", "googlemail.com"):
        local = local.replace(".", "")
        if "+" in local:
            local = local.split("+", 1)[0]
        return f"{local}@gmail.com"
    return clean


def normalize_datetime_str(raw: str | None, fallback: str) -> str:
    if not raw or not str(raw).strip():
        return fallback
    trimmed = str(raw).strip()
    cleaned = trimmed.replace("T", " ").replace("/", "-")
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d"):
        try:
            dt = datetime.strptime(cleaned, fmt)
            if fmt == "%Y-%m-%d":
                if dt.date() == datetime.now().date():
                    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")
                return dt.strftime("%Y-%m-%d 00:00:00")
            return dt.strftime("%Y-%m-%d %H:%M:%S")
        except ValueError:
            continue
    return fallback


def compute_auto_security_status(
    sec_pwd: bool,
    sec_rec: bool,
    sec_2fa: bool,
    sec_dev: bool,
    has_2fa: bool,
    current_status: str,
) -> str:
    if current_status == "secured":
        return "secured"
    if sec_pwd and (sec_2fa or not has_2fa or sec_rec):
        return "secured"
    if sec_pwd or sec_rec or sec_2fa or sec_dev:
        return "partial"
    return "unmodified"


def merge_auto_gcp_note(
    existing_notes: str | None, auto_summary: str | None, now: datetime | None = None
) -> str:
    stamp = (now or datetime.now()).strftime("%m-%d %H:%M")
    clean_sum = (auto_summary or "").strip()
    segment = f"[自动检测 {stamp}] {clean_sum}".strip()
    raw = (existing_notes or "").strip()
    if not raw:
        return segment
    stripped = re.sub(r"\s*\|\s*\[自动检测[^\]]*\][^\r\n|]*", "", raw)
    stripped = re.sub(r"^\[自动检测[^\]]*\][^\r\n|]*(?:\s*\|\s*)?", "", stripped).strip()
    return f"{stripped} | {segment}" if stripped else segment


def _merge_notes_text(existing_notes: str | None, incoming_notes: str | None) -> str:
    ex = (existing_notes or "").strip()
    inc = (incoming_notes or "").strip()
    if not inc:
        return ex
    if not ex:
        return inc
    if inc.lower() in ex.lower():
        return ex
    return f"{ex} | {inc}"


def _normalize_comma_tags(raw: str | None) -> str:
    if not raw or not str(raw).strip():
        return ""
    seen: set[str] = set()
    items: list[str] = []
    for part in re.split(r"[,，;；|]", str(raw)):
        t = part.strip()
        if t and t.lower() not in seen:
            seen.add(t.lower())
            items.append(t)
    return ",".join(items)


def _merge_comma_tags(existing: str | None, incoming: str | None) -> str:
    return _normalize_comma_tags(f"{existing or ''},{incoming or ''}")


def _is_scan_qr_group(group_name: str | None) -> bool:
    return (group_name or "").strip().lower() == SCAN_QR_WARMING_GROUP_NAME.lower()


def _apply_scan_qr_defaults(
    dto: dict[str, Any],
    prev_group: str | None,
    now_str: str,
    preserve_acct_status: bool = False,
    preserve_sale_status: bool = False,
    preserve_created_at: bool = False,
) -> None:
    if not _is_scan_qr_group(dto.get("groupName")):
        return
    was_qr = _is_scan_qr_group(prev_group)
    if not preserve_acct_status:
        dto["accountStatus"] = "risk"
    if not preserve_sale_status and str(dto.get("saleStatus") or "").lower() in (
        "",
        "disabled",
        "in_stock",
    ):
        dto["saleStatus"] = "self_use"
    if not preserve_created_at and (not was_qr or not str(dto.get("createdAt") or "").strip()):
        dto["createdAt"] = now_str


class GoogleDbMixin:
    """Extends DatabaseService with friend-compatible Google Workbench persistence & AGBAK1 backups."""

    # ------------------------------------------------------------------
    # App Meta & Auth Helpers
    # ------------------------------------------------------------------

    @staticmethod
    def _get_meta(conn, key: str, default: str | None = None) -> str | None:
        row = conn.execute("SELECT value FROM app_meta WHERE key = ?", (key,)).fetchone()
        return row["value"] if row is not None else default

    @staticmethod
    def _set_meta(conn, key: str, value: str) -> None:
        conn.execute(
            "INSERT INTO app_meta (key, value) VALUES (?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (key, str(value)),
        )

    @staticmethod
    def _set_meta_if_missing(conn, key: str, value: str) -> None:
        conn.execute(
            "INSERT OR IGNORE INTO app_meta (key, value) VALUES (?, ?)",
            (key, str(value)),
        )

    def _init_crypto_and_meta(self, conn) -> None:
        if not hasattr(self, "crypto") or self.crypto is None:
            self.crypto = CryptoService()
        for k, v in DEFAULT_APP_META.items():
            self._set_meta_if_missing(conn, k, v)

        auth_mode = self._get_meta(conn, "auth_mode")
        wrapped_dek = self._get_meta(conn, "wrapped_dek")
        if not auth_mode or not wrapped_dek:
            try:
                new_wrapped, mode = self.crypto.initialize_new_dpapi_dek()
                self._set_meta(conn, "auth_mode", mode)
                self._set_meta(conn, "wrapped_dek", new_wrapped)
            except Exception:
                # Non-Windows fallback keeps auth usable in unit test environments
                import base64
                import os

                self._set_meta(conn, "auth_mode", "dpapi")
                self._set_meta(conn, "wrapped_dek", "")
                self.crypto._dek = bytearray(os.urandom(32))
                _ = base64  # keep lint clean
        elif auth_mode == "dpapi":
            self.crypto.unlock_with_dpapi(wrapped_dek)

    def _decrypt_val(self, raw: Any) -> str:
        text = str(raw or "")
        if not text.startswith("enc1:"):
            return text
        if not self.crypto.is_unlocked:
            return ""
        try:
            return self.crypto.decrypt(text)
        except Exception:
            return ""

    def _encrypt_if_protected(self, conn, plain: str) -> str:
        text = str(plain or "")
        if not text:
            return ""
        if self._get_meta(conn, "auth_mode") == "password":
            return self.crypto.encrypt(text)
        return text

    def _run_google_261130_backfill(self, conn) -> None:
        if self._get_meta(conn, "google_261130_backfill_v1") == "done":
            return
        rows = conn.execute("SELECT * FROM accounts").fetchall()
        if rows:
            try:
                self.create_rolling_backup(
                    reason="pre_google_261130_migration", max_keep=15, min_interval_minutes=0
                )
            except Exception:
                pass
        now_dt = datetime.now()
        for r in rows:
            row = dict(r)
            try:
                cf = json.loads(row.get("custom_fields_json") or "{}")
                if not isinstance(cf, dict):
                    cf = {}
            except Exception:
                cf = {}
            try:
                fp = json.loads(row.get("fp_config_json") or "{}")
                if not isinstance(fp, dict):
                    fp = {}
            except Exception:
                fp = {}

            pwd_mod = int(row.get("password_modified") or 0)
            tfa_mod = int(row.get("twofa_modified") or 0)
            sec_rec = 1 if cf.get("sec_recovery_modified") else 0
            sec_dev = 1 if cf.get("sec_devices_cleared") else 0
            has_2fa = bool(normalize_secret(row.get("secret_key") or ""))
            sec_status = compute_auto_security_status(
                bool(pwd_mod), bool(sec_rec), bool(tfa_mod), bool(sec_dev), has_2fa, "unmodified"
            )

            wg = str(cf.get("warming_group") or "").strip()
            group_name = "" if wg in ("", "默认组") else wg
            batch_tag = str(row.get("batch_tag") or "").strip() or group_name

            kv_rt = str(cf.get("rt_status") or "").strip().lower()
            rt_tok = str(cf.get("rt_refresh_token") or row.get("rt_token") or "").strip()
            rt_js = str(cf.get("rt_json") or row.get("rt_json") or "").strip()
            if kv_rt == "active" or (not kv_rt and rt_tok):
                rt_status = "valid"
            elif kv_rt in ("valid", "expired", "banned", "none"):
                rt_status = kv_rt
            else:
                rt_status = "none"

            raw_tier = str(row.get("antigravity_tier") or "").strip()
            low_tier = raw_tier.lower()
            if "ultra" in low_tier:
                rt_tier = "Ultra"
            elif "pro" in low_tier:
                rt_tier = "Pro"
            elif "free" in low_tier:
                rt_tier = "Free"
            else:
                rt_tier = ""

            gcp_status = str(cf.get("gcp_status") or row.get("gcp_status") or "none").strip() or "none"
            sub_plan = str(cf.get("subscription_plan") or row.get("subscription_plan") or "").strip()
            if sub_plan.lower() in ("free", "无", "none"):
                sub_plan = ""
            openai_plan = str(cf.get("openai_plan") or row.get("openai_plan") or "free").strip().lower()

            hs = str(row.get("health_status") or "可用").strip()
            deact = str(row.get("deactivated_date") or "").strip()
            scan_qr = bool(cf.get("scan_qr_mode")) or _is_scan_qr_group(group_name)
            if deact or hs in ("不可用", "停用", "已停用", "封号"):
                acct_status = "banned"
                sale_status = "disabled"
            elif hs in ("人机", "短信", "验证", "风控", "封控", "异常", "人机验证", "待验证", "扫码养号", "需二次验证") or scan_qr:
                acct_status = "risk"
                sale_status = "self_use" if _is_scan_qr_group(group_name) else "warming"
            elif hs == "已售出":
                acct_status = "normal"
                sale_status = "sold"
            else:
                acct_status = "normal"
                anchor = (
                    str(cf.get("warming_reset_at") or "").strip()
                    or str(row.get("purchase_date") or "").strip()
                    or str(row.get("created_at") or "").strip()[:10]
                )
                target_days = 30 if _is_scan_qr_group(group_name) else 7
                try:
                    dt_anc = datetime.strptime(anchor[:10], "%Y-%m-%d")
                    elapsed = max((now_dt - dt_anc).days, 0)
                except Exception:
                    elapsed = 0
                sale_status = "in_stock" if elapsed >= target_days else "warming"

            created_val = str(row.get("created_at") or "").strip()
            if len(created_val) == 10:
                created_val = f"{created_val} 00:00:00"
            elif not created_val:
                created_val = now_dt.strftime("%Y-%m-%d %H:%M:%S")

            fp_dto = ensure_or_generate_fingerprint(
                {
                    "id": row["id"],
                    "email": row["account"],
                    "region": row.get("reg_region") or "",
                    "browserLang": fp.get("browser_lang") or fp.get("locale") or "",
                    "fingerprintJson": row.get("fingerprint_json") or "",
                }
            )
            if fp.get("last_exit_ip") and not fp_dto.get("lastExitIp"):
                fp_dto["lastExitIp"] = str(fp["last_exit_ip"])

            conn.execute(
                """
                UPDATE accounts SET
                    group_name = COALESCE(NULLIF(group_name, ''), ?),
                    batch_tag = COALESCE(NULLIF(batch_tag, ''), ?),
                    recovery_password = COALESCE(NULLIF(recovery_password, ''), ?),
                    backup_codes = COALESCE(NULLIF(backup_codes, ''), ?),
                    phone = COALESCE(NULLIF(phone, ''), ?),
                    sec_pwd_changed = ?,
                    sec_recovery_changed = ?,
                    sec_2fa_reset = ?,
                    sec_devices_cleared = ?,
                    security_status = ?,
                    rt_status = ?,
                    rt_tier = COALESCE(NULLIF(rt_tier, ''), ?),
                    rt_json = COALESCE(NULLIF(rt_json, ''), ?),
                    rt_token = COALESCE(NULLIF(rt_token, ''), ?),
                    gcp_status = ?,
                    subscription_plan = COALESCE(NULLIF(subscription_plan, ''), ?),
                    openai_plan = ?,
                    account_status = ?,
                    sale_status = ?,
                    browser_last_opened_at = COALESCE(NULLIF(browser_last_opened_at, ''), ?),
                    browser_open_count = MAX(COALESCE(browser_open_count, 0), ?),
                    browser_lang = COALESCE(NULLIF(browser_lang, ''), ?),
                    fingerprint_json = COALESCE(NULLIF(fingerprint_json, ''), ?),
                    created_at = ?
                WHERE id = ?
                """,
                (
                    group_name,
                    batch_tag,
                    str(cf.get("recovery_password") or ""),
                    str(cf.get("backup_codes") or ""),
                    str(cf.get("phone") or ""),
                    pwd_mod,
                    sec_rec,
                    tfa_mod,
                    sec_dev,
                    sec_status,
                    rt_status,
                    rt_tier,
                    rt_js,
                    rt_tok,
                    gcp_status,
                    sub_plan,
                    openai_plan,
                    acct_status,
                    sale_status,
                    str(cf.get("browser_last_opened_at") or ""),
                    int(cf.get("browser_open_count") or 0),
                    str(fp.get("browser_lang") or fp.get("locale") or ""),
                    serialize_fingerprint(fp_dto),
                    created_val,
                    row["id"],
                ),
            )
        self._set_meta(conn, "google_261130_backfill_v1", "done")

    # ------------------------------------------------------------------
    # Row -> AccountDto & Sync Helpers
    # ------------------------------------------------------------------

    def _row_to_account_dto(
        self,
        row: Any,
        totp_offset: int = 0,
        history_count: int = 0,
        *,
        running_ids: set[int] | None = None,
        inspecting_ids: set[int] | None = None,
    ) -> dict[str, Any]:
        r = dict(row)
        acc_id = int(r["id"])
        try:
            cf = json.loads(r.get("custom_fields_json") or "{}")
            if not isinstance(cf, dict):
                cf = {}
        except Exception:
            cf = {}
        try:
            fp_cfg = json.loads(r.get("fp_config_json") or "{}")
            if not isinstance(fp_cfg, dict):
                fp_cfg = {}
        except Exception:
            fp_cfg = {}

        secret = normalize_secret(self._decrypt_val(r.get("secret_key")))
        cur_totp, nxt_totp, _, _ = (
            get_current_and_next_code(secret, totp_offset) if secret else ("", "", 30, 0)
        )

        is_inspecting = (
            acc_id in inspecting_ids
            if inspecting_ids is not None
            else (callable(getattr(self, "is_gcp_inspecting_cb", None)) and bool(self.is_gcp_inspecting_cb(acc_id)))
        )
        is_running = (
            not is_inspecting
            and (
                acc_id in running_ids
                if running_ids is not None
                else (callable(getattr(self, "is_profile_running_cb", None)) and bool(self.is_profile_running_cb(acc_id)))
            )
        )
        prof_exists = (
            callable(getattr(self, "profile_dir_exists_cb", None))
            and bool(self.profile_dir_exists_cb(acc_id))
        )

        sec_pwd = bool(r.get("sec_pwd_changed") or r.get("password_modified"))
        sec_rec = bool(r.get("sec_recovery_changed") or cf.get("sec_recovery_modified"))
        sec_2fa = bool(r.get("sec_2fa_reset") or r.get("twofa_modified"))
        sec_dev = bool(r.get("sec_devices_cleared") or cf.get("sec_devices_cleared"))
        sec_status = str(r.get("security_status") or "").strip() or compute_auto_security_status(
            sec_pwd, sec_rec, sec_2fa, sec_dev, bool(secret), "unmodified"
        )

        platform = account_type_to_platform(r.get("account_type"))
        rt_status = str(r.get("rt_status") or "none").strip() or "none"
        if rt_status == "active":
            rt_status = "valid"

        dto: dict[str, Any] = {
            "id": acc_id,
            "platform": platform,
            "accountType": str(r.get("account_type") or "Google"),
            "accountTitle": str(r.get("account_title") or ""),
            "groupName": str(r.get("group_name") or ""),
            "email": str(r.get("account") or ""),
            "password": self._decrypt_val(r.get("password")),
            "recoveryEmail": str(r.get("recovery_email") or ""),
            "recoveryPassword": self._decrypt_val(r.get("recovery_password") or cf.get("recovery_password") or ""),
            "twoFaSecret": secret,
            "backupCodes": self._decrypt_val(r.get("backup_codes") or cf.get("backup_codes") or ""),
            "openaiPlan": str(r.get("openai_plan") or cf.get("openai_plan") or "none"),
            "openaiAuthType": str(r.get("openai_auth_type") or "password"),
            "openaiAccessToken": self._decrypt_val(r.get("openai_access_token") or ""),
            "openaiApiKey": self._decrypt_val(r.get("openai_api_key") or ""),
            "openaiPlanExpireAt": str(r.get("openai_plan_expire_at") or ""),
            "openaiNotes": str(r.get("openai_notes") or ""),
            "subscriptionPlan": str(r.get("subscription_plan") or ""),
            "regYear": str(r.get("reg_year") or ""),
            "region": str(r.get("reg_region") or ""),
            "phone": str(r.get("phone") or cf.get("phone") or ""),
            "batchTag": str(r.get("batch_tag") or ""),
            "tags": str(r.get("tags") or ""),
            "notes": str(r.get("note") or ""),
            "securityStatus": sec_status,
            "secPwdChanged": sec_pwd,
            "secRecoveryChanged": sec_rec,
            "sec2faReset": sec_2fa,
            "secDevicesCleared": sec_dev,
            "securityUpdatedAt": str(r.get("security_updated_at") or ""),
            "rtStatus": rt_status,
            "rtTier": str(r.get("rt_tier") or ""),
            "rtJson": self._decrypt_val(r.get("rt_json") or cf.get("rt_json") or ""),
            "rtToken": self._decrypt_val(r.get("rt_token") or cf.get("rt_refresh_token") or ""),
            "rtEmailMatch": str(r.get("rt_email_match") or ""),
            "rtUpdatedAt": str(r.get("rt_updated_at") or ""),
            "accountStatus": str(r.get("account_status") or "normal"),
            "gameTags": str(r.get("game_tags") or ""),
            "issueNotes": str(r.get("issue_notes") or ""),
            "gcpStatus": str(r.get("gcp_status") or cf.get("gcp_status") or "none"),
            "gcpProjectId": str(r.get("gcp_project_id") or ""),
            "gcpExpiryDate": str(r.get("gcp_expiry_date") or ""),
            "gcpNotes": str(r.get("gcp_notes") or ""),
            "saleStatus": str(r.get("sale_status") or "warming"),
            "saleType": str(r.get("sale_type") or ""),
            "buyerInfo": str(r.get("buyer_info") or ""),
            "costPrice": r.get("cost_price"),
            "salePrice": r.get("sale_price"),
            "soldAt": str(r.get("sold_at") or ""),
            "saleNotes": str(r.get("sale_notes") or ""),
            "deliverySnapshot": self._decrypt_val(r.get("delivery_snapshot") or ""),
            "browserProxy": str(fp_cfg.get("proxy") or ""),
            "proxyNode": str(fp_cfg.get("proxy_node") or ""),
            "nodeLocked": bool(fp_cfg.get("node_locked")),
            "googleProxyEnabled": bool(fp_cfg.get("google_proxy_enabled")),
            "browserLang": str(r.get("browser_lang") or fp_cfg.get("browser_lang") or ""),
            "browserLastOpenedAt": str(r.get("browser_last_opened_at") or cf.get("browser_last_opened_at") or ""),
            "browserOpenCount": int(r.get("browser_open_count") or cf.get("browser_open_count") or 0),
            "fingerprintJson": str(r.get("fingerprint_json") or ""),
            "createdAt": str(r.get("created_at") or ""),
            "updatedAt": str(r.get("updated_at") or ""),
            "currentTotp": cur_totp,
            "nextTotp": nxt_totp,
            "historyCount": int(history_count),
            "browserRunning": is_running,
            "browserProfileExists": prof_exists,
        }
        fp_dto = ensure_or_generate_fingerprint(dto)
        dto["fingerprint"] = fp_dto
        if not dto["fingerprintJson"]:
            dto["fingerprintJson"] = serialize_fingerprint(fp_dto)
        return dto

    def _get_account_dto_in_conn(self, conn, account_id: int, offset: int | None = None) -> dict[str, Any] | None:
        if offset is None:
            offset = int(self._get_meta(conn, "totp_offset_seconds", "0") or 0)
        row = conn.execute(
            "SELECT a.*, (SELECT COUNT(*) FROM credential_history h WHERE h.account_id = a.id) AS history_count "
            "FROM accounts a WHERE a.id = ?",
            (int(account_id),),
        ).fetchone()
        if row is None:
            return None
        return self._row_to_account_dto(row, offset, int(row["history_count"] or 0))

    def get_account_dto(self, account_id: int) -> dict[str, Any] | None:
        with self._connect() as conn:
            return self._get_account_dto_in_conn(conn, int(account_id))

    def get_all_account_dtos(self, *, platform_filter: str = "") -> list[dict[str, Any]]:
        with self._connect() as conn:
            offset = int(self._get_meta(conn, "totp_offset_seconds", "0") or 0)
            try:
                conn.execute(
                    """
                    UPDATE accounts
                    SET sale_status = 'in_stock',
                        updated_at = datetime('now', 'localtime')
                    WHERE sale_status = 'warming'
                      AND created_at <> ''
                      AND (julianday('now', 'localtime') - julianday(created_at)) >=
                          CASE WHEN LOWER(TRIM(group_name)) = '扫码养号' THEN 30.0 ELSE 7.0 END
                    """
                )
            except Exception:
                pass
            rows = conn.execute(
                "SELECT a.*, (SELECT COUNT(*) FROM credential_history h WHERE h.account_id = a.id) AS history_count "
                "FROM accounts a ORDER BY a.id DESC"
            ).fetchall()

        inspecting_cb = getattr(self, "get_inspecting_account_ids_cb", None)
        inspecting_ids = set(inspecting_cb()) if callable(inspecting_cb) else set()
        result: list[dict[str, Any]] = []
        target_p = (platform_filter or "").strip().lower()
        for r in rows:
            dto = self._row_to_account_dto(
                r, offset, int(r["history_count"] or 0), inspecting_ids=inspecting_ids
            )
            if target_p and target_p != "all" and dto["platform"] != target_p:
                continue
            result.append(dto)
        return result

    def _find_account_by_email_in_conn(
        self, conn, email: str, platform: str | None = None
    ) -> dict[str, Any] | None:
        clean = (email or "").strip().lower()
        if not clean:
            return None
        if platform:
            target_p = normalize_platform_dto(platform)
            acct_type = platform_to_account_type(target_p)
            row = conn.execute(
                "SELECT a.*, (SELECT COUNT(*) FROM credential_history h WHERE h.account_id = a.id) AS history_count "
                "FROM accounts a WHERE LOWER(TRIM(a.account)) = ? AND LOWER(TRIM(a.account_type)) = ?",
                (clean, acct_type.lower()),
            ).fetchone()
        else:
            row = conn.execute(
                "SELECT a.*, (SELECT COUNT(*) FROM credential_history h WHERE h.account_id = a.id) AS history_count "
                "FROM accounts a WHERE LOWER(TRIM(a.account)) = ? "
                "ORDER BY CASE WHEN LOWER(a.account_type) = 'google' THEN 0 ELSE 1 END, a.id ASC LIMIT 1",
                (clean,),
            ).fetchone()
        if row is None:
            return None
        return self._row_to_account_dto(row, 0, int(row["history_count"] or 0))

    def find_account_by_email_flexible(self, email: str) -> dict[str, Any] | None:
        if not email or not str(email).strip():
            return None
        with self._connect() as conn:
            direct = self._find_account_by_email_in_conn(
                conn, email, "google"
            ) or self._find_account_by_email_in_conn(conn, email, None)
            if direct is not None:
                return direct
            norm_target = normalize_gmail_address(email)
            rows = conn.execute(
                "SELECT id, account FROM accounts "
                "ORDER BY CASE WHEN LOWER(account_type) = 'google' THEN 0 ELSE 1 END, id ASC"
            ).fetchall()
            for r in rows:
                if normalize_gmail_address(r["account"]) == norm_target:
                    return self._get_account_dto_in_conn(conn, int(r["id"]))
        return None

    def _insert_field_history_in_conn(
        self,
        conn,
        account_id: int,
        field_name: str,
        old_val: str,
        new_val: str,
        note: str,
        now_str: str,
    ) -> None:
        enc_old = self._encrypt_if_protected(conn, old_val or "")
        enc_new = self._encrypt_if_protected(conn, new_val or "")
        legacy_cols = {
            "old_password": old_val if field_name == "password" else "",
            "old_recovery_email": old_val if field_name == "recovery_email" else "",
            "old_secret_key": old_val if field_name == "two_fa_secret" else "",
            "old_recovery_password": old_val if field_name == "recovery_password" else "",
        }
        conn.execute(
            """
            INSERT INTO credential_history (
                account_id, change_type, old_password, old_recovery_email, old_secret_key, old_recovery_password,
                reason, created_at, field_name, old_value_enc, new_value_enc, change_note, changed_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                int(account_id),
                field_name,
                self._encrypt_if_protected(conn, legacy_cols["old_password"]),
                legacy_cols["old_recovery_email"],
                self._encrypt_if_protected(conn, legacy_cols["old_secret_key"]),
                self._encrypt_if_protected(conn, legacy_cols["old_recovery_password"]),
                note or field_name,
                now_str,
                field_name,
                enc_old,
                enc_new,
                note or "",
                now_str,
            ),
        )

    def get_credential_history_dtos(self, account_id: int) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT id, account_id, change_type, old_password, old_recovery_email, old_secret_key,
                       old_recovery_password, reason, created_at,
                       field_name, old_value_enc, new_value_enc, change_note, changed_at
                FROM credential_history WHERE account_id = ? ORDER BY id DESC
                """,
                (int(account_id),),
            ).fetchall()

        result: list[dict[str, Any]] = []
        for r in rows:
            fname = str(r["field_name"] or "").strip()
            if fname:
                result.append(
                    {
                        "id": int(r["id"]),
                        "accountId": int(r["account_id"]),
                        "fieldName": fname,
                        "oldValue": self._decrypt_val(r["old_value_enc"]),
                        "newValue": self._decrypt_val(r["new_value_enc"]),
                        "changeNote": str(r["change_note"] or r["reason"] or ""),
                        "changedAt": str(r["changed_at"] or r["created_at"] or ""),
                    }
                )
            else:
                # Expand legacy wide KeyVault credential_history rows seamlessly
                for legacy_field, col_key in (
                    ("password", "old_password"),
                    ("recovery_email", "old_recovery_email"),
                    ("two_fa_secret", "old_secret_key"),
                    ("recovery_password", "old_recovery_password"),
                ):
                    val = self._decrypt_val(r[col_key])
                    if val:
                        result.append(
                            {
                                "id": int(r["id"]),
                                "accountId": int(r["account_id"]),
                                "fieldName": legacy_field,
                                "oldValue": val,
                                "newValue": "(历史记录)",
                                "changeNote": str(r["reason"] or r["change_type"] or ""),
                                "changedAt": str(r["created_at"] or ""),
                            }
                        )
        return result

    def _sync_keyvault_health_and_tier(
        self, dto: dict[str, Any], existing_row: dict[str, Any] | None = None
    ) -> tuple[str, str, str]:
        acct_status = str(dto.get("accountStatus") or "normal").strip().lower()
        sale_status = str(dto.get("saleStatus") or "warming").strip().lower()
        if acct_status in ("banned", "stolen") or sale_status == "disabled":
            health = "不可用"
        elif acct_status in ("risk", "game_issue"):
            health = "验证"
        elif sale_status == "sold":
            health = "已售出"
        else:
            health = "可用"

        rt_tier = str(dto.get("rtTier") or "").strip()
        low_t = rt_tier.lower()
        prev_tier = str((existing_row or {}).get("antigravity_tier") or "").strip()
        if "ultra" in low_t:
            ag_tier = "Ultra"
        elif "pro" in low_t:
            ag_tier = prev_tier if prev_tier in ("蓝色Pro", "金色Pro", "蓝Pro", "金Pro") else "Pro"
        elif "free" in low_t:
            ag_tier = "Free"
        else:
            ag_tier = "无"

        deact = ""
        if health == "不可用":
            deact = str(dto.get("soldAt") or dto.get("updatedAt") or "")[:10]
        return health, ag_tier, deact

    def _write_dto_in_conn(
        self, conn, dto: dict[str, Any], existing_row: dict[str, Any] | None = None
    ) -> int:
        existing_acct_type = str((existing_row or {}).get("account_type") or "")
        acct_type = platform_to_account_type(dto.get("platform"), existing_acct_type)
        health, ag_tier, deact = self._sync_keyvault_health_and_tier(dto, existing_row)

        try:
            cf = json.loads((existing_row or {}).get("custom_fields_json") or "{}")
            if not isinstance(cf, dict):
                cf = {}
        except Exception:
            cf = {}
        try:
            fp_cfg = json.loads((existing_row or {}).get("fp_config_json") or "{}")
            if not isinstance(fp_cfg, dict):
                fp_cfg = {}
        except Exception:
            fp_cfg = {}

        if dto.get("fingerprint") and isinstance(dto["fingerprint"], dict):
            fp_json = serialize_fingerprint(dto["fingerprint"])
        elif str(dto.get("fingerprintJson") or "").strip():
            fp_json = str(dto["fingerprintJson"]).strip()
        else:
            auto_fp = ensure_or_generate_fingerprint(dto)
            dto["fingerprint"] = auto_fp
            fp_json = serialize_fingerprint(auto_fp)

        fp_dict = json.loads(fp_json) if fp_json else {}
        if "browserProxy" in dto:
            fp_cfg["proxy"] = str(dto.get("browserProxy") or "").strip()
        if "proxyNode" in dto and dto["proxyNode"] is not None:
            fp_cfg["proxy_node"] = str(dto.get("proxyNode") or "").strip()
        if "nodeLocked" in dto:
            fp_cfg["node_locked"] = bool(dto.get("nodeLocked"))
        if "googleProxyEnabled" in dto:
            fp_cfg["google_proxy_enabled"] = bool(dto.get("googleProxyEnabled"))
        fp_cfg.setdefault("proxy", "")
        fp_cfg.setdefault("proxy_node", "")
        fp_cfg.setdefault("node_locked", False)
        fp_cfg["browser_lang"] = str(dto.get("browserLang") or "")
        if fp_dict.get("timezone"):
            fp_cfg["timezone"] = str(fp_dict["timezone"])
        if fp_dict.get("locale"):
            fp_cfg["locale"] = str(fp_dict["locale"])
        if fp_dict.get("lastExitIp"):
            fp_cfg["last_exit_ip"] = str(fp_dict["lastExitIp"])

        cf["recovery_password"] = str(dto.get("recoveryPassword") or "")
        cf["sec_recovery_modified"] = bool(dto.get("secRecoveryChanged"))
        cf["sec_devices_cleared"] = bool(dto.get("secDevicesCleared"))
        cf["backup_codes"] = str(dto.get("backupCodes") or "")
        cf["phone"] = str(dto.get("phone") or "")
        cf["gcp_status"] = str(dto.get("gcpStatus") or "none")
        rt_status = str(dto.get("rtStatus") or "none")
        cf["rt_status"] = "active" if rt_status == "valid" else rt_status
        cf["rt_refresh_token"] = str(dto.get("rtToken") or "")
        cf["rt_json"] = str(dto.get("rtJson") or "")
        cf["subscription_plan"] = str(dto.get("subscriptionPlan") or "") or "Free"
        cf["openai_plan"] = str(dto.get("openaiPlan") or "free")
        cf["warming_group"] = str(dto.get("groupName") or "").strip() or "默认组"
        cf["browser_last_opened_at"] = str(dto.get("browserLastOpenedAt") or "")
        cf["browser_open_count"] = int(dto.get("browserOpenCount") or 0)
        cf["scan_qr_mode"] = _is_scan_qr_group(dto.get("groupName")) or (
            str(dto.get("accountStatus") or "") == "risk"
        )

        params = (
            acct_type,
            health,
            ag_tier,
            str((existing_row or {}).get("device_tag") or "主机"),
            str(dto.get("accountTitle") or ""),
            str(dto.get("groupName") or ""),
            str(dto.get("email") or ""),
            self._encrypt_if_protected(conn, str(dto.get("password") or "")),
            1 if dto.get("secPwdChanged") else 0,
            str(dto.get("recoveryEmail") or ""),
            self._encrypt_if_protected(conn, str(dto.get("recoveryPassword") or "")),
            self._encrypt_if_protected(conn, normalize_secret(dto.get("twoFaSecret") or "")),
            1 if dto.get("sec2faReset") else 0,
            self._encrypt_if_protected(conn, str(dto.get("backupCodes") or "")),
            str(dto.get("regYear") or ""),
            str(dto.get("region") or ""),
            str(dto.get("phone") or ""),
            str(dto.get("batchTag") or ""),
            str(dto.get("tags") or ""),
            str(dto.get("notes") or ""),
            deact,
            str(dto.get("securityStatus") or "unmodified"),
            1 if dto.get("secPwdChanged") else 0,
            1 if dto.get("secRecoveryChanged") else 0,
            1 if dto.get("sec2faReset") else 0,
            1 if dto.get("secDevicesCleared") else 0,
            str(dto.get("securityUpdatedAt") or ""),
            rt_status,
            str(dto.get("rtTier") or ""),
            self._encrypt_if_protected(conn, str(dto.get("rtJson") or "")),
            self._encrypt_if_protected(conn, str(dto.get("rtToken") or "")),
            str(dto.get("rtEmailMatch") or ""),
            str(dto.get("rtUpdatedAt") or ""),
            str(dto.get("openaiPlan") or "none"),
            str(dto.get("openaiAuthType") or "password"),
            self._encrypt_if_protected(conn, str(dto.get("openaiAccessToken") or "")),
            self._encrypt_if_protected(conn, str(dto.get("openaiApiKey") or "")),
            str(dto.get("openaiPlanExpireAt") or ""),
            str(dto.get("openaiNotes") or ""),
            str(dto.get("subscriptionPlan") or ""),
            str(dto.get("accountStatus") or "normal"),
            str(dto.get("gameTags") or ""),
            str(dto.get("issueNotes") or ""),
            str(dto.get("gcpStatus") or "none"),
            str(dto.get("gcpProjectId") or ""),
            str(dto.get("gcpExpiryDate") or ""),
            str(dto.get("gcpNotes") or ""),
            str(dto.get("saleStatus") or "warming"),
            str(dto.get("saleType") or ""),
            str(dto.get("buyerInfo") or ""),
            dto.get("costPrice"),
            dto.get("salePrice"),
            str(dto.get("soldAt") or ""),
            str(dto.get("saleNotes") or ""),
            self._encrypt_if_protected(conn, str(dto.get("deliverySnapshot") or "")),
            str(dto.get("browserLang") or ""),
            str(dto.get("browserLastOpenedAt") or ""),
            int(dto.get("browserOpenCount") or 0),
            fp_json,
            json.dumps(fp_cfg, ensure_ascii=False),
            json.dumps(cf, ensure_ascii=False),
            str(dto.get("createdAt") or ""),
            str(dto.get("updatedAt") or ""),
        )

        acc_id = int(dto.get("id") or 0)
        if acc_id <= 0:
            cur = conn.execute(
                """
                INSERT INTO accounts (
                    account_type, health_status, antigravity_tier, device_tag, account_title, group_name,
                    account, password, password_modified, recovery_email, recovery_password,
                    secret_key, twofa_modified, backup_codes, reg_year, reg_region, phone,
                    batch_tag, tags, note, deactivated_date,
                    security_status, sec_pwd_changed, sec_recovery_changed, sec_2fa_reset, sec_devices_cleared, security_updated_at,
                    rt_status, rt_tier, rt_json, rt_token, rt_email_match, rt_updated_at,
                    openai_plan, openai_auth_type, openai_access_token, openai_api_key, openai_plan_expire_at, openai_notes,
                    subscription_plan, account_status, game_tags, issue_notes,
                    gcp_status, gcp_project_id, gcp_expiry_date, gcp_notes,
                    sale_status, sale_type, buyer_info, cost_price, sale_price, sold_at, sale_notes, delivery_snapshot,
                    browser_lang, browser_last_opened_at, browser_open_count, fingerprint_json,
                    fp_config_json, custom_fields_json, created_at, updated_at
                ) VALUES (
                    ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                    ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                    ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
                )
                """,
                params,
            )
            return int(cur.lastrowid)

        conn.execute(
            """
            UPDATE accounts SET
                account_type = ?, health_status = ?, antigravity_tier = ?, device_tag = ?, account_title = ?, group_name = ?,
                account = ?, password = ?, password_modified = ?, recovery_email = ?, recovery_password = ?,
                secret_key = ?, twofa_modified = ?, backup_codes = ?, reg_year = ?, reg_region = ?, phone = ?,
                batch_tag = ?, tags = ?, note = ?, deactivated_date = ?,
                security_status = ?, sec_pwd_changed = ?, sec_recovery_changed = ?, sec_2fa_reset = ?, sec_devices_cleared = ?, security_updated_at = ?,
                rt_status = ?, rt_tier = ?, rt_json = ?, rt_token = ?, rt_email_match = ?, rt_updated_at = ?,
                openai_plan = ?, openai_auth_type = ?, openai_access_token = ?, openai_api_key = ?, openai_plan_expire_at = ?, openai_notes = ?,
                subscription_plan = ?, account_status = ?, game_tags = ?, issue_notes = ?,
                gcp_status = ?, gcp_project_id = ?, gcp_expiry_date = ?, gcp_notes = ?,
                sale_status = ?, sale_type = ?, buyer_info = ?, cost_price = ?, sale_price = ?, sold_at = ?, sale_notes = ?, delivery_snapshot = ?,
                browser_lang = ?, browser_last_opened_at = ?, browser_open_count = ?, fingerprint_json = ?,
                fp_config_json = ?, custom_fields_json = ?,
                created_at = CASE WHEN ? = '' THEN created_at ELSE ? END,
                updated_at = ?
            WHERE id = ?
            """,
            (*params[:-2], params[-2], params[-2], params[-1], acc_id),
        )
        return acc_id

    # ------------------------------------------------------------------
    # Account CRUD & Quick Actions
    # ------------------------------------------------------------------

    def save_account_dto(self, raw_dto: dict[str, Any], change_note: str = "") -> dict[str, Any]:
        dto = dict(raw_dto or {})
        email = str(dto.get("email") or "").strip().lower()
        if not email:
            raise ValueError("邮箱账号不能为空。")

        dto["platform"] = normalize_platform_dto(dto.get("platform"))
        dto["accountTitle"] = str(dto.get("accountTitle") or "").strip()
        dto["groupName"] = str(dto.get("groupName") or "").strip()
        dto["email"] = email
        dto["password"] = str(dto.get("password") or "").strip()
        dto["recoveryEmail"] = str(dto.get("recoveryEmail") or "").strip().lower()
        dto["recoveryPassword"] = str(dto.get("recoveryPassword") or "").strip()
        raw_2fa = str(dto.get("twoFaSecret") or "")
        dto["twoFaSecret"] = normalize_secret(raw_2fa)
        dto["backupCodes"] = normalize_backup_codes(dto.get("backupCodes"))

        dto["openaiPlan"] = (str(dto.get("openaiPlan") or "none").strip().lower()) or "none"
        dto["openaiAuthType"] = (str(dto.get("openaiAuthType") or "password").strip().lower()) or "password"
        dto["openaiAccessToken"] = str(dto.get("openaiAccessToken") or "").strip()
        dto["openaiApiKey"] = str(dto.get("openaiApiKey") or "").strip()
        dto["openaiPlanExpireAt"] = str(dto.get("openaiPlanExpireAt") or "").strip()
        dto["openaiNotes"] = str(dto.get("openaiNotes") or "").strip()
        dto["subscriptionPlan"] = str(dto.get("subscriptionPlan") or "").strip()

        if dto["openaiAccessToken"] or dto["openaiApiKey"]:
            oai_info = inspect_openai_credential(dto["openaiAccessToken"], dto["openaiApiKey"])
            if not oai_info.is_valid:
                raise ValueError(oai_info.error_message)
            if dto["openaiPlan"] in ("", "none") and oai_info.detected_plan:
                dto["openaiPlan"] = oai_info.detected_plan
            if not dto["openaiPlanExpireAt"] and oai_info.expire_at:
                dto["openaiPlanExpireAt"] = oai_info.expire_at

        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        if str(dto.get("rtJson") or "").strip():
            rt_info = inspect_rt_json(dto["rtJson"])
            if not rt_info.is_valid_json:
                raise ValueError(rt_info.error_message)
            dto["rtJson"] = rt_info.formatted_json
            if rt_info.extracted_token:
                dto["rtToken"] = rt_info.extracted_token
            dto["rtEmailMatch"] = rt_info.extracted_email
            if not dto.get("rtTier") and rt_info.extracted_tier:
                dto["rtTier"] = rt_info.extracted_tier
            if not str(dto.get("gcpProjectId") or "").strip() and rt_info.extracted_project_id:
                dto["gcpProjectId"] = rt_info.extracted_project_id
            if rt_info.is_expired:
                dto["rtStatus"] = "expired"
                note_msg = (
                    f"RT JSON 标记失效 ({rt_info.ban_reason})"
                    if rt_info.ban_reason
                    else "RT JSON 标记 RT 已失效/需重登"
                )
                dto["gcpNotes"] = merge_auto_gcp_note(dto.get("gcpNotes"), note_msg)
                if dto.get("gcpStatus") == "project_suspended":
                    dto["gcpStatus"] = "none"
            elif rt_info.is_region_unsupported:
                dto["rtStatus"] = "banned"
                if dto.get("gcpStatus") in ("none", "normal", "console_only", "region_unsupported", None, ""):
                    dto["gcpStatus"] = "region_unsupported"
                    dto["gcpNotes"] = merge_auto_gcp_note(
                        dto.get("gcpNotes"),
                        f"RT JSON 标记地区不支持 ({rt_info.ban_reason})"
                        if rt_info.ban_reason
                        else "RT JSON 标记地区不支持反重力 (UNSUPPORTED_LOCATION)",
                    )
            elif rt_info.is_banned_or_forbidden:
                dto["rtStatus"] = "banned"
                if dto.get("gcpStatus") in ("none", "normal", "console_only", None, ""):
                    dto["gcpStatus"] = "project_suspended"
                    dto["gcpNotes"] = merge_auto_gcp_note(
                        dto.get("gcpNotes"),
                        f"RT JSON 标记受限 ({rt_info.ban_reason})"
                        if rt_info.ban_reason
                        else "RT JSON 标记账号无权限/403受限",
                    )
            elif dto.get("rtStatus", "none") == "none" and dto.get("rtToken"):
                dto["rtStatus"] = "valid"
            if not dto.get("rtUpdatedAt"):
                dto["rtUpdatedAt"] = now_str
        else:
            dto["rtEmailMatch"] = ""
            if not str(dto.get("rtToken") or "").strip():
                dto["rtToken"] = ""
                dto["rtStatus"] = "none"
                dto["rtUpdatedAt"] = ""

        acc_id = int(dto.get("id") or 0)
        with self._write_tx() as conn:
            if acc_id <= 0:
                if raw_2fa.strip() and not is_valid_base32(raw_2fa):
                    raise ValueError("2FA 密钥格式不正确（请检查是否为有效的 Base32 字符或 otpauth:// 链接）。")
                dup = self._find_account_by_email_in_conn(conn, dto["email"], dto["platform"])
                if dup is not None:
                    raise ValueError(
                        f"该平台 ({dto['platform']}) 下邮箱 {dto['email']} 已存在，请勿重复添加。"
                    )
                dto["createdAt"] = normalize_datetime_str(dto.get("createdAt"), now_str)
                dto["updatedAt"] = now_str
                if dto.get("securityStatus", "unmodified") != "unmodified" and not dto.get("securityUpdatedAt"):
                    dto["securityUpdatedAt"] = now_str
                if not str(dto.get("saleStatus") or "").strip():
                    dto["saleStatus"] = "warming"
                if dto["saleStatus"] == "sold" and not dto.get("soldAt"):
                    dto["soldAt"] = now_str
                if dto.get("accountStatus") in ("banned", "stolen", "game_issue") and dto["saleStatus"] in (
                    "in_stock",
                    "warming",
                ):
                    dto["saleStatus"] = "disabled"
                _apply_scan_qr_defaults(
                    dto,
                    None,
                    now_str,
                    preserve_acct_status=bool(dto.get("accountStatus") and dto.get("accountStatus") != "normal"),
                    preserve_sale_status=dto["saleStatus"] == "sold",
                )
                new_id = self._write_dto_in_conn(conn, dto, None)
                saved = self._get_account_dto_in_conn(conn, new_id)
                assert saved is not None
                return saved

            existing_row = conn.execute("SELECT * FROM accounts WHERE id = ?", (acc_id,)).fetchone()
            if existing_row is None:
                raise ValueError("要修改的账号不存在或已被删除。")
            existing = self._get_account_dto_in_conn(conn, acc_id)
            assert existing is not None

            dto["createdAt"] = (
                existing["createdAt"]
                if not str(dto.get("createdAt") or "").strip()
                else normalize_datetime_str(dto.get("createdAt"), existing["createdAt"])
            )
            if (
                existing["email"].lower() != dto["email"].lower()
                or existing["platform"].lower() != dto["platform"].lower()
            ):
                dup = self._find_account_by_email_in_conn(conn, dto["email"], dto["platform"])
                if dup is not None and dup["id"] != acc_id:
                    raise ValueError(f"该平台 ({dto['platform']}) 下邮箱 {dto['email']} 已存在。")

            pwd_changed = bool(dto["password"]) and existing["password"] != dto["password"]
            rec_changed = existing["recoveryEmail"].lower() != dto["recoveryEmail"].lower()
            rec_pwd_changed = existing["recoveryPassword"] != dto["recoveryPassword"]
            tfa_changed = existing["twoFaSecret"].lower() != dto["twoFaSecret"].lower()
            bc_changed = existing["backupCodes"] != dto["backupCodes"]

            if tfa_changed and raw_2fa.strip() and not is_valid_base32(raw_2fa):
                raise ValueError("2FA 密钥格式不正确（请检查是否为有效的 Base32 字符或 otpauth:// 链接）。")

            if pwd_changed:
                if existing["password"]:
                    self._insert_field_history_in_conn(
                        conn, acc_id, "password", existing["password"], dto["password"], change_note, now_str
                    )
                dto["secPwdChanged"] = True
            if rec_changed:
                if existing["recoveryEmail"]:
                    self._insert_field_history_in_conn(
                        conn, acc_id, "recovery_email", existing["recoveryEmail"], dto["recoveryEmail"], change_note, now_str
                    )
                if dto["recoveryEmail"]:
                    dto["secRecoveryChanged"] = True
            if rec_pwd_changed and existing["recoveryPassword"]:
                self._insert_field_history_in_conn(
                    conn, acc_id, "recovery_password", existing["recoveryPassword"], dto["recoveryPassword"], change_note, now_str
                )
            if tfa_changed:
                if existing["twoFaSecret"]:
                    self._insert_field_history_in_conn(
                        conn, acc_id, "two_fa_secret", existing["twoFaSecret"], dto["twoFaSecret"], change_note, now_str
                    )
                if dto["twoFaSecret"]:
                    dto["sec2faReset"] = True
            if bc_changed and existing["backupCodes"]:
                self._insert_field_history_in_conn(
                    conn, acc_id, "backup_codes", existing["backupCodes"], dto["backupCodes"], change_note, now_str
                )

            any_sec = (
                pwd_changed
                or (rec_changed and bool(dto["recoveryEmail"]))
                or (tfa_changed and bool(dto["twoFaSecret"]))
                or (not existing["secDevicesCleared"] and bool(dto.get("secDevicesCleared")))
            )
            if any_sec:
                dto["securityUpdatedAt"] = now_str
                dto["securityStatus"] = compute_auto_security_status(
                    bool(dto.get("secPwdChanged")),
                    bool(dto.get("secRecoveryChanged")),
                    bool(dto.get("sec2faReset")),
                    bool(dto.get("secDevicesCleared")),
                    bool(dto.get("twoFaSecret")),
                    str(dto.get("securityStatus") or "unmodified"),
                )
            elif existing["securityStatus"] != dto.get("securityStatus") and dto.get("securityStatus") != "unmodified":
                dto["securityUpdatedAt"] = now_str

            if existing["rtJson"] != dto.get("rtJson") and dto.get("rtJson"):
                dto["rtUpdatedAt"] = now_str
            if dto.get("saleStatus") == "sold" and not dto.get("soldAt"):
                dto["soldAt"] = now_str
            if dto.get("accountStatus") in ("banned", "stolen", "game_issue") and dto.get("saleStatus") in (
                "in_stock",
                "warming",
            ):
                dto["saleStatus"] = "disabled"

            if _is_scan_qr_group(dto.get("groupName")) and not _is_scan_qr_group(existing.get("groupName")):
                _apply_scan_qr_defaults(
                    dto,
                    existing.get("groupName"),
                    now_str,
                    preserve_acct_status=str(dto.get("accountStatus") or "").lower() != existing["accountStatus"].lower(),
                    preserve_sale_status=str(dto.get("saleStatus") or "").lower() != existing["saleStatus"].lower(),
                    preserve_created_at=dto["createdAt"] != existing["createdAt"],
                )
            if dto.get("accountStatus") == "risk":
                if existing["accountStatus"] != "risk" or dto["createdAt"] == existing["createdAt"]:
                    dto["createdAt"] = now_str

            if not dto.get("fingerprint") and not str(dto.get("fingerprintJson") or "").strip():
                dto["fingerprintJson"] = existing["fingerprintJson"]

            dto["updatedAt"] = now_str
            self._write_dto_in_conn(conn, dto, dict(existing_row))
            saved = self._get_account_dto_in_conn(conn, acc_id)
            assert saved is not None
            return saved

    def delete_accounts_dto(self, ids: list[int]) -> int:
        clean_ids = [int(i) for i in (ids or []) if int(i) > 0]
        if not clean_ids:
            return 0
        if len(clean_ids) >= 3:
            try:
                self.create_rolling_backup(reason="before_delete", max_keep=15, min_interval_minutes=0)
            except Exception:
                pass
        with self._write_tx() as conn:
            cur = conn.execute(
                f"DELETE FROM accounts WHERE id IN ({','.join('?' * len(clean_ids))})",
                clean_ids,
            )
            return int(cur.rowcount)

    def quick_update_credentials_dto(self, req: dict[str, Any]) -> dict[str, Any]:
        acc_id = int((req or {}).get("id") or 0)
        if acc_id <= 0:
            raise ValueError("无效的账号 ID。")
        dto = self.get_account_dto(acc_id)
        if dto is None:
            raise ValueError("找不到要修改的账号记录。")

        if req.get("password") is not None:
            dto["password"] = str(req["password"]).strip()
        if req.get("recoveryEmail") is not None:
            dto["recoveryEmail"] = str(req["recoveryEmail"]).strip().lower()
        if req.get("recoveryPassword") is not None:
            dto["recoveryPassword"] = str(req["recoveryPassword"]).strip()
        if req.get("phone") is not None:
            dto["phone"] = str(req["phone"]).strip()
        if req.get("twoFaSecret") is not None:
            dto["twoFaSecret"] = str(req["twoFaSecret"]).strip()
        if req.get("backupCodes") is not None:
            dto["backupCodes"] = normalize_backup_codes(req["backupCodes"])
        if req.get("secDevicesCleared") is not None:
            dto["secDevicesCleared"] = bool(req["secDevicesCleared"])
        if str(req.get("forceSecurityStatus") or "").strip():
            dto["securityStatus"] = str(req["forceSecurityStatus"]).strip()

        note = str(req.get("changeNote") or "").strip() or "快捷更新安全凭证"
        return self.save_account_dto(dto, note)

    def quick_update_security_dto(
        self,
        account_id: int,
        security_status: str,
        sec_pwd: bool,
        sec_recovery: bool,
        sec_2fa: bool,
        sec_devices: bool,
    ) -> dict[str, Any] | None:
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with self._write_tx() as conn:
            row = conn.execute("SELECT * FROM accounts WHERE id = ?", (int(account_id),)).fetchone()
            if row is None:
                return None
            try:
                cf = json.loads(row["custom_fields_json"] or "{}")
                if not isinstance(cf, dict):
                    cf = {}
            except Exception:
                cf = {}
            cf["sec_recovery_modified"] = bool(sec_recovery)
            cf["sec_devices_cleared"] = bool(sec_devices)
            conn.execute(
                """
                UPDATE accounts SET
                    security_status = ?, sec_pwd_changed = ?, password_modified = ?,
                    sec_recovery_changed = ?, sec_2fa_reset = ?, twofa_modified = ?,
                    sec_devices_cleared = ?, security_updated_at = ?, custom_fields_json = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    security_status,
                    1 if sec_pwd else 0,
                    1 if sec_pwd else 0,
                    1 if sec_recovery else 0,
                    1 if sec_2fa else 0,
                    1 if sec_2fa else 0,
                    1 if sec_devices else 0,
                    "" if security_status == "unmodified" else now_str,
                    json.dumps(cf, ensure_ascii=False),
                    now_str,
                    int(account_id),
                ),
            )
            return self._get_account_dto_in_conn(conn, int(account_id))

    def quick_update_account_status_dto(
        self,
        account_id: int,
        account_status: str,
        game_tags: str | None = None,
        issue_notes: str | None = None,
    ) -> dict[str, Any] | None:
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        norm_st = (account_status or "").strip() or "normal"
        with self._write_tx() as conn:
            row = conn.execute("SELECT * FROM accounts WHERE id = ?", (int(account_id),)).fetchone()
            if row is None:
                return None
            sale_st = str(row["sale_status"] or "warming")
            if norm_st in ("banned", "stolen", "game_issue") and sale_st in ("in_stock", "warming"):
                sale_st = "disabled"
            elif norm_st == "normal" and sale_st == "disabled":
                sale_st = "in_stock"

            sets = ["account_status = ?", "sale_status = ?", "updated_at = ?"]
            vals: list[Any] = [norm_st, sale_st, now_str]
            if norm_st == "risk":
                sets.append("created_at = ?")
                vals.append(now_str)
            if game_tags is not None:
                sets.append("game_tags = ?")
                vals.append(game_tags)
            if issue_notes is not None:
                sets.append("issue_notes = ?")
                vals.append(issue_notes)
            health = "不可用" if norm_st in ("banned", "stolen") else ("风控" if norm_st in ("risk", "game_issue") else "可用")
            sets.append("health_status = ?")
            vals.append(health)
            vals.append(int(account_id))
            conn.execute(f"UPDATE accounts SET {', '.join(sets)} WHERE id = ?", vals)
            return self._get_account_dto_in_conn(conn, int(account_id))

    def reset_account_warming_time_dto(self, account_id: int) -> dict[str, Any] | None:
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with self._write_tx() as conn:
            conn.execute(
                "UPDATE accounts SET created_at = ?, updated_at = ? WHERE id = ?",
                (now_str, now_str, int(account_id)),
            )
            acc = self._get_account_dto_in_conn(conn, int(account_id))
        if acc is not None and callable(getattr(self, "notify_account_updated_cb", None)):
            self.notify_account_updated_cb(acc)
        return acc

    def quick_update_account_meta_dto(self, req: dict[str, Any]) -> dict[str, Any]:
        acc_id = int((req or {}).get("id") or 0)
        if acc_id <= 0:
            raise ValueError("无效的账号 ID。")
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with self._write_tx() as conn:
            existing = self._get_account_dto_in_conn(conn, acc_id)
            if existing is None:
                raise ValueError("找不到要修改的账号记录。")
            sets = ["updated_at = ?"]
            vals: list[Any] = [now_str]
            if req.get("batchTag") is not None:
                sets.append("batch_tag = ?")
                vals.append(str(req["batchTag"]).strip())
            if req.get("notes") is not None:
                sets.append("note = ?")
                vals.append(str(req["notes"]).strip())
            if req.get("clearCostPrice"):
                sets.append("cost_price = NULL")
            elif req.get("costPrice") is not None:
                sets.append("cost_price = ?")
                vals.append(req["costPrice"])
            if req.get("clearSalePrice"):
                sets.append("sale_price = NULL")
            elif req.get("salePrice") is not None:
                sets.append("sale_price = ?")
                vals.append(req["salePrice"])
            if str(req.get("createdAt") or "").strip():
                sets.append("created_at = ?")
                vals.append(normalize_datetime_str(req["createdAt"], existing["createdAt"]))
            vals.append(acc_id)
            conn.execute(f"UPDATE accounts SET {', '.join(sets)} WHERE id = ?", vals)
            return self._get_account_dto_in_conn(conn, acc_id)  # type: ignore[return-value]

    # ------------------------------------------------------------------
    # Batch Operations, Quick Sale, Imports & RT Sync
    # ------------------------------------------------------------------

    def batch_update_fields_dto(self, req: dict[str, Any]) -> int:
        ids = [int(i) for i in ((req or {}).get("ids") or []) if int(i) > 0]
        if not ids:
            return 0
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        sec_status = req.get("securityStatus")
        rt_status = req.get("rtStatus")
        rt_tier = req.get("rtTier")
        gcp_status = req.get("gcpStatus")
        sale_status = req.get("saleStatus")
        batch_tag = req.get("batchTag")
        acct_status = req.get("accountStatus")
        game_tags = req.get("gameTags")
        issue_notes = req.get("issueNotes")
        group_name = req.get("groupName")
        platform = req.get("platform")
        openai_plan = req.get("openaiPlan")
        sub_plan = req.get("subscriptionPlan")
        buyer_info = req.get("buyerInfo")

        count = 0
        with self._write_tx() as conn:
            for acc_id in ids:
                sets = ["updated_at = ?"]
                vals: list[Any] = [now_str]
                if sec_status:
                    sets.extend(["security_status = ?", "security_updated_at = ?"])
                    vals.extend([sec_status, "" if sec_status == "unmodified" else now_str])
                    if sec_status == "secured":
                        sets.append(
                            "sec_pwd_changed = 1, password_modified = 1, sec_recovery_changed = 1, sec_2fa_reset = 1, twofa_modified = 1, sec_devices_cleared = 1"
                        )
                if rt_status:
                    sets.append("rt_status = ?")
                    vals.append(rt_status)
                if rt_tier is not None:
                    sets.append("rt_tier = ?")
                    vals.append(rt_tier)
                if gcp_status:
                    sets.append("gcp_status = ?")
                    vals.append(gcp_status)
                if sale_status:
                    sets.append("sale_status = ?")
                    vals.append(sale_status)
                    if sale_status == "sold":
                        sets.append("sold_at = CASE WHEN sold_at = '' THEN ? ELSE sold_at END")
                        vals.append(now_str)
                if batch_tag is not None:
                    sets.append("batch_tag = ?")
                    vals.append(batch_tag)
                if buyer_info is not None:
                    sets.append("buyer_info = ?")
                    vals.append(str(buyer_info).strip())

                entering_qr = group_name is not None and _is_scan_qr_group(group_name)
                reset_warm = str(acct_status or "").lower() == "risk" or (entering_qr and not acct_status)
                if group_name is not None:
                    sets.append("group_name = ?")
                    vals.append(str(group_name).strip())
                    if entering_qr:
                        if not acct_status:
                            sets.append("account_status = 'risk'")
                        if not sale_status:
                            sets.append(
                                "sale_status = CASE WHEN LOWER(COALESCE(sale_status, '')) IN ('', 'disabled', 'in_stock') THEN 'self_use' ELSE sale_status END"
                            )
                        reset_warm = True
                if platform and str(platform).strip():
                    sets.append("account_type = ?")
                    vals.append(platform_to_account_type(platform))
                if openai_plan and str(openai_plan).strip():
                    sets.append("openai_plan = ?")
                    vals.append(str(openai_plan).strip().lower())
                if sub_plan is not None:
                    sets.append("subscription_plan = ?")
                    vals.append(str(sub_plan).strip())
                if acct_status:
                    sets.append("account_status = ?")
                    vals.append(acct_status)
                    if not sale_status:
                        if acct_status in ("banned", "stolen"):
                            sets.append(
                                "sale_status = CASE WHEN sale_status = 'in_stock' THEN 'disabled' ELSE sale_status END"
                            )
                        elif acct_status == "normal":
                            sets.append(
                                "sale_status = CASE WHEN sale_status = 'disabled' THEN 'in_stock' ELSE sale_status END"
                            )
                        elif acct_status == "risk" and not entering_qr:
                            sets.append(
                                "sale_status = CASE WHEN LOWER(TRIM(group_name)) = '扫码养号' AND LOWER(COALESCE(sale_status, '')) IN ('', 'disabled', 'in_stock') THEN 'self_use' ELSE sale_status END"
                            )
                if reset_warm:
                    sets.append("created_at = ?")
                    vals.append(now_str)
                if game_tags is not None:
                    sets.append("game_tags = ?")
                    vals.append(game_tags)
                if issue_notes is not None:
                    sets.append("issue_notes = ?")
                    vals.append(issue_notes)

                vals.append(acc_id)
                cur = conn.execute(f"UPDATE accounts SET {', '.join(sets)} WHERE id = ?", vals)
                count += int(cur.rowcount)
        return count

    def batch_update_advanced_dto(self, req: dict[str, Any]) -> int:
        ids = [int(i) for i in ((req or {}).get("ids") or []) if int(i) > 0]
        if not ids:
            return 0
        proxy_lines: list[str] = []
        if req.get("updateProxy") and req.get("proxyMode") in ("list_1to1", "list_round_robin"):
            proxy_lines = [
                ln.strip()
                for ln in re.split(r"[\r\n]+", str(req.get("proxyText") or ""))
                if ln.strip()
            ]
            if not proxy_lines:
                raise ValueError("已选择按代理列表分配，但代理列表内容为空。")

        if len(ids) >= 5 or req.get("updatePassword") or req.get("updateRecoveryEmail") or req.get("updateRecoveryPassword"):
            try:
                self.create_rolling_backup(reason="before_batch_edit", max_keep=15, min_interval_minutes=0)
            except Exception:
                pass

        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        updated_count = 0
        with self._write_tx() as conn:
            for idx, acc_id in enumerate(ids):
                existing_row = conn.execute("SELECT * FROM accounts WHERE id = ?", (acc_id,)).fetchone()
                if existing_row is None:
                    continue
                acc = self._get_account_dto_in_conn(conn, acc_id)
                assert acc is not None
                was_qr = _is_scan_qr_group(acc.get("groupName"))

                if req.get("updateGroupName"):
                    acc["groupName"] = str(req.get("groupName") or "").strip()
                if req.get("updateBatchTag"):
                    acc["batchTag"] = str(req.get("batchTag") or "").strip()
                if req.get("updateCreatedAt") and str(req.get("createdAt") or "").strip():
                    acc["createdAt"] = normalize_datetime_str(req.get("createdAt"), acc["createdAt"])
                if req.get("updateCostPrice"):
                    acc["costPrice"] = req.get("costPrice")
                if req.get("updateSalePrice"):
                    acc["salePrice"] = req.get("salePrice")
                if req.get("updateNotes"):
                    mode = str(req.get("notesMode") or "append").strip().lower()
                    if mode == "clear":
                        acc["notes"] = ""
                    elif mode == "overwrite":
                        acc["notes"] = str(req.get("notes") or "").strip()
                    else:
                        acc["notes"] = _merge_notes_text(acc.get("notes"), req.get("notes"))
                if req.get("updateProxy"):
                    pmode = str(req.get("proxyMode") or "uniform").strip().lower()
                    if pmode == "clear":
                        acc["browserProxy"] = ""
                    elif pmode == "list_1to1":
                        if idx < len(proxy_lines):
                            acc["browserProxy"] = proxy_lines[idx]
                    elif pmode == "list_round_robin":
                        acc["browserProxy"] = proxy_lines[idx % len(proxy_lines)]
                    else:
                        acc["browserProxy"] = str(req.get("proxyText") or "").strip()
                if req.get("updateBrowserLang"):
                    acc["browserLang"] = str(req.get("browserLang") or "").strip()
                if req.get("updateRegion"):
                    acc["region"] = str(req.get("region") or "").strip()
                if req.get("updateRegYear"):
                    acc["regYear"] = str(req.get("regYear") or "").strip()
                if req.get("updatePlatform") and str(req.get("platform") or "").strip():
                    acc["platform"] = normalize_platform_dto(req.get("platform"))
                if req.get("updateOpenaiPlan") and str(req.get("openaiPlan") or "").strip():
                    acc["openaiPlan"] = str(req.get("openaiPlan")).strip().lower()
                if req.get("updateGcpStatus") and str(req.get("gcpStatus") or "").strip():
                    acc["gcpStatus"] = str(req.get("gcpStatus")).strip()
                if req.get("updateRtStatus") and str(req.get("rtStatus") or "").strip():
                    acc["rtStatus"] = str(req.get("rtStatus")).strip()
                if req.get("updateSubscriptionPlan"):
                    acc["subscriptionPlan"] = str(req.get("subscriptionPlan") or "").strip()
                if req.get("updateGameTags"):
                    gmode = str(req.get("gameTagsMode") or "append").strip().lower()
                    if gmode == "clear":
                        acc["gameTags"] = ""
                    elif gmode == "overwrite":
                        acc["gameTags"] = _normalize_comma_tags(req.get("gameTags"))
                    else:
                        acc["gameTags"] = _merge_comma_tags(acc.get("gameTags"), req.get("gameTags"))

                if req.get("updateAccountStatus"):
                    norm_as = str(req.get("accountStatus") or "").strip() or "normal"
                    acc["accountStatus"] = norm_as
                    if norm_as == "risk":
                        acc["createdAt"] = now_str
                    if req.get("issueNotes") is not None:
                        acc["issueNotes"] = str(req.get("issueNotes") or "").strip()
                    if not req.get("updateSaleStatus"):
                        if norm_as in ("banned", "stolen") and acc["saleStatus"] == "in_stock":
                            acc["saleStatus"] = "disabled"
                        elif norm_as == "normal" and acc["saleStatus"] == "disabled":
                            acc["saleStatus"] = "in_stock"

                if req.get("updateSaleStatus") and str(req.get("saleStatus") or "").strip():
                    acc["saleStatus"] = str(req.get("saleStatus")).strip()
                    if acc["saleStatus"] == "sold" and not acc.get("soldAt"):
                        acc["soldAt"] = now_str

                if req.get("updateBuyerInfo"):
                    acc["buyerInfo"] = str(req.get("buyerInfo") or "").strip()

                if req.get("updateGroupName") and _is_scan_qr_group(acc.get("groupName")):
                    was_disabled_or_stock = (not was_qr) or acc["saleStatus"].lower() == "disabled"
                    _apply_scan_qr_defaults(
                        acc,
                        None if was_disabled_or_stock else SCAN_QR_WARMING_GROUP_NAME,
                        now_str,
                        preserve_acct_status=bool(req.get("updateAccountStatus")),
                        preserve_sale_status=bool(req.get("updateSaleStatus")),
                        preserve_created_at=bool(req.get("updateCreatedAt")),
                    )

                cred_sec_changed = False
                if req.get("updatePassword") and str(req.get("password") or "").strip():
                    new_pwd = str(req["password"]).strip()
                    if acc["password"] != new_pwd:
                        if acc["password"]:
                            self._insert_field_history_in_conn(
                                conn, acc_id, "password", acc["password"], new_pwd, "批量修改密码自动归档", now_str
                            )
                        acc["password"] = new_pwd
                        acc["secPwdChanged"] = True
                        cred_sec_changed = True
                if req.get("updateRecoveryEmail"):
                    new_rec = str(req.get("recoveryEmail") or "").strip().lower()
                    if acc["recoveryEmail"].lower() != new_rec:
                        if acc["recoveryEmail"]:
                            self._insert_field_history_in_conn(
                                conn, acc_id, "recovery_email", acc["recoveryEmail"], new_rec, "批量修改辅邮自动归档", now_str
                            )
                        acc["recoveryEmail"] = new_rec
                        if new_rec:
                            acc["secRecoveryChanged"] = True
                            cred_sec_changed = True
                if req.get("updateRecoveryPassword"):
                    new_rpwd = str(req.get("recoveryPassword") or "").strip()
                    if acc["recoveryPassword"] != new_rpwd:
                        if acc["recoveryPassword"]:
                            self._insert_field_history_in_conn(
                                conn, acc_id, "recovery_password", acc["recoveryPassword"], new_rpwd, "批量修改辅邮密码自动归档", now_str
                            )
                        acc["recoveryPassword"] = new_rpwd

                if req.get("updateSecurityStatus") and str(req.get("securityStatus") or "").strip():
                    acc["securityStatus"] = str(req["securityStatus"]).strip()
                    acc["securityUpdatedAt"] = "" if acc["securityStatus"] == "unmodified" else now_str
                    if acc["securityStatus"] == "secured":
                        acc["secPwdChanged"] = True
                        acc["secRecoveryChanged"] = True
                        acc["sec2faReset"] = True
                        acc["secDevicesCleared"] = True
                elif cred_sec_changed:
                    acc["securityUpdatedAt"] = now_str
                    acc["securityStatus"] = compute_auto_security_status(
                        bool(acc.get("secPwdChanged")),
                        bool(acc.get("secRecoveryChanged")),
                        bool(acc.get("sec2faReset")),
                        bool(acc.get("secDevicesCleared")),
                        bool(acc.get("twoFaSecret")),
                        acc["securityStatus"],
                    )

                acc["updatedAt"] = now_str
                self._write_dto_in_conn(conn, acc, dict(existing_row))
                updated_count += 1
        return updated_count

    def execute_quick_sale_dto(self, req: dict[str, Any]) -> dict[str, Any]:
        acc_ids = [int(i) for i in ((req or {}).get("accountIds") or []) if int(i) > 0]
        if not acc_ids:
            return {"updatedCount": 0, "exportText": ""}
        with self._write_tx() as conn:
            offset = int(self._get_meta(conn, "totp_offset_seconds", "0") or 0)
            template = str(req.get("exportTemplate") or "").strip() or "{email}----{password}----{twoFaSecret}"
            placeholder = str(req.get("emptyPlaceholder") or "无") or "无"
            collapse = bool(req.get("collapseDelimiters", True))
            mark_as_sold = bool(req.get("markAsSold"))
            now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            lines: list[str] = []
            updated_count = 0

            for acc_id in acc_ids:
                existing_row = conn.execute("SELECT * FROM accounts WHERE id = ?", (acc_id,)).fetchone()
                if existing_row is None:
                    continue
                acc = self._get_account_dto_in_conn(conn, acc_id, offset)
                assert acc is not None
                if mark_as_sold:
                    acc["saleStatus"] = "sold"
                    acc["saleType"] = str(req.get("saleType") or "").strip() or "full"
                    acc["buyerInfo"] = str(req.get("buyerInfo") or "").strip()
                    if req.get("salePrice") is not None:
                        acc["salePrice"] = req.get("salePrice")
                    if str(req.get("saleNotes") or "").strip():
                        acc["saleNotes"] = str(req.get("saleNotes")).strip()
                    acc["soldAt"] = now_str
                    acc["updatedAt"] = now_str
                elif str(req.get("buyerInfo") or "").strip():
                    acc["buyerInfo"] = str(req.get("buyerInfo")).strip()

                exported_line = format_account_export(acc, template, offset, placeholder, collapse)
                lines.append(exported_line)
                if mark_as_sold:
                    acc["deliverySnapshot"] = exported_line
                    self._write_dto_in_conn(conn, acc, dict(existing_row))
                    updated_count += 1

        return {
            "updatedCount": updated_count,
            "exportText": join_multi_account_export_lines(lines, req.get("multiAccountStyle")),
        }

    def _load_existing_platform_emails_in_conn(self, conn) -> tuple[set[str], int]:
        offset = int(self._get_meta(conn, "totp_offset_seconds", "0") or 0)
        existing: set[str] = set()
        for r in conn.execute("SELECT account_type, account FROM accounts").fetchall():
            plat = account_type_to_platform(r["account_type"])
            em = str(r["account"] or "").strip().lower()
            if em:
                existing.add(f"{plat}:{em}")
                if plat == "google":
                    existing.add(em)
        return existing, offset

    def preview_import_dto(self, raw_text: str, default_platform: str = "auto") -> list[dict[str, Any]]:
        with self._connect() as conn:
            existing, offset = self._load_existing_platform_emails_in_conn(conn)
        return [it.to_dto() for it in parse_batch_text(raw_text, existing, offset, default_platform)]

    def preview_import_archive_files_dto(
        self, files: list[tuple[str, bytes]], default_platform: str = "auto"
    ) -> dict[str, Any]:
        with self._connect() as conn:
            existing, offset = self._load_existing_platform_emails_in_conn(conn)
        return parse_archive_files(files, existing, offset, default_platform).to_dto()

    def refresh_import_preview_items_dto(
        self, items: list[dict[str, Any]], default_platform: str = "auto"
    ) -> list[dict[str, Any]]:
        if not items:
            return []
        with self._connect() as conn:
            existing, _ = self._load_existing_platform_emails_in_conn(conn)
        norm_def = (default_platform or "auto").strip().lower()
        explicit = norm_def in ("google", "chatgpt", "claude", "other")
        out: list[dict[str, Any]] = []
        for raw in items:
            it = dict(raw)
            if explicit:
                it["platform"] = norm_def
            elif not str(it.get("platform") or "").strip():
                it["platform"] = "google"
            email = str(it.get("email") or "").strip().lower()
            plat = normalize_platform_dto(it.get("platform"))
            it["existsInDb"] = bool(
                email and (f"{plat}:{email}" in existing or (plat == "google" and email in existing))
            )
            out.append(it)
        return out

    def _apply_imported_rt_fields(self, target: dict[str, Any], item: dict[str, Any], now_str: str) -> bool:
        rt_json = str(item.get("rtJson") or "").strip()
        rt_tok = str(item.get("rtToken") or "").strip()
        if not rt_json and not rt_tok:
            return False
        rt_inspect = inspect_rt_json(rt_json) if rt_json else None
        if rt_json:
            target["rtJson"] = (
                rt_inspect.formatted_json
                if rt_inspect and rt_inspect.is_valid_json and rt_inspect.formatted_json
                else rt_json
            )
        token = rt_tok or (rt_inspect.extracted_token if rt_inspect else "")
        if token:
            target["rtToken"] = token
        em = str(item.get("rtEmailMatch") or "").strip().lower() or (
            rt_inspect.extracted_email if rt_inspect and rt_inspect.extracted_email else target["email"]
        )
        if em:
            target["rtEmailMatch"] = em
        tier = str(item.get("rtTier") or "").strip() or (rt_inspect.extracted_tier if rt_inspect else "")
        if tier:
            target["rtTier"] = tier
        proj = str(item.get("gcpProjectId") or "").strip() or (
            rt_inspect.extracted_project_id if rt_inspect else ""
        )
        if proj:
            target["gcpProjectId"] = proj

        if rt_inspect and rt_inspect.is_expired:
            target["rtStatus"] = "expired"
        elif rt_inspect and rt_inspect.is_region_unsupported:
            target["rtStatus"] = "banned"
            target["gcpStatus"] = "region_unsupported"
        elif rt_inspect and rt_inspect.is_banned_or_forbidden:
            target["rtStatus"] = "banned"
            target["gcpStatus"] = "project_suspended"
        elif str(item.get("rtStatus") or "").strip():
            target["rtStatus"] = str(item["rtStatus"]).strip()
        elif target.get("rtToken"):
            target["rtStatus"] = "valid"
        target["rtUpdatedAt"] = now_str
        return True

    def import_batch_dto(self, req: dict[str, Any]) -> dict[str, Any]:
        res = {"inserted": 0, "updated": 0, "skipped": 0, "failed": 0, "warnings": [], "rtAttachedAccountIds": []}
        items = list((req or {}).get("items") or [])
        if not items:
            return res

        try:
            self.create_rolling_backup(reason="before_import", max_keep=15, min_interval_minutes=0)
        except Exception:
            pass

        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        eff_created_at = normalize_datetime_str(req.get("customCreatedAt"), now_str)
        raw_sale = str(req.get("initialSaleStatus") or "").strip()
        eff_sale = raw_sale if raw_sale in ("self_use", "disabled", "in_stock") else "warming"
        default_notes = str(req.get("defaultNotes") or "").strip()
        eff_group = str(req.get("groupName") or "").strip()
        eff_batch = str(req.get("batchTag") or "").strip()
        def_plat_req = str(req.get("defaultPlatform") or "").strip()
        dup_strategy = str(req.get("duplicateStrategy") or "skip").strip().lower()
        seen: set[str] = set()

        with self._write_tx() as conn:
            for item in items:
                eff_plat = (
                    normalize_platform_dto(def_plat_req)
                    if def_plat_req and def_plat_req.lower() != "auto"
                    else normalize_platform_dto(item.get("platform"))
                )
                has_oai = eff_plat in ("chatgpt", "claude") and bool(
                    str(item.get("openaiApiKey") or "").strip()
                    or str(item.get("openaiAccessToken") or "").strip()
                )
                has_rt = bool(str(item.get("rtToken") or "").strip() or str(item.get("rtJson") or "").strip())
                email = str(item.get("email") or "").strip().lower()
                if not item.get("isValid") or not email or (
                    not str(item.get("password") or "").strip() and not has_oai and not has_rt
                ):
                    res["failed"] += 1
                    continue
                if f"{eff_plat}:{email}" in seen:
                    res["skipped"] += 1
                    res["warnings"].append(f"批次内重复邮箱已跳过: {email}")
                    continue
                seen.add(f"{eff_plat}:{email}")

                merged_notes = _merge_notes_text(item.get("notes"), default_notes)
                existing = self._find_account_by_email_in_conn(conn, email, eff_plat)
                if existing is None:
                    oai_expire = ""
                    oai_plan = str(item.get("openaiPlan") or "none").strip().lower() or "none"
                    if item.get("openaiAccessToken") or item.get("openaiApiKey"):
                        ins = inspect_openai_credential(item.get("openaiAccessToken"), item.get("openaiApiKey"))
                        if oai_plan in ("", "none") and ins.detected_plan:
                            oai_plan = ins.detected_plan
                        oai_expire = ins.expire_at
                    dto: dict[str, Any] = {
                        "id": 0,
                        "platform": eff_plat,
                        "accountTitle": str(item.get("accountTitle") or "").strip(),
                        "groupName": eff_group,
                        "email": email,
                        "password": str(item.get("password") or "").strip(),
                        "recoveryEmail": str(item.get("recoveryEmail") or "").strip().lower(),
                        "recoveryPassword": str(item.get("recoveryPassword") or "").strip(),
                        "twoFaSecret": normalize_secret(item.get("twoFaSecret") or ""),
                        "backupCodes": "",
                        "regYear": str(item.get("regYear") or "").strip(),
                        "region": str(item.get("region") or "").strip(),
                        "phone": "",
                        "batchTag": eff_batch,
                        "tags": "",
                        "openaiPlan": oai_plan,
                        "openaiAccessToken": str(item.get("openaiAccessToken") or "").strip(),
                        "openaiApiKey": str(item.get("openaiApiKey") or "").strip(),
                        "openaiPlanExpireAt": oai_expire,
                        "gcpProjectId": str(item.get("gcpProjectId") or "").strip(),
                        "costPrice": req.get("defaultCostPrice"),
                        "salePrice": req.get("defaultSalePrice"),
                        "notes": merged_notes,
                        "securityStatus": "unmodified",
                        "accountStatus": "normal",
                        "saleStatus": eff_sale,
                        "rtStatus": "none",
                        "gcpStatus": "none",
                        "createdAt": eff_created_at,
                        "updatedAt": now_str,
                    }
                    self._apply_imported_rt_fields(dto, item, now_str)
                    new_id = self._write_dto_in_conn(conn, dto, None)
                    res["inserted"] += 1
                    if dto.get("rtToken") or dto.get("rtJson"):
                        res["rtAttachedAccountIds"].append(new_id)
                elif dup_strategy == "skip":
                    res["skipped"] += 1
                elif dup_strategy == "fill_empty":
                    existing_row = dict(conn.execute("SELECT * FROM accounts WHERE id = ?", (existing["id"],)).fetchone())
                    changed = False
                    rt_attached = False
                    for dto_k, item_k, norm in (
                        ("password", "password", str.strip),
                        ("recoveryEmail", "recoveryEmail", lambda s: s.strip().lower()),
                        ("recoveryPassword", "recoveryPassword", str.strip),
                        ("twoFaSecret", "twoFaSecret", normalize_secret),
                        ("regYear", "regYear", str.strip),
                        ("region", "region", str.strip),
                        ("openaiApiKey", "openaiApiKey", str.strip),
                        ("openaiAccessToken", "openaiAccessToken", str.strip),
                        ("gcpProjectId", "gcpProjectId", str.strip),
                    ):
                        val = norm(str(item.get(item_k) or ""))
                        if not existing.get(dto_k) and val:
                            existing[dto_k] = val
                            changed = True
                    if not existing.get("groupName") and eff_group:
                        existing["groupName"] = eff_group
                        changed = True
                    if not existing.get("batchTag") and eff_batch:
                        existing["batchTag"] = eff_batch
                        changed = True
                    if existing.get("costPrice") is None and req.get("defaultCostPrice") is not None:
                        existing["costPrice"] = req["defaultCostPrice"]
                        changed = True
                    if existing.get("salePrice") is None and req.get("defaultSalePrice") is not None:
                        existing["salePrice"] = req["defaultSalePrice"]
                        changed = True
                    if not existing.get("notes") and merged_notes:
                        existing["notes"] = merged_notes
                        changed = True
                    if (item.get("rtJson") or item.get("rtToken")) and not existing.get("rtToken"):
                        if self._apply_imported_rt_fields(existing, item, now_str):
                            changed = True
                            rt_attached = True
                    if changed:
                        existing["updatedAt"] = now_str
                        self._write_dto_in_conn(conn, existing, existing_row)
                        res["updated"] += 1
                        if rt_attached:
                            res["rtAttachedAccountIds"].append(existing["id"])
                    else:
                        res["skipped"] += 1
                elif dup_strategy == "overwrite":
                    existing_row = dict(conn.execute("SELECT * FROM accounts WHERE id = ?", (existing["id"],)).fetchone())
                    new_pwd = str(item.get("password") or "").strip()
                    new_rec = str(item.get("recoveryEmail") or "").strip().lower()
                    new_2fa = normalize_secret(item.get("twoFaSecret") or "")
                    if existing["password"] and new_pwd and existing["password"] != new_pwd:
                        self._insert_field_history_in_conn(conn, existing["id"], "password", existing["password"], new_pwd, "批量导入覆盖自动归档", now_str)
                    if existing["recoveryEmail"] and new_rec and existing["recoveryEmail"] != new_rec:
                        self._insert_field_history_in_conn(conn, existing["id"], "recovery_email", existing["recoveryEmail"], new_rec, "批量导入覆盖自动归档", now_str)
                    if existing["twoFaSecret"] and new_2fa and existing["twoFaSecret"] != new_2fa:
                        self._insert_field_history_in_conn(conn, existing["id"], "two_fa_secret", existing["twoFaSecret"], new_2fa, "批量导入覆盖自动归档", now_str)
                    if new_pwd:
                        existing["password"] = new_pwd
                    if new_rec:
                        existing["recoveryEmail"] = new_rec
                    if str(item.get("recoveryPassword") or "").strip():
                        existing["recoveryPassword"] = str(item["recoveryPassword"]).strip()
                    if new_2fa:
                        existing["twoFaSecret"] = new_2fa
                    for dto_k, item_k in (
                        ("regYear", "regYear"),
                        ("region", "region"),
                        ("openaiApiKey", "openaiApiKey"),
                        ("openaiAccessToken", "openaiAccessToken"),
                        ("gcpProjectId", "gcpProjectId"),
                    ):
                        val = str(item.get(item_k) or "").strip()
                        if val:
                            existing[dto_k] = val
                    if eff_group:
                        existing["groupName"] = eff_group
                    if eff_batch:
                        existing["batchTag"] = eff_batch
                    if str(item.get("openaiPlan") or "").strip():
                        existing["openaiPlan"] = str(item["openaiPlan"]).strip().lower()
                    rt_updated = self._apply_imported_rt_fields(existing, item, now_str)
                    if req.get("defaultCostPrice") is not None:
                        existing["costPrice"] = req["defaultCostPrice"]
                    if req.get("defaultSalePrice") is not None:
                        existing["salePrice"] = req["defaultSalePrice"]
                    if merged_notes:
                        existing["notes"] = _merge_notes_text(existing.get("notes"), merged_notes)
                    if str(req.get("customCreatedAt") or "").strip():
                        existing["createdAt"] = eff_created_at
                    existing["updatedAt"] = now_str
                    self._write_dto_in_conn(conn, existing, existing_row)
                    res["updated"] += 1
                    if rt_updated:
                        res["rtAttachedAccountIds"].append(existing["id"])
        return res

    def import_rt_json_batch_dto(self, items: list[dict[str, Any]]) -> dict[str, Any]:
        res = {"matchedCount": 0, "unmatchedCount": 0, "unmatchedItems": [], "matchedAccountIds": []}
        if not items:
            return res
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with self._write_tx() as conn:
            for item in items:
                raw_content = str(item.get("RawContent") or item.get("rawContent") or "").strip()
                file_name = str(item.get("FileName") or item.get("fileName") or "upload.json")
                if not raw_content:
                    continue
                try:
                    parsed = json.loads(raw_content)
                except Exception as exc:
                    res["unmatchedCount"] += 1
                    res["unmatchedItems"].append(f"{file_name}: JSON 解析失败 ({exc})")
                    continue

                if isinstance(parsed, list):
                    entries = [
                        (f"{file_name}[{idx}]", json.dumps(el, ensure_ascii=False, indent=2))
                        for idx, el in enumerate(parsed, 1)
                    ]
                elif isinstance(parsed, dict) and isinstance(parsed.get("accounts"), list):
                    entries = [
                        (f"{file_name}[{idx}]", json.dumps(el, ensure_ascii=False, indent=2))
                        for idx, el in enumerate(parsed["accounts"], 1)
                    ]
                else:
                    entries = [(file_name, raw_content)]

                for hint, single_raw in entries:
                    ins = inspect_rt_json(single_raw)
                    cand_email = ins.extracted_email
                    if not cand_email and hint:
                        m = re.search(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}", hint)
                        if m:
                            cand_email = m.group(0).lower()
                    if not cand_email:
                        res["unmatchedCount"] += 1
                        res["unmatchedItems"].append(f"{hint}: 未在 JSON 或文件名中识别出关联邮箱")
                        continue

                    acc = self._find_account_by_email_in_conn(conn, cand_email, "google") or self._find_account_by_email_in_conn(conn, cand_email, None)
                    if acc is None:
                        # Flexible dot/plus gmail search
                        target_norm = normalize_gmail_address(cand_email)
                        for r in conn.execute("SELECT id, account FROM accounts").fetchall():
                            if normalize_gmail_address(r["account"]) == target_norm:
                                acc = self._get_account_dto_in_conn(conn, int(r["id"]))
                                break
                    if acc is None:
                        res["unmatchedCount"] += 1
                        res["unmatchedItems"].append(f"{cand_email}: 账号库中尚未录入该邮箱")
                        continue

                    existing_row = dict(conn.execute("SELECT * FROM accounts WHERE id = ?", (acc["id"],)).fetchone())
                    if ins.extracted_token or not acc.get("rtJson"):
                        acc["rtJson"] = ins.formatted_json
                    if ins.extracted_token:
                        acc["rtToken"] = ins.extracted_token
                    acc["rtEmailMatch"] = ins.extracted_email
                    if ins.extracted_tier:
                        acc["rtTier"] = ins.extracted_tier
                    if not str(acc.get("gcpProjectId") or "").strip() and ins.extracted_project_id:
                        acc["gcpProjectId"] = ins.extracted_project_id
                    if ins.is_expired:
                        acc["rtStatus"] = "expired"
                        acc["gcpNotes"] = merge_auto_gcp_note(
                            acc.get("gcpNotes"),
                            f"导入反重力状态：{ins.ban_reason}" if ins.ban_reason else "导入反重力状态：RT 已失效或被撤销 (invalid_grant)",
                        )
                        if acc.get("gcpStatus") == "project_suspended":
                            acc["gcpStatus"] = "none"
                    elif ins.is_region_unsupported:
                        acc["rtStatus"] = "banned"
                        acc["gcpStatus"] = "region_unsupported"
                        acc["gcpNotes"] = merge_auto_gcp_note(
                            acc.get("gcpNotes"),
                            f"导入反重力状态：地区不支持 ({ins.ban_reason})" if ins.ban_reason else "导入反重力状态：账号地区不支持反重力 (UNSUPPORTED_LOCATION)",
                        )
                    elif ins.is_banned_or_forbidden:
                        acc["rtStatus"] = "banned"
                        acc["gcpStatus"] = "project_suspended"
                        acc["gcpNotes"] = merge_auto_gcp_note(
                            acc.get("gcpNotes"),
                            f"导入反重力状态：{ins.ban_reason}" if ins.ban_reason else "导入反重力状态：账号无权限 / 403 受限",
                        )
                    elif acc.get("rtToken"):
                        acc["rtStatus"] = "valid"
                    acc["rtUpdatedAt"] = now_str
                    acc["updatedAt"] = now_str
                    self._write_dto_in_conn(conn, acc, existing_row)
                    res["matchedCount"] += 1
                    if acc["id"] not in res["matchedAccountIds"]:
                        res["matchedAccountIds"].append(acc["id"])
        return res

    # ------------------------------------------------------------------
    # GCP / Region / Fingerprint Persistence Helpers
    # ------------------------------------------------------------------

    def apply_auto_gcp_check_result(
        self,
        account_id: int,
        detected_status: str,
        detected_project_id: str | None = None,
        detected_expiry_date: str | None = None,
        auto_summary: str | None = None,
        detected_rt_status: str | None = None,
        detected_rt_tier: str | None = None,
        detected_region: str | None = None,
    ) -> dict[str, Any] | None:
        now = datetime.now()
        now_str = now.strftime("%Y-%m-%d %H:%M:%S")
        with self._write_tx() as conn:
            existing_row = conn.execute("SELECT * FROM accounts WHERE id = ?", (int(account_id),)).fetchone()
            if existing_row is None:
                return None
            existing = self._get_account_dto_in_conn(conn, int(account_id))
            assert existing is not None
            existing["gcpStatus"] = (detected_status or "none").strip() or "none"
            if detected_project_id and detected_project_id.strip():
                existing["gcpProjectId"] = detected_project_id.strip()
            if detected_expiry_date and detected_expiry_date.strip():
                existing["gcpExpiryDate"] = detected_expiry_date.strip()
            if detected_rt_status and detected_rt_status.strip():
                existing["rtStatus"] = detected_rt_status.strip()
                existing["rtUpdatedAt"] = now_str
            if detected_rt_tier and detected_rt_tier.strip():
                existing["rtTier"] = detected_rt_tier.strip()
            if detected_region and detected_region.strip():
                clean_reg = detected_region.strip()
                if (
                    not existing["region"]
                    or existing["region"].lower() == "timeout"
                    or not are_same_country_name(existing["region"], clean_reg)
                ):
                    existing["region"] = clean_reg
            if auto_summary is not None:
                existing["gcpNotes"] = merge_auto_gcp_note(existing.get("gcpNotes"), auto_summary, now)
            existing["updatedAt"] = now_str
            self._write_dto_in_conn(conn, existing, dict(existing_row))
            return self._get_account_dto_in_conn(conn, int(account_id))

    def apply_fetched_region_result(self, account_id: int, detected_region: str) -> dict[str, Any] | None:
        if not detected_region or not str(detected_region).strip():
            return self.get_account_dto(int(account_id))
        now = datetime.now()
        now_str = now.strftime("%Y-%m-%d %H:%M:%S")
        clean_reg = str(detected_region).strip()
        with self._write_tx() as conn:
            existing_row = conn.execute("SELECT * FROM accounts WHERE id = ?", (int(account_id),)).fetchone()
            if existing_row is None:
                return None
            existing = self._get_account_dto_in_conn(conn, int(account_id))
            assert existing is not None
            existing["region"] = clean_reg
            existing["updatedAt"] = now_str
            is_unsupp, canonical = is_unsupported_antigravity_region(clean_reg)
            if is_unsupp:
                if existing["gcpStatus"] not in ("project_suspended", "billing_suspended", "card_failed", "trial_300"):
                    existing["gcpStatus"] = "region_unsupported"
                existing["gcpNotes"] = merge_auto_gcp_note(
                    existing.get("gcpNotes"),
                    f"Google Terms 归属地为「{canonical}」（反重力不支持 · 请改区或仅作他用）",
                    now,
                )
            elif existing["gcpStatus"] == "region_unsupported":
                existing["gcpNotes"] = merge_auto_gcp_note(
                    existing.get("gcpNotes"),
                    f"Google Terms 归属地已更新为「{clean_reg}」（支持反重力，可重新测GCP）",
                    now,
                )
            self._write_dto_in_conn(conn, existing, dict(existing_row))
            return self._get_account_dto_in_conn(conn, int(account_id))

    def update_rt_status_only(self, account_id: int, rt_status: str) -> dict[str, Any] | None:
        if not rt_status or not str(rt_status).strip():
            return self.get_account_dto(int(account_id))
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with self._write_tx() as conn:
            conn.execute(
                "UPDATE accounts SET rt_status = ?, rt_updated_at = ?, updated_at = ? WHERE id = ?",
                (str(rt_status).strip(), now_str, now_str, int(account_id)),
            )
            return self._get_account_dto_in_conn(conn, int(account_id))

    def record_gcp_check_timeout(self, account_id: int, timeout_note: str | None = None) -> dict[str, Any] | None:
        return self.apply_auto_gcp_check_result(
            account_id,
            "timeout",
            auto_summary=(timeout_note or "").strip() or "GCP 检测超时 (请检查代理/网络)",
        )

    def regenerate_account_fingerprint_dto(self, account_id: int) -> dict[str, Any]:
        acc = self.get_account_dto(int(account_id))
        if acc is None:
            raise ValueError("找不到指定的账号记录。")
        fresh = ensure_or_generate_fingerprint(acc, force_regenerate=True)
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with self._write_tx() as conn:
            conn.execute(
                "UPDATE accounts SET fingerprint_json = ?, updated_at = ? WHERE id = ?",
                (serialize_fingerprint(fresh), now_str, int(account_id)),
            )
            return self._get_account_dto_in_conn(conn, int(account_id))  # type: ignore[return-value]

    def save_account_fingerprint_and_env_dto(
        self,
        account_id: int,
        fp: dict[str, Any],
        browser_proxy: str | None = None,
        browser_lang: str | None = None,
        google_proxy_enabled: bool | None = None,
    ) -> dict[str, Any]:
        with self._write_tx() as conn:
            existing_row = conn.execute("SELECT * FROM accounts WHERE id = ?", (int(account_id),)).fetchone()
            if existing_row is None:
                raise ValueError("找不到指定的账号记录。")
            existing = self._get_account_dto_in_conn(conn, int(account_id))
            assert existing is not None
            if browser_proxy is not None:
                existing["browserProxy"] = browser_proxy.strip()
            if browser_lang is not None:
                existing["browserLang"] = browser_lang.strip()
            if google_proxy_enabled is not None:
                existing["googleProxyEnabled"] = bool(google_proxy_enabled)

            fp_copy = dict(fp or {})
            os_name = str(fp_copy.get("os") or "Windows 11")
            fp_copy["platformVersion"] = "10.0.0" if "10" in os_name else "15.0.0"
            fp_copy["cpuCores"] = max(2, min(64, int(fp_copy.get("cpuCores") or 8)))
            fp_copy["memoryGb"] = max(4, min(128, int(fp_copy.get("memoryGb") or 16)))
            if int(fp_copy.get("screenWidth") or 0) < 800:
                fp_copy["screenWidth"] = 1920
            if int(fp_copy.get("screenHeight") or 0) < 600:
                fp_copy["screenHeight"] = 1080
            if str(fp_copy.get("timezoneMode") or "").lower() == "match_region":
                tz, loc = resolve_timezone_and_locale_by_region(existing["region"], existing["browserLang"])
                fp_copy["timezone"] = tz
                fp_copy["locale"] = loc
            elif existing["browserLang"] and existing["browserLang"].lower() not in ("default", "match_region"):
                fp_copy["locale"] = existing["browserLang"]

            existing["fingerprint"] = fp_copy
            existing["fingerprintJson"] = serialize_fingerprint(fp_copy)
            existing["updatedAt"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            self._write_dto_in_conn(conn, existing, dict(existing_row))
            return self._get_account_dto_in_conn(conn, int(account_id))  # type: ignore[return-value]

    def batch_regenerate_fingerprints_dto(self, account_ids: list[int]) -> int:
        ids = sorted({int(i) for i in (account_ids or []) if int(i) > 0})
        if not ids:
            return 0
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        updated = 0
        with self._write_tx() as conn:
            for acc_id in ids:
                acc = self._get_account_dto_in_conn(conn, acc_id)
                if acc is None:
                    continue
                fresh = ensure_or_generate_fingerprint(acc, force_regenerate=True)
                cur = conn.execute(
                    "UPDATE accounts SET fingerprint_json = ?, updated_at = ? WHERE id = ?",
                    (serialize_fingerprint(fresh), now_str, acc_id),
                )
                updated += int(cur.rowcount)
        return updated

    def get_live_totp_batch_dto(self) -> dict[str, Any]:
        with self._connect() as conn:
            offset = int(self._get_meta(conn, "totp_offset_seconds", "0") or 0)
            auto_check_gcp = str(self._get_meta(conn, "auto_check_gcp_on_warmup", "false")).lower() == "true"
            rows = conn.execute("SELECT id, secret_key FROM accounts").fetchall()

        now_unix = int(time.time())
        eff_now = now_unix + offset
        remaining = 30 - (eff_now % 30)

        inspecting_cb = getattr(self, "get_inspecting_account_ids_cb", None)
        inspecting_ids = list(inspecting_cb()) if callable(inspecting_cb) else []
        inspecting_set = set(inspecting_ids)
        running_cb = getattr(self, "is_profile_running_cb", None)

        codes: list[dict[str, Any]] = []
        running_ids: list[int] = []
        for r in rows:
            acc_id = int(r["id"])
            is_running = (acc_id not in inspecting_set) and callable(running_cb) and bool(running_cb(acc_id))
            if is_running:
                running_ids.append(acc_id)
            secret = normalize_secret(self._decrypt_val(r["secret_key"]))
            if not secret:
                continue
            cur_code, nxt_code, _, _ = get_current_and_next_code(secret, offset)
            if not cur_code:
                continue
            codes.append(
                {
                    "id": acc_id,
                    "currentTotp": cur_code,
                    "nextTotp": nxt_code,
                    "browserRunning": is_running,
                }
            )

        transitions_cb = getattr(self, "check_warmup_transitions_cb", None)
        if callable(transitions_cb):
            try:
                transitions_cb(auto_check_gcp)
            except Exception:
                pass

        return {
            "remainingSeconds": remaining,
            "serverUnixSeconds": eff_now,
            "codes": codes,
            "runningBrowserIds": running_ids,
            "gcpCheckingIds": inspecting_ids,
        }

    def get_top_own_recovery_emails(self, limit: int = 2) -> list[str]:
        target_limit = max(1, int(limit or 2))
        lst = [DEFAULT_PINNED_RECOVERY_EMAIL]
        if target_limit == 1:
            return lst
        try:
            with self._connect() as conn:
                rows = conn.execute(
                    """
                    SELECT LOWER(TRIM(recovery_email)) AS r, COUNT(*) AS cnt
                    FROM accounts WHERE TRIM(recovery_email) <> '' AND recovery_email LIKE '%@%'
                    GROUP BY r ORDER BY MAX(sec_recovery_changed) DESC, cnt DESC LIMIT ?
                    """,
                    (target_limit + 2,),
                ).fetchall()
            for r in rows:
                em = str(r["r"] or "").strip()
                if em and all(em.lower() != e.lower() for e in lst):
                    lst.append(em)
                if len(lst) >= target_limit:
                    break
        except Exception:
            pass
        return lst

    def get_top_own_phones(self, limit: int = 2) -> list[str]:
        target_limit = max(1, int(limit or 2))
        lst = [DEFAULT_PINNED_PHONE]
        if target_limit == 1:
            return lst
        try:
            with self._connect() as conn:
                rows = conn.execute(
                    "SELECT TRIM(phone) AS p, COUNT(*) AS cnt FROM accounts WHERE TRIM(phone) <> '' GROUP BY p ORDER BY cnt DESC LIMIT ?",
                    (target_limit + 2,),
                ).fetchall()
            for r in rows:
                ph = str(r["p"] or "").strip()
                if ph and all(ph.lower() != p.lower() for p in lst):
                    lst.append(ph)
                if len(lst) >= target_limit:
                    break
        except Exception:
            pass
        return lst

    # ------------------------------------------------------------------
    # Groups, Subscriptions, Settings, Master Password & AGBAK1 Backups
    # ------------------------------------------------------------------

    def _get_merged_groups_in_conn(self, conn) -> list[dict[str, str]]:
        raw = self._get_meta(conn, "custom_groups_json", "") or ""
        saved: list[dict[str, Any]] = []
        if raw.strip():
            try:
                loaded = json.loads(raw)
                if isinstance(loaded, list):
                    saved = loaded
            except Exception:
                saved = []
        grp_map: dict[str, dict[str, str]] = {}
        for g in saved:
            name = str((g or {}).get("name") or "").strip()
            if name:
                grp_map[name.lower()] = {
                    "name": name,
                    "color": str((g or {}).get("color") or "indigo").strip().lower() or "indigo",
                }
        rows = conn.execute("SELECT DISTINCT group_name FROM accounts WHERE group_name <> '' ORDER BY group_name").fetchall()
        idx = len(grp_map)
        for r in rows:
            g_name = str(r["group_name"] or "").strip()
            if g_name and g_name.lower() not in grp_map:
                grp_map[g_name.lower()] = {
                    "name": g_name,
                    "color": GROUP_COLOR_PALETTE[idx % len(GROUP_COLOR_PALETTE)],
                }
                idx += 1
        return list(grp_map.values())

    def save_custom_groups_dto(self, groups: list[dict[str, Any]]) -> list[dict[str, str]]:
        dedup: dict[str, dict[str, str]] = {}
        for g in groups or []:
            name = str((g or {}).get("name") or "").strip()
            if name and name.lower() not in dedup:
                dedup[name.lower()] = {
                    "name": name,
                    "color": str((g or {}).get("color") or "indigo").strip().lower() or "indigo",
                }
        with self._write_tx() as conn:
            self._set_meta(conn, "custom_groups_json", json.dumps(list(dedup.values()), ensure_ascii=False))
            return self._get_merged_groups_in_conn(conn)

    def rename_account_group_dto(self, old_name: str, new_name: str, color: str | None = None) -> list[dict[str, str]]:
        clean_old = (old_name or "").strip()
        clean_new = (new_name or "").strip()
        if not clean_old or not clean_new:
            raise ValueError("分组名称不能为空。")
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with self._write_tx() as conn:
            conn.execute(
                "UPDATE accounts SET group_name = ?, updated_at = ? WHERE group_name = ? COLLATE NOCASE",
                (clean_new, now_str, clean_old),
            )
            groups = [g for g in self._get_merged_groups_in_conn(conn) if g["name"].lower() != clean_old.lower()]
            target = next((g for g in groups if g["name"].lower() == clean_new.lower()), None)
            if target:
                target["name"] = clean_new
                if color and color.strip():
                    target["color"] = color.strip().lower()
            else:
                groups.append({"name": clean_new, "color": (color or "indigo").strip().lower() or "indigo"})
            self._set_meta(conn, "custom_groups_json", json.dumps(groups, ensure_ascii=False))
            return self._get_merged_groups_in_conn(conn)

    def delete_account_group_dto(self, group_name: str) -> list[dict[str, str]]:
        clean = (group_name or "").strip()
        with self._write_tx() as conn:
            if not clean:
                return self._get_merged_groups_in_conn(conn)
            now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            conn.execute(
                "UPDATE accounts SET group_name = '', updated_at = ? WHERE group_name = ? COLLATE NOCASE",
                (now_str, clean),
            )
            remaining = [g for g in self._get_merged_groups_in_conn(conn) if g["name"].lower() != clean.lower()]
            self._set_meta(conn, "custom_groups_json", json.dumps(remaining, ensure_ascii=False))
            return self._get_merged_groups_in_conn(conn)

    def _get_merged_subscriptions_in_conn(self, conn) -> list[dict[str, str]]:
        raw = self._get_meta(conn, "custom_subscriptions_json", "") or ""
        saved: list[dict[str, Any]] = []
        if raw.strip():
            try:
                loaded = json.loads(raw)
                if isinstance(loaded, list):
                    saved = loaded
            except Exception:
                saved = []
        sub_map: dict[str, dict[str, str]] = {}
        for s in saved:
            ck = str((s or {}).get("key") or "").strip()
            cl = str((s or {}).get("label") or "").strip()
            if not ck and not cl:
                continue
            key = ck or cl
            label = cl or key
            short_label = str((s or {}).get("shortLabel") or "").strip() or label[:8]
            color = str((s or {}).get("color") or "purple").strip().lower() or "purple"
            icon = str((s or {}).get("icon") or "⭐").strip() or "⭐"
            sub_map[key.lower()] = {
                "key": key,
                "label": label,
                "shortLabel": short_label,
                "color": color,
                "badgeClass": str((s or {}).get("badgeClass") or "")
                or f"bg-{color}-500/15 text-{color}-300 border-{color}-500/35 hover:border-{color}-400",
                "dotClass": str((s or {}).get("dotClass") or "") or f"bg-{color}-400",
                "icon": icon,
            }

        rows = conn.execute(
            "SELECT DISTINCT subscription_plan FROM accounts WHERE subscription_plan <> '' AND subscription_plan IS NOT NULL ORDER BY subscription_plan"
        ).fetchall()
        idx = len(sub_map)
        for r in rows:
            plan = str(r["subscription_plan"] or "").strip()
            if not plan or plan.lower() in BUILT_IN_SUBSCRIPTION_KEYS or plan.lower() in ("none", "无", "无订阅"):
                continue
            if plan.lower() not in sub_map:
                color = SUBSCRIPTION_COLOR_PALETTE[idx % len(SUBSCRIPTION_COLOR_PALETTE)]
                sub_map[plan.lower()] = {
                    "key": plan,
                    "label": plan,
                    "shortLabel": plan[:8],
                    "color": color,
                    "badgeClass": f"bg-{color}-500/15 text-{color}-300 border-{color}-500/35 hover:border-{color}-400",
                    "dotClass": f"bg-{color}-400",
                    "icon": "⭐",
                }
                idx += 1
        return list(sub_map.values())

    def save_custom_subscriptions_dto(self, subs: list[dict[str, Any]]) -> list[dict[str, str]]:
        dedup: dict[str, dict[str, str]] = {}
        for s in subs or []:
            ck = str((s or {}).get("key") or "").strip()
            cl = str((s or {}).get("label") or "").strip()
            if not ck and not cl:
                continue
            key = ck or cl
            if key.lower() in dedup:
                continue
            label = cl or key
            short_label = str((s or {}).get("shortLabel") or "").strip() or label[:8]
            color = str((s or {}).get("color") or "purple").strip().lower() or "purple"
            icon = str((s or {}).get("icon") or "⭐").strip() or "⭐"
            dedup[key.lower()] = {
                "key": key,
                "label": label,
                "shortLabel": short_label,
                "color": color,
                "badgeClass": str((s or {}).get("badgeClass") or "")
                or f"bg-{color}-500/15 text-{color}-300 border-{color}-500/35 hover:border-{color}-400",
                "dotClass": str((s or {}).get("dotClass") or "") or f"bg-{color}-400",
                "icon": icon,
            }
        with self._write_tx() as conn:
            self._set_meta(conn, "custom_subscriptions_json", json.dumps(list(dedup.values()), ensure_ascii=False))
            return self._get_merged_subscriptions_in_conn(conn)

    def delete_custom_subscription_dto(self, key_or_label: str, clear_accounts: bool = False) -> list[dict[str, str]]:
        clean = (key_or_label or "").strip()
        with self._write_tx() as conn:
            if not clean:
                return self._get_merged_subscriptions_in_conn(conn)
            if clear_accounts:
                now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
                conn.execute(
                    "UPDATE accounts SET subscription_plan = '', updated_at = ? WHERE subscription_plan = ? COLLATE NOCASE",
                    (now_str, clean),
                )
            filtered = [
                s
                for s in self._get_merged_subscriptions_in_conn(conn)
                if s["key"].lower() != clean.lower() and s["label"].lower() != clean.lower()
            ]
            self._set_meta(conn, "custom_subscriptions_json", json.dumps(filtered, ensure_ascii=False))
            return self._get_merged_subscriptions_in_conn(conn)

    def get_app_settings_dto(self) -> dict[str, Any]:
        with self._connect() as conn:
            oauth_secret = ""
            if self.crypto.is_unlocked:
                enc_sec = self._get_meta(conn, "oauth_client_secret_enc", "") or ""
                if enc_sec:
                    oauth_secret = self._decrypt_val(enc_sec)
            raw_lang = self._get_meta(conn, "default_browser_lang", "match_region") or "match_region"
            eff_lang = "match_region" if not raw_lang.strip() or raw_lang.strip().lower() == "default" else raw_lang.strip()
            custom_browser = self._get_meta(conn, "custom_browser_path", "") or ""
            camoufox_path = self._get_meta(conn, "camoufox_path", "") or ""
            detected_paths: dict[str, str] = {}
            detect_cb = getattr(self, "detect_browser_paths_cb", None)
            if callable(detect_cb):
                detected_paths = detect_cb(custom_browser, camoufox_path)
            data_dir = str(getattr(self, "data_dir", self.db_path.parent))
            qr_dir_cb = getattr(self, "get_qr_helper_dir_cb", None)
            qr_dir = qr_dir_cb() if callable(qr_dir_cb) else ""

            return {
                "authMode": self._get_meta(conn, "auth_mode", "dpapi") or "dpapi",
                "isUnlocked": self.crypto.is_unlocked,
                "totpOffsetSeconds": int(self._get_meta(conn, "totp_offset_seconds", "0") or 0),
                "defaultExportTemplate": self._get_meta(conn, "default_export_template", "{email}----{password}----{twoFaSecret}")
                or "{email}----{password}----{twoFaSecret}",
                "smartTotpCopy": str(self._get_meta(conn, "smart_totp_copy", "true")).lower() != "false",
                "maskSensitiveFields": str(self._get_meta(conn, "mask_sensitive_fields", "true")).lower() != "false",
                "maskEmailAccount": str(self._get_meta(conn, "mask_email_account", "false")).lower() == "true",
                "dataDirectory": data_dir,
                "dbFilePath": str(self.db_path),
                "preferredBrowser": self._get_meta(conn, "preferred_browser", "auto") or "auto",
                "customBrowserPath": custom_browser,
                "camoufoxPath": camoufox_path,
                "defaultStartUrl": self._get_meta(conn, "default_start_url", "https://myaccount.google.com/")
                or "https://myaccount.google.com/",
                "defaultBrowserLang": eff_lang,
                "detectedChromePath": detected_paths.get("chrome", ""),
                "detectedEdgePath": detected_paths.get("edge", ""),
                "detectedCamoufoxPath": detected_paths.get("camoufox", ""),
                "detectedFpChromiumPath": detected_paths.get("fp_chromium", ""),
                "kernelStatus": build_browser_kernel_status(
                    detected_paths, custom_browser, camoufox_path
                ),
                "autoCheckGcpOnWarmup": str(self._get_meta(conn, "auto_check_gcp_on_warmup", "false")).lower() == "true",
                "urlInterceptionEnabled": str(self._get_meta(conn, "url_interception_enabled", "true")).lower() != "false",
                "enableGoogleQrSmsHelper": str(self._get_meta(conn, "enable_google_qr_sms_helper", "false")).lower() == "true",
                "googleQrSmsHelperDir": qr_dir,
                "googleProxyEnabled": str(self._get_meta(conn, "google_proxy_enabled", "false")).lower() == "true",
                "autoProbeGeoOnLaunch": str(self._get_meta(conn, "auto_probe_geo_on_launch", "true")).lower() != "false",
                "oauthClientId": self._get_meta(conn, "oauth_client_id", "") or "",
                "oauthClientSecret": oauth_secret,
                "oauthScopes": self._get_meta(conn, "oauth_scopes", "openid email profile") or "openid email profile",
                "customGroups": self._get_merged_groups_in_conn(conn),
                "customSubscriptions": self._get_merged_subscriptions_in_conn(conn),
            }

    def save_preferences_dto(
        self,
        totp_offset_seconds: int,
        default_export_template: str,
        smart_totp_copy: bool,
        mask_sensitive_fields: bool,
        mask_email_account: bool = False,
    ) -> dict[str, Any]:
        with self._write_tx() as conn:
            self._set_meta(conn, "totp_offset_seconds", str(int(totp_offset_seconds or 0)))
            self._set_meta(
                conn,
                "default_export_template",
                (default_export_template or "").strip() or "{email}----{password}----{twoFaSecret}",
            )
            self._set_meta(conn, "smart_totp_copy", "true" if smart_totp_copy else "false")
            self._set_meta(conn, "mask_sensitive_fields", "true" if mask_sensitive_fields else "false")
            self._set_meta(conn, "mask_email_account", "true" if mask_email_account else "false")
        self.totp_offset_seconds = int(totp_offset_seconds or 0)
        return self.get_app_settings_dto()

    def save_browser_and_oauth_settings_dto(
        self,
        preferred_browser: str,
        custom_browser_path: str,
        default_start_url: str,
        default_browser_lang: str,
        oauth_client_id: str,
        oauth_client_secret: str,
        oauth_scopes: str,
        auto_check_gcp_on_warmup: bool = False,
        camoufox_path: str | None = None,
        enable_google_qr_sms_helper: bool | None = None,
        google_proxy_enabled: bool | None = None,
        auto_probe_geo_on_launch: bool | None = None,
    ) -> dict[str, Any]:
        with self._write_tx() as conn:
            self._set_meta(conn, "preferred_browser", (preferred_browser or "").strip() or "auto")
            self._set_meta(conn, "custom_browser_path", (custom_browser_path or "").strip())
            if camoufox_path is not None:
                self._set_meta(conn, "camoufox_path", camoufox_path.strip())
            self._set_meta(
                conn,
                "default_start_url",
                (default_start_url or "").strip() or "https://myaccount.google.com/",
            )
            lang = (default_browser_lang or "").strip()
            self._set_meta(
                conn,
                "default_browser_lang",
                "match_region" if not lang or lang.lower() == "default" else lang,
            )
            self._set_meta(conn, "auto_check_gcp_on_warmup", "true" if auto_check_gcp_on_warmup else "false")
            if enable_google_qr_sms_helper is not None:
                self._set_meta(
                    conn,
                    "enable_google_qr_sms_helper",
                    "true" if enable_google_qr_sms_helper else "false",
                )
            if google_proxy_enabled is not None:
                self._set_meta(
                    conn,
                    "google_proxy_enabled",
                    "true" if google_proxy_enabled else "false",
                )
            if auto_probe_geo_on_launch is not None:
                self._set_meta(
                    conn,
                    "auto_probe_geo_on_launch",
                    "true" if auto_probe_geo_on_launch else "false",
                )
            self._set_meta(conn, "oauth_client_id", (oauth_client_id or "").strip())
            if self.crypto.is_unlocked:
                self._set_meta(conn, "oauth_client_secret_enc", self.crypto.encrypt((oauth_client_secret or "").strip()))
            self._set_meta(conn, "oauth_scopes", (oauth_scopes or "").strip() or "openid email profile")
        return self.get_app_settings_dto()

    def set_google_qr_sms_helper_enabled(self, enabled: bool) -> bool:
        with self._write_tx() as conn:
            self._set_meta(conn, "enable_google_qr_sms_helper", "true" if enabled else "false")
        return bool(enabled)

    def get_url_interception_user_preference(self) -> bool:
        try:
            with self._connect() as conn:
                val = self._get_meta(conn, "url_interception_enabled", "true") or "true"
            return val.strip().lower() != "false"
        except Exception:
            return True

    def set_url_interception_user_preference(self, enabled: bool) -> bool:
        with self._write_tx() as conn:
            self._set_meta(conn, "url_interception_enabled", "true" if enabled else "false")
        return bool(enabled)

    def _rewrite_sensitive_columns_protection(self, conn, protect: bool) -> None:
        rows = conn.execute(
            f"SELECT id, {', '.join(SENSITIVE_ACCOUNT_TEXT_COLUMNS)} FROM accounts"
        ).fetchall()
        for r in rows:
            updates: list[str] = []
            vals: list[Any] = []
            for col in SENSITIVE_ACCOUNT_TEXT_COLUMNS:
                raw = str(r[col] or "")
                plain = self._decrypt_val(raw)
                new_val = self.crypto.encrypt(plain) if (protect and plain) else plain
                if new_val != raw:
                    updates.append(f"{col} = ?")
                    vals.append(new_val)
            if updates:
                vals.append(int(r["id"]))
                conn.execute(f"UPDATE accounts SET {', '.join(updates)} WHERE id = ?", vals)

    def unlock_master_password_dto(self, password: str) -> bool:
        with self._connect() as conn:
            auth_mode = self._get_meta(conn, "auth_mode", "dpapi")
            wrapped_dek = self._get_meta(conn, "wrapped_dek", "") or ""
            salt = self._get_meta(conn, "kdf_salt", "") or ""
        if auth_mode == "dpapi" and wrapped_dek:
            return self.crypto.unlock_with_dpapi(wrapped_dek)
        if not wrapped_dek or not salt:
            return False
        ok = self.crypto.unlock_with_password(password, wrapped_dek, salt)
        if ok:
            try:
                self.create_rolling_backup(reason="startup", max_keep=15, min_interval_minutes=30)
            except Exception:
                pass
        return ok

    def set_master_password_dto(self, new_password: str, current_password: str | None = None) -> None:
        with self._write_tx() as conn:
            auth_mode = self._get_meta(conn, "auth_mode", "dpapi")
            if auth_mode == "password":
                if not current_password:
                    raise ValueError("修改主密码需要验证当前主密码。")
                wrapped = self._get_meta(conn, "wrapped_dek", "") or ""
                salt = self._get_meta(conn, "kdf_salt", "") or ""
                if not self.crypto.unlock_with_password(current_password, wrapped, salt):
                    raise ValueError("当前主密码不正确。")
            new_wrapped, new_salt = self.crypto.wrap_current_dek_with_password(new_password)
            self._set_meta(conn, "auth_mode", "password")
            self._set_meta(conn, "wrapped_dek", new_wrapped)
            self._set_meta(conn, "kdf_salt", new_salt)
            self._rewrite_sensitive_columns_protection(conn, protect=True)

    def disable_master_password_dto(self, current_password: str) -> None:
        with self._write_tx() as conn:
            if self._get_meta(conn, "auth_mode", "dpapi") != "password":
                return
            wrapped = self._get_meta(conn, "wrapped_dek", "") or ""
            salt = self._get_meta(conn, "kdf_salt", "") or ""
            if not self.crypto.unlock_with_password(current_password, wrapped, salt):
                raise ValueError("当前主密码验证失败，无法关闭主密码保护。")
            self._rewrite_sensitive_columns_protection(conn, protect=False)
            dpapi_wrapped = self.crypto.wrap_current_dek_with_dpapi()
            self._set_meta(conn, "auth_mode", "dpapi")
            self._set_meta(conn, "wrapped_dek", dpapi_wrapped)
            self._set_meta(conn, "kdf_salt", "")

    def list_backups_dto(self) -> list[dict[str, Any]]:
        bdir = self.backups_dir
        if not bdir.exists():
            return []
        files = sorted(bdir.glob("*.db"), key=lambda p: p.stat().st_mtime, reverse=True)
        return [
            {
                "fileName": f.name,
                "fullPath": str(f),
                "sizeBytes": f.stat().st_size,
                "createdAt": datetime.fromtimestamp(f.stat().st_mtime).strftime("%Y-%m-%d %H:%M:%S"),
            }
            for f in files
        ]

    def export_portable_backup_dto(self, backup_password: str) -> str:
        with self._connect() as conn:
            subs = self._get_merged_subscriptions_in_conn(conn)
            groups = self._get_merged_groups_in_conn(conn)
        accounts = self.get_all_account_dtos()
        model = {
            "ExportedAt": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            "Accounts": accounts,
            "CustomSubscriptions": subs,
            "CustomGroups": groups,
        }
        return CryptoService.encrypt_portable_string(json.dumps(model, ensure_ascii=False), backup_password)

    def import_portable_backup_dto(
        self, encrypted_content: str, backup_password: str, duplicate_strategy: str = "skip"
    ) -> dict[str, Any]:
        plain_json = CryptoService.decrypt_portable_string(encrypted_content, backup_password)
        model = json.loads(plain_json)
        if not isinstance(model, dict):
            raise ValueError("备份包内容为空。")

        def _get_ci(d: dict, *names: str, default: Any = None) -> Any:
            low_map = {str(k).lower(): v for k, v in d.items()}
            for n in names:
                if n.lower() in low_map:
                    return low_map[n.lower()]
            return default

        raw_subs = _get_ci(model, "customSubscriptions", "CustomSubscriptions", default=[]) or []
        raw_groups = _get_ci(model, "customGroups", "CustomGroups", default=[]) or []
        raw_accs = _get_ci(model, "accounts", "Accounts", default=[]) or []

        try:
            self.create_rolling_backup(reason="before_agbak_import", max_keep=15, min_interval_minutes=0)
        except Exception:
            pass

        res = {"inserted": 0, "updated": 0, "skipped": 0, "failed": 0, "warnings": [], "rtAttachedAccountIds": []}
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

        if raw_subs:
            existing_subs = self.save_custom_subscriptions_dto(
                self._get_merged_subscriptions_in_conn_safe() + raw_subs
            )
            _ = existing_subs
        if raw_groups:
            existing_grps = self.save_custom_groups_dto(
                self._get_merged_groups_in_conn_safe() + raw_groups
            )
            _ = existing_grps

        with self._write_tx() as conn:
            for raw_acc in raw_accs:
                if not isinstance(raw_acc, dict):
                    continue
                email = str(_get_ci(raw_acc, "email", default="") or "").strip().lower()
                if not email:
                    continue
                # Normalize PascalCase -> camelCase transparently
                acc = {
                    (k[0].lower() + k[1:] if k else k): v for k, v in raw_acc.items()
                }
                acc["platform"] = normalize_platform_dto(acc.get("platform"))
                acc["email"] = email
                existing = self._find_account_by_email_in_conn(conn, email, acc["platform"])
                if existing is None:
                    acc["id"] = 0
                    if not acc.get("createdAt"):
                        acc["createdAt"] = now_str
                    acc["updatedAt"] = now_str
                    self._write_dto_in_conn(conn, acc, None)
                    res["inserted"] += 1
                elif (duplicate_strategy or "skip").lower() == "overwrite":
                    existing_row = dict(conn.execute("SELECT * FROM accounts WHERE id = ?", (existing["id"],)).fetchone())
                    acc["id"] = existing["id"]
                    acc["updatedAt"] = now_str
                    self._write_dto_in_conn(conn, acc, existing_row)
                    res["updated"] += 1
                else:
                    res["skipped"] += 1
        return res

    def _get_merged_subscriptions_in_conn_safe(self) -> list[dict[str, str]]:
        with self._connect() as conn:
            return self._get_merged_subscriptions_in_conn(conn)

    def _get_merged_groups_in_conn_safe(self) -> list[dict[str, str]]:
        with self._connect() as conn:
            return self._get_merged_groups_in_conn(conn)
