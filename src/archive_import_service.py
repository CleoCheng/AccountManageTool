"""Smart batch text, JSON, ZIP/README archive, RT token, and OpenAI/Claude credential importer & exporter.

Ports AccountManager.Services.SmartImportParser and ArchiveImportService with full DTO parity
while staying cleanly decoupled so KeyVault's Domain Email / WorkBuddy workflows remain unaffected.
"""

from __future__ import annotations

import base64
from dataclasses import asdict, dataclass, field
from datetime import datetime
import io
import json
from pathlib import Path
import re
from typing import Any, Iterable
import zipfile

from src.totp_service import (
    extract_secret_from_uri,
    get_current_and_next_code,
    is_valid_base32,
    normalize_secret,
)

MAX_ENTRY_BYTES = 10 * 1024 * 1024
MAX_TOTAL_ARCHIVE_BYTES = 100 * 1024 * 1024

_EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$")
_EMAIL_SEARCH_RE = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
_YEAR_RE = re.compile(r"^(199\d|20[0-3]\d)$")
_DATE_YEAR_RE = re.compile(
    r"^(199\d|20[0-3]\d)[-/\.](0?[1-9]|1[0-2])([-/\.](0?[1-9]|[12]\d|3[01]))?$"
)
_OPENAI_API_KEY_RE = re.compile(r"^sk-[A-Za-z0-9_\-]{18,}$")
_JWT_TOKEN_RE = re.compile(r"^eyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{5,}$")
_EXTRACT_TIME_RE = re.compile(r"提取时间\s*[:：]\s*([^\r\n]+)", re.IGNORECASE)
_SUCCESS_COUNT_RE = re.compile(r"成功\s*[:：]\s*(\d+)")
_FAILED_COUNT_RE = re.compile(r"失败\s*[:：]\s*(\d+)")

_UNSUPPORTED_LOCATION_SIGNALS = (
    "unsupported location",
    "region not supported",
    "location is not supported",
    "not available in your country",
    "not available in your region",
    "country not supported",
    "region_unsupported",
    "unsupported_region",
    "地区不支持",
    "不支持该地区",
    "所在国家或地区不可用",
)

KNOWN_REGIONS = {
    s.lower()
    for s in (
        "US", "USA", "United States", "America", "美国",
        "UK", "United Kingdom", "Britain", "England", "英国",
        "DE", "Germany", "Deutschland", "德国",
        "FR", "France", "法国",
        "JP", "Japan", "日本",
        "KR", "Korea", "South Korea", "韩国",
        "SG", "Singapore", "新加坡",
        "HK", "Hong Kong", "HongKong", "香港",
        "TW", "Taiwan", "台湾",
        "CA", "Canada", "加拿大",
        "AU", "Australia", "澳大利亚", "澳洲",
        "NL", "Netherlands", "Holland", "荷兰",
        "RU", "Russia", "俄罗斯",
        "TR", "Turkey", "Türkiye", "土耳其",
        "BR", "Brazil", "巴西",
        "IN", "India", "印度",
        "VN", "Vietnam", "越南",
        "TH", "Thailand", "泰国",
        "MY", "Malaysia", "马来西亚",
        "ID", "Indonesia", "印尼", "印度尼西亚",
        "PH", "Philippines", "菲律宾",
        "IT", "Italy", "意大利",
        "ES", "Spain", "西班牙",
        "CH", "Switzerland", "瑞士",
        "SE", "Sweden", "瑞典",
        "PL", "Poland", "波兰",
        "UA", "Ukraine", "乌克兰",
        "MX", "Mexico", "墨西哥",
        "AR", "Argentina", "阿根廷",
        "NG", "Nigeria", "尼日利亚",
        "EG", "Egypt", "埃及",
        "ZA", "South Africa", "南非",
        "AE", "UAE", "阿联酋",
        "IE", "Ireland", "爱尔兰",
        "FI", "Finland", "芬兰",
        "NO", "Norway", "挪威",
        "AT", "Austria", "奥地利",
        "BE", "Belgium", "比利时",
        "CZ", "Czech", "Czechia", "捷克",
        "RO", "Romania", "罗马尼亚",
        "PT", "Portugal", "葡萄牙",
    )
}


def is_unsupported_location_text(text: str | None) -> bool:
    if not text:
        return False
    low = str(text).lower()
    return any(sig in low for sig in _UNSUPPORTED_LOCATION_SIGNALS)


def is_valid_email(text: str | None) -> bool:
    return bool(text and _EMAIL_RE.match(str(text).strip()))


def _strip_jsonc(raw: str) -> str:
    """Strip /* ... */, // ... comments (outside strings) and trailing commas for lenient JSON parsing."""
    out: list[str] = []
    i = 0
    n = len(raw)
    in_str = False
    escape = False
    while i < n:
        ch = raw[i]
        if in_str:
            out.append(ch)
            if escape:
                escape = False
            elif ch == "\\":
                escape = True
            elif ch == '"':
                in_str = False
            i += 1
            continue
        if ch == '"':
            in_str = True
            out.append(ch)
            i += 1
        elif ch == "/" and i + 1 < n and raw[i + 1] == "/":
            i += 2
            while i < n and raw[i] not in ("\r", "\n"):
                i += 1
        elif ch == "/" and i + 1 < n and raw[i + 1] == "*":
            i += 2
            while i + 1 < n and not (raw[i] == "*" and raw[i + 1] == "/"):
                i += 1
            i += 2
        else:
            out.append(ch)
            i += 1
    no_comments = "".join(out)
    # Remove trailing commas outside strings before } or ]
    result: list[str] = []
    in_str = False
    escape = False
    m = len(no_comments)
    for idx, ch in enumerate(no_comments):
        if in_str:
            result.append(ch)
            if escape:
                escape = False
            elif ch == "\\":
                escape = True
            elif ch == '"':
                in_str = False
            continue
        if ch == '"':
            in_str = True
            result.append(ch)
            continue
        if ch == ",":
            j = idx + 1
            while j < m and no_comments[j] in (" ", "\t", "\r", "\n"):
                j += 1
            if j < m and no_comments[j] in ("}", "]"):
                continue
        result.append(ch)
    return "".join(result)


def _loads_lenient_json(raw: str) -> Any:
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return json.loads(_strip_jsonc(raw))


@dataclass
class RtJsonInspectResult:
    is_valid_json: bool = False
    error_message: str = ""
    formatted_json: str = ""
    extracted_token: str = ""
    extracted_email: str = ""
    extracted_tier: str = ""
    extracted_project_id: str = ""
    is_expired: bool = False
    is_banned_or_forbidden: bool = False
    is_region_unsupported: bool = False
    ban_reason: str = ""

    def to_dto(self) -> dict[str, Any]:
        return {
            "isValidJson": self.is_valid_json,
            "errorMessage": self.error_message,
            "formattedJson": self.formatted_json,
            "extractedToken": self.extracted_token,
            "extractedEmail": self.extracted_email,
            "extractedTier": self.extracted_tier,
            "extractedProjectId": self.extracted_project_id,
            "isBannedOrForbidden": self.is_banned_or_forbidden,
            "isRegionUnsupported": self.is_region_unsupported,
            "banReason": self.ban_reason,
        }


@dataclass
class OpenAiInspectResult:
    is_valid: bool = False
    error_message: str = ""
    extracted_email: str = ""
    detected_plan: str = ""
    expire_at: str = ""
    has_access_token: bool = False
    has_api_key: bool = False
    api_key_valid: bool = False
    api_status_note: str = ""
    summary_note: str = ""

    def to_dto(self) -> dict[str, Any]:
        return {
            "isValid": self.is_valid,
            "errorMessage": self.error_message,
            "extractedEmail": self.extracted_email,
            "detectedPlan": self.detected_plan,
            "expireAt": self.expire_at,
            "hasAccessToken": self.has_access_token,
            "hasApiKey": self.has_api_key,
            "apiKeyValid": self.api_key_valid,
            "apiStatusNote": self.api_status_note or self.summary_note,
        }


@dataclass
class ParsedImportItem:
    line_number: int = 0
    raw_line: str = ""
    detected_delimiter: str = ""
    platform: str = "google"
    account_title: str = ""
    email: str = ""
    password: str = ""
    recovery_email: str = ""
    recovery_password: str = ""
    two_fa_secret: str = ""
    preview_totp: str = ""
    two_fa_valid: bool = False
    reg_year: str = ""
    region: str = ""
    openai_plan: str = ""
    openai_access_token: str = ""
    openai_api_key: str = ""
    rt_json: str = ""
    rt_token: str = ""
    rt_status: str = ""
    rt_tier: str = ""
    rt_email_match: str = ""
    gcp_project_id: str = ""
    extract_code: str = ""
    source_file_name: str = ""
    notes: str = ""
    is_valid: bool = False
    error_reason: str = ""
    exists_in_db: bool = False

    def to_dto(self) -> dict[str, Any]:
        return {
            "lineNumber": self.line_number,
            "rawLine": self.raw_line,
            "detectedDelimiter": self.detected_delimiter,
            "platform": self.platform,
            "accountTitle": self.account_title,
            "email": self.email,
            "password": self.password,
            "recoveryEmail": self.recovery_email,
            "recoveryPassword": self.recovery_password,
            "twoFaSecret": self.two_fa_secret,
            "previewTotp": self.preview_totp,
            "twoFaValid": self.two_fa_valid,
            "regYear": self.reg_year,
            "region": self.region,
            "openaiPlan": self.openai_plan,
            "openaiAccessToken": self.openai_access_token,
            "openaiApiKey": self.openai_api_key,
            "rtJson": self.rt_json,
            "rtToken": self.rt_token,
            "rtStatus": self.rt_status,
            "rtTier": self.rt_tier,
            "rtEmailMatch": self.rt_email_match,
            "gcpProjectId": self.gcp_project_id,
            "extractCode": self.extract_code,
            "sourceFileName": self.source_file_name,
            "notes": self.notes,
            "isValid": self.is_valid,
            "errorReason": self.error_reason,
            "existsInDb": self.exists_in_db,
        }


@dataclass
class ArchiveImportPreviewResult:
    items: list[ParsedImportItem] = field(default_factory=list)
    archive_names: list[str] = field(default_factory=list)
    extracted_at_raw: str = ""
    extracted_at_local: str = ""
    extracted_at_input: str = ""
    readme_success_count: int | None = None
    readme_failed_count: int | None = None
    json_file_count: int = 0
    rt_count: int = 0
    extract_code_count: int = 0
    warnings: list[str] = field(default_factory=list)

    def to_dto(self) -> dict[str, Any]:
        return {
            "items": [it.to_dto() for it in self.items],
            "archiveNames": self.archive_names,
            "extractedAtRaw": self.extracted_at_raw,
            "extractedAtLocal": self.extracted_at_local,
            "extractedAtInput": self.extracted_at_input,
            "readmeSuccessCount": self.readme_success_count,
            "readmeFailedCount": self.readme_failed_count,
            "jsonFileCount": self.json_file_count,
            "rtCount": self.rt_count,
            "extractCodeCount": self.extract_code_count,
            "warnings": self.warnings,
        }


def _split_smart(line: str) -> tuple[list[str], str]:
    """Split a line on smart delimiters while keeping otpauth:// and http(s):// URIs intact."""
    protected_uris: list[str] = []
    working_parts: list[str] = []
    pos = 0
    n = len(line)
    low = line.lower()

    while pos < n:
        next_start = -1
        for scheme in ("otpauth://", "https://", "http://"):
            idx = low.find(scheme, pos)
            if idx >= 0 and (next_start < 0 or idx < next_start):
                next_start = idx
        if next_start < 0:
            working_parts.append(line[pos:])
            break
        if next_start > pos:
            working_parts.append(line[pos:next_start])

        is_otp = low.startswith("otpauth://", next_start)
        contains_embedded_otp = is_otp
        scheme_sep = line.find("://", next_start)
        authority_start = (scheme_sep + 3) if scheme_sep >= 0 else next_start
        past_authority = False
        end_idx = n

        for i in range(next_start, n):
            ch = line[i]
            if not contains_embedded_otp and low.startswith("otpauth://", i):
                contains_embedded_otp = True
            if not past_authority and i >= authority_start and ch in ("/", "?", "#"):
                past_authority = True
            if ch in ("|", "\t", ";", ",") or ch.isspace():
                end_idx = i
                break
            if i + 2 < n and ch == "-" and line[i + 1] == "-" and line[i + 2] == "-":
                end_idx = i
                break
            if not is_otp and not contains_embedded_otp and past_authority and ch == ":":
                end_idx = i
                break

        uri_text = line[next_start:end_idx]
        placeholder = f"__URI_PLACEHOLDER_{len(protected_uris)}__"
        protected_uris.append(uri_text)
        working_parts.append(placeholder)
        pos = end_idx

    working = "".join(working_parts)

    if "----" in working:
        raw_tokens = re.split(r"-{4,}", working)
        delim = "----"
    elif "|" in working:
        raw_tokens = working.split("|")
        delim = "|"
    elif "\t" in working:
        raw_tokens = working.split("\t")
        delim = "Tab"
    elif "---" in working:
        raw_tokens = working.split("---")
        delim = "---"
    elif ";" in working:
        raw_tokens = working.split(";")
        delim = ";"
    elif "," in working:
        raw_tokens = working.split(",")
        delim = ","
    elif ":" in working:
        raw_tokens = working.split(":")
        delim = ":"
    else:
        raw_tokens = re.split(r"\s{2,}|\s+", working)
        delim = "空格"

    if protected_uris:
        for i in range(len(raw_tokens)):
            for u_idx, uri_val in enumerate(protected_uris):
                ph = f"__URI_PLACEHOLDER_{u_idx}__"
                if ph in raw_tokens[i]:
                    raw_tokens[i] = raw_tokens[i].replace(ph, uri_val)

    return raw_tokens, delim


def _score_two_fa_candidate(raw_token: str) -> int:
    t = raw_token.strip()
    if not t:
        return 0
    if extract_secret_from_uri(t):
        return 100
    if t.lower().startswith("otpauth://"):
        return 0
    if _EMAIL_RE.match(t) or _YEAR_RE.match(t) or t.lower() in KNOWN_REGIONS:
        return 0
    had_spaces = " " in t
    norm = normalize_secret(t)
    if not is_valid_base32(norm):
        return 0
    length = len(norm)
    if length == 32:
        return 98
    if length == 16:
        return 95 if had_spaces else 88
    if 16 < length <= 64:
        return 80
    if 12 <= length < 16:
        return 65
    return 0


def _is_pure_region_like_word(text: str) -> bool:
    return all(ch.isalpha() or ch == " " for ch in text)


def _match_standalone_openai_plan(token: str) -> str:
    low = token.strip().lower()
    if low in ("plus", "chatgpt plus", "gpt-plus"):
        return "plus"
    if low in ("chatgpt pro", "gpt-pro", "claude pro", "claude-pro", "pro200"):
        return "pro"
    if low in ("max", "claude max", "claude-max", "max5x", "max20x"):
        return "max"
    if low in ("team", "chatgpt team", "claude team"):
        return "team"
    return ""


def normalize_openai_plan(raw: str | None) -> str:
    if not raw or not str(raw).strip():
        return "none"
    v = str(raw).strip().lower()
    if "pro" in v:
        return "pro"
    if "plus" in v:
        return "plus"
    if "team" in v or "enterprise" in v or "edu" in v:
        return "team"
    if "free" in v:
        return "free"
    if "api" in v:
        return "api"
    if "ban" in v or "suspend" in v or "deactivat" in v:
        return "suspended"
    return "none" if v == "none" else "free"


def _normalize_imported_tier(raw: str) -> str:
    t = (raw or "").strip()
    if not t or t.upper() in ("UNKNOWN", "NONE", "NULL"):
        return ""
    low = t.lower()
    if "ultra" in low:
        return "Ultra"
    if "pro" in low or "standard" in low:
        return "Pro"
    if "free" in low or "legacy" in low:
        return "Free"
    return t


def _parse_datetime_to_local_date(val: str) -> str:
    raw = val.strip()
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(raw)
        if dt.tzinfo is not None:
            dt = dt.astimezone()
        return dt.strftime("%Y-%m-%d")
    except Exception:
        return ""


def _scan_openai_json(obj: Any, res: OpenAiInspectResult, jwt_box: list[str]) -> None:
    if not isinstance(obj, dict):
        return
    for name, val in obj.items():
        if isinstance(val, str):
            s = val.strip()
            if not s:
                continue
            low_name = name.lower()
            if (
                not jwt_box[0]
                and low_name in ("accesstoken", "access_token", "id_token")
                and _JWT_TOKEN_RE.match(s)
            ):
                jwt_box[0] = s
            elif not res.extracted_email and low_name == "email" and _EMAIL_RE.match(s):
                res.extracted_email = s.lower()
            elif not res.detected_plan and low_name in ("plan_type", "chatgpt_plan_type", "plan"):
                res.detected_plan = normalize_openai_plan(s)
            elif not res.expire_at and low_name in (
                "expires",
                "chatgpt_subscription_active_until",
            ):
                parsed_date = _parse_datetime_to_local_date(s)
                if parsed_date:
                    res.expire_at = parsed_date
        elif isinstance(val, dict):
            _scan_openai_json(val, res, jwt_box)


def _parse_openai_jwt_claims(jwt: str, res: OpenAiInspectResult) -> None:
    try:
        parts = jwt.split(".")
        if len(parts) < 2:
            return
        b64 = parts[1].replace("-", "+").replace("_", "/")
        b64 += "=" * ((4 - len(b64) % 4) % 4)
        payload = json.loads(base64.b64decode(b64).decode("utf-8"))
        if isinstance(payload, dict):
            _scan_openai_json(payload, res, [""])
            if not res.expire_at and isinstance(payload.get("exp"), (int, float)):
                exp_unix = int(payload["exp"])
                if exp_unix > 1_000_000_000:
                    res.expire_at = datetime.fromtimestamp(exp_unix).strftime("%Y-%m-%d")
    except Exception:
        pass


def inspect_openai_credential(
    raw_token_or_json: str | None, raw_api_key: str | None = None
) -> OpenAiInspectResult:
    """Validate and decode ChatGPT/Claude session JSON, JWT, SessionKey, or sk- API Key."""
    res = OpenAiInspectResult(is_valid=True)
    clean_raw = (raw_token_or_json or "").strip()
    clean_key = (raw_api_key or "").strip()

    res.has_access_token = bool(clean_raw)
    res.has_api_key = bool(clean_key)

    if clean_key:
        if not clean_key.lower().startswith("sk-"):
            res.is_valid = False
            res.error_message = "API Key 通常以 sk- 或 sk-ant- 开头，请检查格式。"
            return res
        res.api_key_valid = True

    if clean_raw:
        if clean_raw.lower().startswith("sk-ant-sid"):
            summary_parts = ["Claude SessionKey 格式有效"]
            if clean_key:
                summary_parts.append("含 API Key")
            res.summary_note = " · ".join(summary_parts)
            return res

        jwt_box = [""]
        if clean_raw.startswith("{"):
            try:
                parsed = _loads_lenient_json(clean_raw)
                _scan_openai_json(parsed, res, jwt_box)
            except Exception as exc:
                res.is_valid = False
                res.error_message = f"ChatGPT 凭证 JSON 格式有误：{exc}"
                return res
        elif _JWT_TOKEN_RE.match(clean_raw):
            jwt_box[0] = clean_raw

        if jwt_box[0]:
            _parse_openai_jwt_claims(jwt_box[0], res)

    if not res.detected_plan and clean_key:
        res.detected_plan = "api"

    parts: list[str] = []
    if res.detected_plan:
        parts.append(f"套餐: {res.detected_plan.upper()}")
    if res.extracted_email:
        parts.append(f"邮箱: {res.extracted_email}")
    if res.expire_at:
        parts.append(f"到期: {res.expire_at}")
    res.summary_note = " · ".join(parts) if parts else "凭证格式有效"
    return res


def inspect_rt_json(raw_json: str | None) -> RtJsonInspectResult:
    """Inspect Antigravity / OAuth RT JSON or raw 1// refresh token string."""
    res = RtJsonInspectResult()
    if not raw_json or not str(raw_json).strip():
        res.is_valid_json = True
        return res

    trimmed = str(raw_json).strip()
    if not trimmed.startswith("{") and not trimmed.startswith("["):
        if trimmed.startswith("1//") and len(trimmed) >= 20 and not any(c.isspace() for c in trimmed):
            res.is_valid_json = True
            res.extracted_token = trimmed
            res.formatted_json = build_agy_token_json(trimmed, None, None, indented=True)
            return res

    try:
        parsed = _loads_lenient_json(trimmed)
        res.is_valid_json = True
        res.formatted_json = json.dumps(parsed, ensure_ascii=False, indent=2)
        state = {"tok_prio": 0, "email_prio": 0}
        _scan_rt_element(parsed, res, state)
        return res
    except Exception as exc:
        res.is_valid_json = False
        res.error_message = f"JSON 语法错误: {exc}"
        return res


def _scan_rt_element(el: Any, res: RtJsonInspectResult, state: dict[str, int]) -> None:
    if isinstance(el, dict):
        for name, val in el.items():
            low_name = str(name).lower()
            if isinstance(val, str):
                s = val.strip()
                if not s:
                    continue
                tok_prio = (
                    3
                    if low_name in ("refresh_token", "refreshtoken", "oauth_refresh_token")
                    else (2 if low_name in ("rt", "rt_token", "rttoken") else 0)
                )
                if tok_prio > state["tok_prio"]:
                    res.extracted_token = s
                    state["tok_prio"] = tok_prio
                    continue

                em_prio = (
                    3
                    if low_name
                    in (
                        "id_token_email",
                        "idtokenemail",
                        "email",
                        "google_email",
                        "googleemail",
                        "gmail",
                    )
                    else (
                        2
                        if low_name in ("user_email", "useremail")
                        else (1 if low_name in ("account", "username") else 0)
                    )
                )
                if em_prio > state["email_prio"] and _EMAIL_RE.match(s):
                    res.extracted_email = s.lower()
                    state["email_prio"] = em_prio
                    continue

                if not res.extracted_project_id and low_name in (
                    "project_id",
                    "projectid",
                    "gcp_project_id",
                    "gcpprojectid",
                ):
                    res.extracted_project_id = s
                elif not res.extracted_tier and low_name in (
                    "tier",
                    "plan",
                    "subscription",
                    "subscription_tier",
                    "subscriptiontier",
                ):
                    norm_tier = _normalize_imported_tier(s)
                    if norm_tier:
                        res.extracted_tier = norm_tier
                elif low_name in (
                    "disabled_reason",
                    "disabledreason",
                    "forbidden_reason",
                    "last_error_message",
                    "lasterrormessage",
                ):
                    res.ban_reason = s
                    low_s = s.lower()
                    if (
                        "invalid_grant" in low_s
                        or "token has been expired or revoked" in low_s
                        or "expired" in low_s
                        or "revoked" in low_s
                        or "已失效" in s
                        or "失效" in s
                    ):
                        res.is_expired = True
                    elif is_unsupported_location_text(s):
                        res.is_region_unsupported = True
                    elif any(
                        kw in low_s
                        for kw in ("403", "forbidden", "permission", "suspended", "disabled")
                    ) or "无权限" in s:
                        res.is_banned_or_forbidden = True
                elif low_name == "status":
                    low_s = s.lower()
                    if low_s in ("expired", "revoked", "invalid"):
                        res.is_expired = True
                        if not res.ban_reason:
                            res.ban_reason = f"账号状态标记为 {s}"
                    elif low_s in ("banned", "403", "forbidden", "disabled", "suspended", "blocked"):
                        res.is_banned_or_forbidden = True
                        if not res.ban_reason:
                            res.ban_reason = f"账号状态标记为 {s}"
                elif low_name in ("gemini_status", "claude_status") and s.lower() in (
                    "forbidden",
                    "banned",
                    "403",
                    "disabled",
                ):
                    res.is_banned_or_forbidden = True
                    if not res.ban_reason:
                        res.ban_reason = f"{name} 标记为 {s}"
            elif isinstance(val, bool) and val:
                if low_name in ("is_forbidden", "isforbidden", "disabled"):
                    res.is_banned_or_forbidden = True
            elif isinstance(val, (dict, list)):
                _scan_rt_element(val, res, state)
    elif isinstance(el, list):
        for item in el:
            _scan_rt_element(item, res, state)


def build_agy_token_json(
    rt_token: str | None,
    rt_json: str | None,
    email: str | None,
    indented: bool = True,
) -> str:
    """Build Antigravity standard `{token: {refresh_token}, id_token_email}` JSON string."""
    token = (rt_token or "").strip()
    resolved_email = (email or "").strip()

    if (not token or not resolved_email) and rt_json and str(rt_json).strip():
        inspected = inspect_rt_json(rt_json)
        if not token and inspected.extracted_token:
            token = inspected.extracted_token.strip()
        if not resolved_email and inspected.extracted_email:
            resolved_email = inspected.extracted_email.strip()

    if not token:
        return ""

    payload: dict[str, Any] = {"token": {"refresh_token": token}}
    if resolved_email:
        payload["id_token_email"] = resolved_email
    if indented:
        return json.dumps(payload, ensure_ascii=False, indent=2)
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":"))


def parse_single_line(
    line: str,
    line_number: int = 1,
    existing_emails: set[str] | None = None,
    totp_offset_seconds: int = 0,
    default_platform: str = "auto",
) -> ParsedImportItem:
    item = ParsedImportItem(line_number=line_number, raw_line=line)
    tokens, delimiter = _split_smart(line)
    item.detected_delimiter = delimiter

    if len(tokens) < 2:
        item.is_valid = False
        item.error_reason = "未识别出有效分隔符或字段不足（至少需要 邮箱 + 密码/Token）"
        return item

    used = [False] * len(tokens)

    # 0. Pre-scan OpenAI/Claude keys & JWT tokens
    for i, raw_tok in enumerate(tokens):
        t = raw_tok.strip()
        if not item.openai_access_token and t.lower().startswith("sk-ant-sid"):
            item.openai_access_token = t
            used[i] = True
        elif not item.openai_api_key and _OPENAI_API_KEY_RE.match(t):
            item.openai_api_key = t
            used[i] = True
        elif not item.openai_access_token and _JWT_TOKEN_RE.match(t):
            item.openai_access_token = t
            used[i] = True

    # 1. Primary email (prefer @gmail.com / @googlemail.com)
    primary_email_idx = -1
    for i, raw_tok in enumerate(tokens):
        t = raw_tok.strip()
        if _EMAIL_RE.match(t) and t.lower().endswith(("@gmail.com", "@googlemail.com")):
            primary_email_idx = i
            break
    if primary_email_idx < 0:
        for i, raw_tok in enumerate(tokens):
            if _EMAIL_RE.match(raw_tok.strip()):
                primary_email_idx = i
                break

    if primary_email_idx < 0:
        item.is_valid = False
        item.error_reason = "未找到有效的邮箱地址（可能是表头或说明文字）"
        return item

    item.email = tokens[primary_email_idx].strip().lower()
    used[primary_email_idx] = True

    # 2. Password right after email
    password_idx = -1
    if primary_email_idx + 1 < len(tokens) and not used[primary_email_idx + 1]:
        next_tok = tokens[primary_email_idx + 1].strip()
        if (
            not _EMAIL_RE.match(next_tok)
            and not next_tok.lower().startswith("otpauth://")
            and not extract_secret_from_uri(next_tok)
        ):
            password_idx = primary_email_idx + 1
            item.password = next_tok
            used[password_idx] = True

    # 3. Recovery email
    recovery_email_idx = -1
    for i, raw_tok in enumerate(tokens):
        if used[i]:
            continue
        t = raw_tok.strip()
        if _EMAIL_RE.match(t):
            recovery_email_idx = i
            item.recovery_email = t.lower()
            used[i] = True
            break

    # 4. Best 2FA Secret candidate
    best_2fa_idx = -1
    best_2fa_score = 0
    for i, raw_tok in enumerate(tokens):
        if used[i]:
            continue
        score = _score_two_fa_candidate(raw_tok)
        if score > best_2fa_score:
            best_2fa_score = score
            best_2fa_idx = i

    if best_2fa_idx >= 0 and best_2fa_score >= 60:
        used[best_2fa_idx] = True
        item.two_fa_secret = normalize_secret(tokens[best_2fa_idx])
        code, _, _, _ = get_current_and_next_code(item.two_fa_secret, totp_offset_seconds)
        item.preview_totp = code
        item.two_fa_valid = bool(code)

    # 5. Registration year / date
    for i, raw_tok in enumerate(tokens):
        if used[i]:
            continue
        t = raw_tok.strip()
        if _YEAR_RE.match(t):
            item.reg_year = t
            used[i] = True
            break
        m = _DATE_YEAR_RE.match(t)
        if m:
            item.reg_year = m.group(1)
            used[i] = True
            break

    # 6. Known country/region
    region_idx = -1
    for i, raw_tok in enumerate(tokens):
        if used[i]:
            continue
        t = raw_tok.strip()
        if t.lower() in KNOWN_REGIONS:
            region_idx = i
            item.region = t
            used[i] = True
            break

    # 7. Fallback password
    if password_idx < 0:
        for i, raw_tok in enumerate(tokens):
            if used[i]:
                continue
            t = raw_tok.strip()
            if t:
                password_idx = i
                item.password = t
                used[i] = True
                break

    # 8. Recovery password between recovery email and 2FA
    if (
        recovery_email_idx >= 0
        and recovery_email_idx + 1 < len(tokens)
        and not used[recovery_email_idx + 1]
    ):
        if best_2fa_idx < 0 or recovery_email_idx + 1 < best_2fa_idx:
            cand = tokens[recovery_email_idx + 1].strip()
            if cand and cand.lower() not in KNOWN_REGIONS and not _YEAR_RE.match(cand):
                item.recovery_password = cand
                used[recovery_email_idx + 1] = True

    # 9. Standalone OpenAI/Claude plan keywords before region word fallback
    for i, raw_tok in enumerate(tokens):
        if used[i]:
            continue
        t = raw_tok.strip()
        if t and not item.openai_plan:
            norm_plan = _match_standalone_openai_plan(t)
            if norm_plan:
                item.openai_plan = norm_plan
                used[i] = True

    # 10. Trailing alphabetic/CJK region fallback
    if region_idx < 0:
        for i in range(len(tokens) - 1, 1, -1):
            if used[i]:
                continue
            t = tokens[i].strip()
            if 2 <= len(t) <= 24 and _is_pure_region_like_word(t):
                item.region = t
                used[i] = True
                break

    # 11. Extras -> notes
    extras = [tokens[i].strip() for i in range(len(tokens)) if not used[i] and tokens[i].strip()]

    if item.openai_access_token:
        jwt_info = inspect_openai_credential(item.openai_access_token, item.openai_api_key)
        if not item.openai_plan and jwt_info.detected_plan:
            item.openai_plan = jwt_info.detected_plan

    norm_def_plat = (default_platform or "auto").strip().lower()
    if norm_def_plat in ("google", "chatgpt", "claude", "other"):
        item.platform = norm_def_plat
    else:
        low_line = line.lower()
        has_claude = (
            item.openai_api_key.lower().startswith("sk-ant-")
            or item.openai_access_token.lower().startswith("sk-ant-")
            or "claude" in low_line
            or "anthropic" in low_line
            or item.openai_plan == "max"
        )
        has_openai = not has_claude and (
            bool(item.openai_api_key)
            or bool(item.openai_access_token)
            or "chatgpt" in low_line
            or "openai" in low_line
            or item.openai_plan in ("plus", "team")
        )
        item.platform = "claude" if has_claude else ("chatgpt" if has_openai else "google")

    if extras:
        item.notes = " | ".join(extras)

    if existing_emails and (
        f"{item.platform}:{item.email}" in existing_emails or item.email in existing_emails
    ):
        item.exists_in_db = True

    has_tok_fallback = item.platform in ("chatgpt", "claude") and bool(
        item.openai_api_key or item.openai_access_token
    )
    if not item.password.strip() and not has_tok_fallback:
        item.is_valid = False
        item.error_reason = "密码字段为空"
        return item

    item.is_valid = True
    return item


def _try_get_json_str(obj: dict[str, Any], prop_name: str) -> str | None:
    low_target = prop_name.lower()
    for k, v in obj.items():
        if str(k).lower() == low_target and isinstance(v, str):
            return v
    return None


def _first_valid_email(*candidates: str | None) -> str | None:
    for c in candidates:
        if c and is_valid_email(c):
            return c.strip().lower()
    return None


def _looks_like_delimited_line(text: str) -> bool:
    return (
        "----" in text
        or "|" in text
        or "\t" in text
        or "---" in text
        or ";" in text
        or "," in text
        or (":" in text and "@" in text)
    )


def _normalize_target_platform(default_platform: str | None, fallback: str) -> str:
    p = (default_platform or "").strip().lower()
    return p if p in ("google", "chatgpt", "claude", "other") else fallback


def _parse_json_object_to_item(
    obj: dict[str, Any],
    raw_json: str,
    file_name_hint: str,
    card_code: str | None,
    line_number: int,
    existing_emails: set[str] | None,
    totp_offset_seconds: int,
    default_platform: str,
) -> ParsedImportItem:
    norm_def = (default_platform or "auto").strip().lower()
    forced_plat = norm_def if norm_def in ("google", "chatgpt", "claude", "other") else ""

    account_line = _try_get_json_str(obj, "account")
    if account_line and account_line.strip() and _looks_like_delimited_line(account_line):
        item = parse_single_line(
            account_line,
            line_number=line_number,
            existing_emails=existing_emails,
            totp_offset_seconds=totp_offset_seconds,
            default_platform=default_platform or "auto",
        )
        item.raw_line = raw_json
    else:
        item = ParsedImportItem(
            line_number=line_number,
            raw_line=raw_json,
            platform=forced_plat or "google",
        )
        if account_line and is_valid_email(account_line):
            item.email = account_line.strip().lower()

    explicit_email = _first_valid_email(
        _try_get_json_str(obj, "email"),
        _try_get_json_str(obj, "google_email"),
        _try_get_json_str(obj, "googleEmail"),
        _try_get_json_str(obj, "user_email"),
        _try_get_json_str(obj, "userEmail"),
        _try_get_json_str(obj, "gmail"),
    )
    if not item.email and explicit_email:
        item.email = explicit_email
    if not item.email and file_name_hint:
        m = _EMAIL_SEARCH_RE.search(file_name_hint)
        if m:
            item.email = m.group(0).lower()

    if not item.password:
        explicit_pwd = (
            _try_get_json_str(obj, "password")
            or _try_get_json_str(obj, "pwd")
            or _try_get_json_str(obj, "pass")
        )
        if explicit_pwd and explicit_pwd.strip():
            item.password = explicit_pwd.strip()

    if not item.recovery_email:
        explicit_rec = _first_valid_email(
            _try_get_json_str(obj, "recovery_email"),
            _try_get_json_str(obj, "recoveryEmail"),
            _try_get_json_str(obj, "backup_email"),
            _try_get_json_str(obj, "backupEmail"),
        )
        if explicit_rec:
            item.recovery_email = explicit_rec

    if not item.recovery_password:
        rec_pwd = _try_get_json_str(obj, "recovery_password") or _try_get_json_str(
            obj, "recoveryPassword"
        )
        if rec_pwd and rec_pwd.strip():
            item.recovery_password = rec_pwd.strip()

    if not item.two_fa_secret:
        raw_2fa = (
            _try_get_json_str(obj, "two_fa_secret")
            or _try_get_json_str(obj, "twoFaSecret")
            or _try_get_json_str(obj, "two_fa")
            or _try_get_json_str(obj, "twoFa")
            or _try_get_json_str(obj, "2fa")
            or _try_get_json_str(obj, "totp_secret")
            or _try_get_json_str(obj, "totpSecret")
        )
        if raw_2fa and raw_2fa.strip():
            norm_2fa = normalize_secret(raw_2fa)
            code, _, _, _ = get_current_and_next_code(norm_2fa, totp_offset_seconds)
            if code:
                item.two_fa_secret = norm_2fa
                item.preview_totp = code
                item.two_fa_valid = True

    if not item.reg_year:
        yr = _try_get_json_str(obj, "reg_year") or _try_get_json_str(obj, "regYear")
        if yr and yr.strip():
            item.reg_year = yr.strip()

    if not item.region:
        reg = _try_get_json_str(obj, "region") or _try_get_json_str(obj, "country")
        if reg and reg.strip():
            item.region = reg.strip()

    rt_inspect = inspect_rt_json(raw_json)
    has_google_oauth_shape = bool(
        rt_inspect.extracted_token
        or _try_get_json_str(obj, "client_id")
        or _try_get_json_str(obj, "project_id")
        or any(str(k).lower() == "enable_credit" for k in obj)
    )
    if has_google_oauth_shape:
        item.rt_json = (
            rt_inspect.formatted_json
            if rt_inspect.is_valid_json and rt_inspect.formatted_json
            else raw_json
        )
        item.rt_token = rt_inspect.extracted_token
        item.rt_email_match = rt_inspect.extracted_email or item.email
        item.rt_tier = rt_inspect.extracted_tier
        item.gcp_project_id = (
            rt_inspect.extracted_project_id
            or _try_get_json_str(obj, "project_id")
            or _try_get_json_str(obj, "projectId")
            or ""
        ).strip()
        if rt_inspect.is_expired:
            item.rt_status = "expired"
        elif rt_inspect.is_region_unsupported or rt_inspect.is_banned_or_forbidden:
            item.rt_status = "banned"
        elif item.rt_token:
            item.rt_status = "valid"
        else:
            item.rt_status = "none"
    else:
        api_key = _try_get_json_str(obj, "api_key") or _try_get_json_str(obj, "apiKey")
        oai_inspect = inspect_openai_credential(raw_json, api_key)
        if oai_inspect.is_valid and (oai_inspect.detected_plan or oai_inspect.extracted_email):
            if not item.email and oai_inspect.extracted_email:
                item.email = oai_inspect.extracted_email
            if not item.openai_plan and oai_inspect.detected_plan:
                item.openai_plan = oai_inspect.detected_plan
            acc_tok = _try_get_json_str(obj, "accessToken") or _try_get_json_str(
                obj, "access_token"
            )
            if acc_tok and acc_tok.strip():
                item.openai_access_token = acc_tok.strip()
            if not forced_plat:
                item.platform = (
                    "claude"
                    if acc_tok and acc_tok.lower().startswith("sk-ant-")
                    else "chatgpt"
                )

    if forced_plat:
        item.platform = forced_plat
    elif not item.platform:
        item.platform = "google"

    item.source_file_name = file_name_hint
    item.extract_code = (card_code or "").strip()
    item.detected_delimiter = (
        "ZIP+RT"
        if item.extract_code
        else ("JSON+RT" if item.rt_token else "JSON")
    )

    json_notes = _try_get_json_str(obj, "notes")
    if json_notes and json_notes.strip():
        clean_jn = json_notes.strip()
        item.notes = f"{item.notes} | {clean_jn}" if item.notes else clean_jn
    if item.extract_code:
        code_note = f"提取码: {item.extract_code}"
        if not item.notes:
            item.notes = code_note
        elif item.extract_code.lower() not in item.notes.lower():
            item.notes = f"{item.notes} | {code_note}"

    item.exists_in_db = bool(
        existing_emails
        and item.email
        and (
            f"{item.platform}:{item.email}" in existing_emails
            or (item.platform == "google" and item.email in existing_emails)
        )
    )

    has_oai_fb = item.platform in ("chatgpt", "claude") and bool(
        item.openai_api_key or item.openai_access_token
    )
    has_rt_fb = bool(item.rt_token or item.rt_json)

    if not item.email.strip():
        item.is_valid = False
        item.error_reason = "JSON 中未找到有效邮箱"
    elif not item.password.strip() and not has_oai_fb and not has_rt_fb:
        item.is_valid = False
        item.error_reason = "未解析到密码或有效 RT / Token"
    else:
        item.is_valid = True
        item.error_reason = ""
    return item


def _try_parse_json_text_internal(
    raw_text: str | None,
    file_name_hint: str,
    card_code: str | None,
    existing_emails: set[str] | None,
    totp_offset_seconds: int,
    default_platform: str,
    line_counter: list[int],
) -> tuple[bool, list[ParsedImportItem], str]:
    if not raw_text or not str(raw_text).strip():
        return False, [], "JSON 内容为空"
    try:
        root = _loads_lenient_json(str(raw_text))
        items: list[ParsedImportItem] = []
        if isinstance(root, list):
            for idx, el in enumerate(root, 1):
                if not isinstance(el, dict):
                    continue
                line_counter[0] += 1
                items.append(
                    _parse_json_object_to_item(
                        el,
                        json.dumps(el, ensure_ascii=False, indent=2),
                        f"{file_name_hint}[{idx}]",
                        card_code,
                        line_counter[0],
                        existing_emails,
                        totp_offset_seconds,
                        default_platform,
                    )
                )
            return len(items) > 0, items, ""
        if isinstance(root, dict) and isinstance(root.get("accounts"), list):
            for idx, el in enumerate(root["accounts"], 1):
                if not isinstance(el, dict):
                    continue
                line_counter[0] += 1
                items.append(
                    _parse_json_object_to_item(
                        el,
                        json.dumps(el, ensure_ascii=False, indent=2),
                        f"{file_name_hint}[{idx}]",
                        card_code,
                        line_counter[0],
                        existing_emails,
                        totp_offset_seconds,
                        default_platform,
                    )
                )
            return len(items) > 0, items, ""
        if isinstance(root, dict):
            line_counter[0] += 1
            items.append(
                _parse_json_object_to_item(
                    root,
                    str(raw_text),
                    file_name_hint,
                    card_code,
                    line_counter[0],
                    existing_emails,
                    totp_offset_seconds,
                    default_platform,
                )
            )
            return True, items, ""
        return False, [], "JSON 根节点不是有效的对象或数组"
    except Exception as exc:
        return False, [], f"JSON 解析失败: {exc}"


def parse_batch_text(
    raw_text: str | None,
    existing_emails: set[str] | None = None,
    totp_offset_seconds: int = 0,
    default_platform: str = "auto",
) -> list[ParsedImportItem]:
    if not raw_text or not str(raw_text).strip():
        return []
    trimmed = str(raw_text).strip()
    if trimmed.startswith("{") or trimmed.startswith("["):
        ok, json_items, _ = _try_parse_json_text_internal(
            trimmed, "粘贴JSON", None, existing_emails, totp_offset_seconds, default_platform, [0]
        )
        if ok and json_items:
            return json_items

    results: list[ParsedImportItem] = []
    lines = str(raw_text).replace("\r\n", "\n").replace("\r", "\n").split("\n")
    for line_num, raw in enumerate(lines, 1):
        line = raw.strip()
        if not line:
            continue
        results.append(
            parse_single_line(
                line,
                line_number=line_num,
                existing_emails=existing_emails,
                totp_offset_seconds=totp_offset_seconds,
                default_platform=default_platform,
            )
        )
    return results


def is_zip_payload(file_name: str | None, raw_bytes: bytes | None) -> bool:
    if file_name and file_name.strip().lower().endswith(".zip"):
        return True
    if raw_bytes and len(raw_bytes) >= 4 and raw_bytes[0] == 0x50 and raw_bytes[1] == 0x4B:
        return (raw_bytes[2], raw_bytes[3]) in ((0x03, 0x04), (0x05, 0x06), (0x07, 0x08))
    return False


def _looks_like_json_bytes(raw_bytes: bytes) -> bool:
    i = 3 if raw_bytes.startswith(b"\xef\xbb\xbf") else 0
    while i < len(raw_bytes) and raw_bytes[i] in b" \t\r\n":
        i += 1
    return i < len(raw_bytes) and raw_bytes[i] in b"{["


def _decode_utf8_text(raw_bytes: bytes) -> str:
    if raw_bytes.startswith(b"\xef\xbb\xbf"):
        raw_bytes = raw_bytes[3:]
    try:
        return raw_bytes.decode("utf-8")
    except UnicodeDecodeError:
        return raw_bytes.decode("gb18030", errors="replace")


def parse_extract_readme(readme_text: str | None) -> dict[str, Any]:
    manifest: dict[str, Any] = {
        "extracted_at_raw": "",
        "extracted_at_local": "",
        "extracted_at_input": "",
        "success_count": None,
        "failed_count": None,
        "file_to_code": {},
    }
    if not readme_text or not readme_text.strip():
        return manifest

    clean = readme_text.lstrip("\ufeff")
    tm = _EXTRACT_TIME_RE.search(clean)
    if tm:
        raw_time = tm.group(1).strip()
        manifest["extracted_at_raw"] = raw_time
        try:
            iso = raw_time[:-1] + "+00:00" if raw_time.endswith("Z") else raw_time
            dt = datetime.fromisoformat(iso)
            if dt.tzinfo is not None:
                dt = dt.astimezone()
            manifest["extracted_at_local"] = dt.strftime("%Y-%m-%d %H:%M:%S")
            manifest["extracted_at_input"] = dt.strftime("%Y-%m-%dT%H:%M")
        except Exception:
            pass

    om = _SUCCESS_COUNT_RE.search(clean)
    if om:
        manifest["success_count"] = int(om.group(1))
    fm = _FAILED_COUNT_RE.search(clean)
    if fm:
        manifest["failed_count"] = int(fm.group(1))

    in_success = False
    current_code = ""
    for raw_line in clean.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        trimmed = raw_line.strip()
        if not trimmed:
            continue
        if re.match(r"^成功列表\s*[:：]?$", trimmed):
            in_success = True
            current_code = ""
            continue
        if re.match(r"^失败列表\s*[:：]?$", trimmed):
            in_success = False
            current_code = ""
            continue
        if not in_success:
            continue
        if trimmed.startswith("-"):
            if current_code:
                listed = trimmed[1:].strip().replace("\\", "/").lstrip("/")
                if listed:
                    manifest["file_to_code"][listed.lower()] = current_code
                    base = Path(listed).name
                    if base:
                        manifest["file_to_code"].setdefault(base.lower(), current_code)
            continue
        if trimmed.endswith(":") or trimmed.endswith("："):
            current_code = trimmed[:-1].strip()
    return manifest


def _apply_readme_manifest(manifest: dict[str, Any], result: ArchiveImportPreviewResult) -> None:
    if not result.extracted_at_raw and manifest["extracted_at_raw"]:
        result.extracted_at_raw = manifest["extracted_at_raw"]
    if not result.extracted_at_local and manifest["extracted_at_local"]:
        result.extracted_at_local = manifest["extracted_at_local"]
    if not result.extracted_at_input and manifest["extracted_at_input"]:
        result.extracted_at_input = manifest["extracted_at_input"]
    if manifest["success_count"] is not None:
        result.readme_success_count = (result.readme_success_count or 0) + manifest["success_count"]
    if manifest["failed_count"] is not None:
        result.readme_failed_count = (result.readme_failed_count or 0) + manifest["failed_count"]


def _should_skip_zip_info(info: zipfile.ZipInfo) -> bool:
    if info.is_dir():
        return True
    norm = info.filename.replace("\\", "/")
    if norm.lower().startswith("__macosx/"):
        return True
    base = Path(norm).name.lower()
    return base in ("", ".ds_store", "thumbs.db")


def _parse_single_zip_archive(
    archive_name: str,
    zip_bytes: bytes,
    existing_emails: set[str] | None,
    totp_offset_seconds: int,
    default_platform: str,
    result: ArchiveImportPreviewResult,
    line_counter: list[int],
) -> None:
    try:
        with zipfile.ZipFile(io.BytesIO(zip_bytes), "r") as zf:
            manifest = parse_extract_readme("")
            json_entries: list[tuple[str, str, str]] = []
            text_entries: list[tuple[str, str]] = []
            total_bytes = 0

            for info in zf.infolist():
                if _should_skip_zip_info(info):
                    continue
                norm_path = info.filename.replace("\\", "/").lstrip("/")
                base_name = Path(norm_path).name
                if info.file_size > MAX_ENTRY_BYTES:
                    result.warnings.append(f"{archive_name}/{norm_path}: 文件体积过大已跳过")
                    continue
                data = zf.read(info.filename)
                if len(data) > MAX_ENTRY_BYTES or total_bytes + len(data) > MAX_TOTAL_ARCHIVE_BYTES:
                    result.warnings.append(
                        f"{archive_name}: 压缩包解压总大小超出安全限制，部分文件已跳过"
                    )
                    break
                total_bytes += len(data)

                if base_name.lower() == "readme.txt":
                    manifest = parse_extract_readme(_decode_utf8_text(data))
                    _apply_readme_manifest(manifest, result)
                elif norm_path.lower().endswith(".json"):
                    json_entries.append((norm_path, base_name, _decode_utf8_text(data)))
                elif norm_path.lower().endswith((".txt", ".csv")):
                    text_entries.append((norm_path, _decode_utf8_text(data)))

            f2c = manifest["file_to_code"]
            for full_name, base_name, content in json_entries:
                result.json_file_count += 1
                card_code = f2c.get(full_name.lower()) or f2c.get(base_name.lower())
                ok, parsed, err = _try_parse_json_text_internal(
                    content,
                    base_name,
                    card_code,
                    existing_emails,
                    totp_offset_seconds,
                    default_platform,
                    line_counter,
                )
                if ok:
                    result.items.extend(parsed)
                else:
                    line_counter[0] += 1
                    result.items.append(
                        ParsedImportItem(
                            line_number=line_counter[0],
                            raw_line=content,
                            detected_delimiter="ZIP",
                            platform=_normalize_target_platform(default_platform, "google"),
                            source_file_name=base_name,
                            extract_code=card_code or "",
                            notes=f"提取码: {card_code}" if card_code else "",
                            is_valid=False,
                            error_reason=err or "JSON 解析失败",
                        )
                    )

            for full_name, content in text_entries:
                parsed_text = parse_batch_text(
                    content, existing_emails, totp_offset_seconds, default_platform
                )
                for it in parsed_text:
                    line_counter[0] += 1
                    it.line_number = line_counter[0]
                    it.source_file_name = Path(full_name).name
                    result.items.append(it)

            if not json_entries and not text_entries:
                result.warnings.append(
                    f"{Path(archive_name).name}: 压缩包内未发现可导入的 .json 或账号文本文件"
                )
    except Exception as exc:
        result.warnings.append(f"{Path(archive_name).name}: 压缩包解析失败 ({exc})")


def parse_archive_files(
    files: Iterable[tuple[str, bytes]],
    existing_emails: set[str] | None = None,
    totp_offset_seconds: int = 0,
    default_platform: str = "auto",
) -> ArchiveImportPreviewResult:
    result = ArchiveImportPreviewResult()
    line_counter = [0]

    for raw_name, data in files:
        file_name = (raw_name or "").strip() or "upload"
        if not data:
            result.warnings.append(f"文件 {file_name} 内容为空，已跳过")
            continue
        base_name = Path(file_name).name

        if is_zip_payload(file_name, data):
            result.archive_names.append(base_name)
            _parse_single_zip_archive(
                file_name,
                data,
                existing_emails,
                totp_offset_seconds,
                default_platform,
                result,
                line_counter,
            )
        elif file_name.lower().endswith(".json") or _looks_like_json_bytes(data):
            result.archive_names.append(base_name)
            result.json_file_count += 1
            text = _decode_utf8_text(data)
            ok, parsed, err = _try_parse_json_text_internal(
                text, base_name, None, existing_emails, totp_offset_seconds, default_platform, line_counter
            )
            if ok:
                result.items.extend(parsed)
            elif err:
                result.warnings.append(f"{file_name}: {err}")
        else:
            text = _decode_utf8_text(data)
            if base_name.lower() == "readme.txt":
                _apply_readme_manifest(parse_extract_readme(text), result)
                continue
            result.archive_names.append(base_name)
            for it in parse_batch_text(
                text, existing_emails, totp_offset_seconds, default_platform
            ):
                line_counter[0] += 1
                it.line_number = line_counter[0]
                it.source_file_name = base_name
                result.items.append(it)

    result.rt_count = sum(1 for it in result.items if it.is_valid and (it.rt_token or it.rt_json))
    result.extract_code_count = sum(1 for it in result.items if it.extract_code)
    return result


def extract_rt_json_items_from_files(
    files: Iterable[tuple[str, bytes]],
) -> list[dict[str, str]]:
    items: list[dict[str, str]] = []
    for raw_name, data in files:
        file_name = (raw_name or "").strip() or "upload.json"
        if not data:
            continue
        if is_zip_payload(file_name, data):
            try:
                with zipfile.ZipFile(io.BytesIO(data), "r") as zf:
                    total_read = 0
                    for info in zf.infolist():
                        if _should_skip_zip_info(info):
                            continue
                        if not info.filename.lower().endswith(".json"):
                            continue
                        if info.file_size > MAX_ENTRY_BYTES:
                            continue
                        raw_entry = zf.read(info.filename)
                        if len(raw_entry) > MAX_ENTRY_BYTES or total_read + len(raw_entry) > MAX_TOTAL_ARCHIVE_BYTES:
                            break
                        total_read += len(raw_entry)
                        items.append(
                            {
                                "FileName": info.filename,
                                "RawContent": _decode_utf8_text(raw_entry),
                            }
                        )
            except Exception as exc:
                safe_err = str(exc).replace('"', "'")
                items.append(
                    {
                        "FileName": file_name,
                        "RawContent": f'{{"_zip_error":"{safe_err}"}}',
                    }
                )
        else:
            items.append(
                {
                    "FileName": Path(file_name).name,
                    "RawContent": _decode_utf8_text(data),
                }
            )
    return items


def format_account_export(
    acc: dict[str, Any],
    template: str,
    totp_offset_seconds: int = 0,
    empty_placeholder: str = "无",
    collapse_delimiters: bool = True,
) -> str:
    """Format an AccountDto dictionary using friend's QuickSale/Export placeholder template."""
    two_fa = str(acc.get("twoFaSecret") or "")
    current_totp, _, _, _ = get_current_and_next_code(two_fa, totp_offset_seconds)

    def val(s: Any) -> str:
        text = str(s or "").strip()
        if not text:
            return empty_placeholder or ""
        return text

    cost_p = acc.get("costPrice")
    sale_p = acc.get("salePrice")
    cost_str = f"{float(cost_p):g}" if cost_p is not None else val(None)
    sale_str = f"{float(sale_p):g}" if sale_p is not None else val(None)
    agy_json = val(
        build_agy_token_json(
            acc.get("rtToken"), acc.get("rtJson"), acc.get("email"), indented=False
        )
    )

    replacements = {
        "{platform}": val(acc.get("platform") or "google"),
        "{title}": val(acc.get("accountTitle")),
        "{group}": val(acc.get("groupName")),
        "{source}": val(acc.get("batchTag")),
        "{batchtag}": val(acc.get("batchTag")),
        "{email}": val(acc.get("email")),
        "{password}": val(acc.get("password")),
        "{recoveryemail}": val(acc.get("recoveryEmail")),
        "{recoverypassword}": val(acc.get("recoveryPassword")),
        "{twofasecret}": val(two_fa),
        "{2fa}": val(two_fa),
        "{totp}": val(current_totp),
        "{regyear}": val(acc.get("regYear")),
        "{region}": val(acc.get("region")),
        "{notes}": val(acc.get("notes")),
        "{costprice}": cost_str,
        "{saleprice}": sale_str,
        "{createdat}": val(acc.get("createdAt")),
        "{proxy}": val(acc.get("browserProxy")),
        "{rttoken}": val(acc.get("rtToken")),
        "{agyjson}": agy_json,
        "{magpiejson}": agy_json,
        "{openaiplan}": val(acc.get("openaiPlan")),
        "{openaiapikey}": val(acc.get("openaiApiKey")),
        "{openaiaccesstoken}": val(acc.get("openaiAccessToken")),
        "{buyerinfo}": val(acc.get("buyerInfo")),
        "{buyer}": val(acc.get("buyerInfo")),
        "{buyer_info}": val(acc.get("buyerInfo")),
        "{saletype}": val(acc.get("saleType")),
        "{soldat}": val(acc.get("soldAt")),
        "{salenotes}": val(acc.get("saleNotes")),
    }

    pattern = re.compile(r"\{[a-zA-Z0-9_]+\}")
    res = pattern.sub(lambda m: replacements.get(m.group(0).lower(), m.group(0)), template or "")

    if collapse_delimiters:
        res = re.sub(r"-{8,}", "----", res)
        res = re.sub(r"\|{2,}", "|", res)
        res = re.sub(r"(?:----|\|)+$", "", res)
    return res


def join_multi_account_export_lines(
    lines: list[str] | None, style: str | None = "blank_line"
) -> str:
    if not lines:
        return ""
    if len(lines) == 1:
        return lines[0]

    nl = "\r\n"
    mode = (style or "blank_line").strip().lower()
    if mode == "compact":
        return nl.join(lines)
    if mode == "numbered_blank":
        blocks = [f"【账号 {i + 1}】{nl}{line}" for i, line in enumerate(lines)]
        return (nl + nl).join(blocks)
    if mode == "divider":
        return f"{nl}────────────────{nl}".join(lines)
    return (nl + nl).join(lines)
