"""Google GCP/RT Probing, Local Antigravity Tools Sync, Warmup Transitions & OpenAI/Claude Inspection."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime
import json
import os
from pathlib import Path
import threading
import time
from typing import Any, Callable
import urllib.error
import urllib.request

from src.archive_import_service import (
    build_agy_token_json,
    extract_rt_json_items_from_files,
    inspect_openai_credential,
)
from src.browser_service import is_profile_running
from src.google_browser_kernels import is_effective_proxy_enabled_for_account
from src.google_db_mixin import merge_auto_gcp_note
from src.maintenance_service import (
    ANTIGRAVITY_CLIENT_ID,
    _build_urllib_opener,
    inject_rt_to_antigravity_client,
    probe_antigravity_rt,
    probe_live_validation_challenge as _kv_probe_validation,
)


def dto_to_legacy_account(dto: dict[str, Any]) -> dict[str, Any]:
    """Convert camelCase AccountDto to KeyVault's snake_case dict expected by maintenance_service."""
    rt_status = str(dto.get("rtStatus") or "none")
    return {
        "id": dto.get("id", 0),
        "account_type": dto.get("accountType") or ("Google" if dto.get("platform") == "google" else "ChatGPT"),
        "account": dto.get("email") or "",
        "password": dto.get("password") or "",
        "recovery_email": dto.get("recoveryEmail") or "",
        "secret_key": dto.get("twoFaSecret") or "",
        "reg_region": dto.get("region") or "",
        "custom_fields": {
            "rt_status": "active" if rt_status == "valid" else rt_status,
            "rt_json": dto.get("rtJson") or "",
            "rt_refresh_token": dto.get("rtToken") or "",
            "gcp_status": dto.get("gcpStatus") or "none",
            "api_key": dto.get("openaiApiKey") or "",
            "session_token": dto.get("openaiAccessToken") or "",
        },
        "fp_config": {
            "proxy": dto.get("browserProxy") or "",
            "proxy_node": dto.get("proxyNode") or "",
            "google_proxy_enabled": bool(dto.get("googleProxyEnabled")),
        },
    }


def effective_google_proxy_url(dto: dict[str, Any], settings: dict[str, Any] | None = None) -> str:
    """Return configured proxy URL only if proxy is enabled for this account's platform."""
    if not is_effective_proxy_enabled_for_account(dto, settings):
        return ""
    return str(dto.get("browserProxy") or "").strip()


def _map_kv_probe_to_dto_result(
    acc: dict[str, Any], probe: dict[str, Any], *, auto_triggered: bool = False
) -> dict[str, Any]:
    kv_gcp = str(probe.get("gcp_status") or "").strip().lower()
    kv_rt = str(probe.get("rt_status") or "").strip().lower()
    sub_plan = str(probe.get("subscription_plan") or "").strip()
    proj_id = str(probe.get("project_id") or "").strip()
    val_url = str(probe.get("validation_url") or "").strip()
    err = str(probe.get("error") or "").strip()
    models_cnt = int(probe.get("models_count") or 0)

    if kv_rt == "invalid_grant":
        rt_status = "expired"
    elif kv_rt in ("suspended", "unsupported"):
        rt_status = "banned"
    elif kv_rt == "active":
        rt_status = "valid"
    else:
        rt_status = str(acc.get("rtStatus") or "none")

    if kv_gcp == "active":
        gcp_status = "normal"
        summary = f"RT 实测 200 正常 ({sub_plan or 'Free'}" + (f", 模型 {models_cnt}" if models_cnt else "") + ")"
    elif kv_gcp == "no_billing":
        gcp_status = "console_only"
        summary = f"RT 200 可用但无有效伴生项目 ({sub_plan or 'Free'})"
    elif kv_gcp == "suspended":
        gcp_status = "project_suspended"
        summary = err or "403 服务受限 / TOS_VIOLATION"
    elif kv_gcp == "unsupported":
        gcp_status = "region_unsupported"
        summary = err or "UNSUPPORTED_LOCATION 地区不支持"
    elif kv_gcp == "needs_validation":
        gcp_status = "other_issue"
        summary = f"需身份验证: {val_url}" if val_url else (err or "需完成 Google Verify 身份验证")
    else:
        gcp_status = str(acc.get("gcpStatus") or "none")
        summary = err or "探测完成"

    rt_tier = sub_plan if sub_plan in ("Ultra", "Pro", "Free") else str(acc.get("rtTier") or "")
    return {
        "accountId": int(acc["id"]),
        "email": acc["email"],
        "success": bool(probe.get("ok") or kv_gcp in ("active", "no_billing", "suspended", "unsupported", "needs_validation") or kv_rt == "invalid_grant"),
        "autoTriggered": auto_triggered,
        "detectedStatus": gcp_status,
        "detectedProjectId": proj_id or None,
        "detectedExpiryDate": None,
        "detectedRtStatus": rt_status,
        "detectedRtTier": rt_tier or None,
        "detectedRegion": None,
        "summaryNote": summary,
        "transient": bool(probe.get("transient")),
    }


def sync_from_local_antigravity_tools(
    db: Any, file_paths: list[str] | None = None
) -> dict[str, Any]:
    """Scan local Antigravity Tools / Studio stores (or given files) and import matching RTs."""
    items: list[dict[str, str]] = []
    sources: list[str] = []

    if file_paths:
        pairs: list[tuple[str, bytes]] = []
        for fp in file_paths:
            p = Path(fp)
            if p.is_file():
                pairs.append((p.name, p.read_bytes()))
                sources.append(str(p))
            elif p.is_dir():
                for child in p.glob("*.json"):
                    if child.is_file():
                        pairs.append((child.name, child.read_bytes()))
                sources.append(str(p))
        items.extend(extract_rt_json_items_from_files(pairs))
    else:
        home = Path.home()
        appdata = Path(os.environ.get("APPDATA", home / "AppData" / "Roaming"))
        localappdata = Path(os.environ.get("LOCALAPPDATA", home / "AppData" / "Local"))

        candidate_files = [
            appdata / "Antigravity Studio" / "accounts.v1.json",
            localappdata / "Antigravity Studio" / "accounts.v1.json",
            home / ".antigravity_tools" / "accounts.json",
            home / ".antigravity-manager" / "accounts.json",
        ]
        candidate_dirs = [
            home / ".antigravity_tools" / "accounts",
            home / ".antigravity-manager" / "accounts",
            appdata / "com.lbjlaq.antigravity-manager" / "accounts",
            localappdata / "com.lbjlaq.antigravity-manager" / "accounts",
            appdata / "Antigravity-Manager" / "accounts",
            appdata / "Antigravity Studio",
        ]
        for cf in candidate_files:
            if cf.is_file():
                try:
                    items.append({"FileName": cf.name, "RawContent": cf.read_text(encoding="utf-8", errors="ignore")})
                    sources.append(str(cf))
                except OSError:
                    pass
        for cd in candidate_dirs:
            if cd.is_dir():
                try:
                    found_any = False
                    for child in cd.glob("*.json"):
                        if not child.is_file() or child.name.lower() == "gui-config.json":
                            continue
                        try:
                            items.append({"FileName": child.name, "RawContent": child.read_text(encoding="utf-8", errors="ignore")})
                            found_any = True
                        except OSError:
                            pass
                    if found_any:
                        sources.append(str(cd))
                except OSError:
                    pass

    if not items:
        return {
            "matchedCount": 0,
            "unmatchedCount": 0,
            "sourceDescription": "未检测到本机 Antigravity 凭证文件",
            "unmatchedItems": [
                "未在本机常见 Antigravity 目录发现 accounts.json / accounts.v1.json，可手动选择文件或目录导入。"
            ],
            "matchedAccountIds": [],
        }

    res = db.import_rt_json_batch_dto(items)
    res["sourceDescription"] = "；".join(sources) if sources else "本机 Antigravity 目录"
    return res


def export_rt_json_files_to_dir(
    db: Any, account_ids: list[int], mode: str, dest_path: str
) -> dict[str, Any]:
    """Export RT JSON files ('individual', 'agy_individual', or 'merged') to disk."""
    ids = {int(i) for i in (account_ids or []) if int(i) > 0}
    selected = [
        a
        for a in db.get_all_account_dtos()
        if int(a["id"]) in ids and (str(a.get("rtJson") or "").strip() or str(a.get("rtToken") or "").strip())
    ]
    if not selected:
        raise ValueError("所选账号中没有包含 RT JSON 或 Refresh Token 数据的记录。")

    target = Path(dest_path)
    if mode in ("individual", "agy_individual"):
        use_agy = mode == "agy_individual"
        target.mkdir(parents=True, exist_ok=True)
        written = 0
        for acc in selected:
            content = (
                build_agy_token_json(acc.get("rtToken"), acc.get("rtJson"), acc.get("email"), indented=True)
                if (use_agy or not str(acc.get("rtJson") or "").strip())
                else str(acc["rtJson"])
            )
            if not content.strip():
                continue
            safe_email = "".join("_" if ch in '<>:"/\\|?*' else ch for ch in acc["email"])
            fname = f"{safe_email}_agy.json" if use_agy else f"{safe_email}_rt.json"
            (target / fname).write_text(content, encoding="utf-8")
            written += 1
        return {"saved": True, "count": written, "path": str(target)}

    merged_objs: list[Any] = []
    for acc in selected:
        raw = str(acc.get("rtJson") or "").strip() or build_agy_token_json(
            acc.get("rtToken"), None, acc.get("email"), indented=False
        )
        try:
            merged_objs.append(json.loads(raw))
        except Exception:
            merged_objs.append({"email": acc["email"], "refresh_token": acc.get("rtToken") or ""})
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(merged_objs, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"saved": True, "count": len(selected), "path": str(target)}


class GoogleGcpCoordinator:
    """Coordinates RT/GCP probes, batch checks, warmup transitions, and backend push notifications."""

    def __init__(self, db: Any, on_event: Callable[[str, Any], None] | None = None) -> None:
        self.db = db
        self.on_event = on_event
        self._lock = threading.RLock()
        self._armed_warmup_sessions: dict[int, float] = {}
        self._observed_open_since_arm: set[int] = set()
        self._active_inspections: dict[int, threading.Event] = {}

    def set_event_emitter(self, cb: Callable[[str, Any], None] | None) -> None:
        self.on_event = cb

    def _emit(self, name: str, payload: Any) -> None:
        if callable(self.on_event):
            try:
                self.on_event(name, payload)
            except Exception:
                pass

    def is_inspecting(self, account_id: int) -> bool:
        with self._lock:
            return int(account_id) in self._active_inspections

    def get_inspecting_account_ids(self) -> list[int]:
        with self._lock:
            return list(self._active_inspections.keys())

    def arm_warmup_session(self, account_id: int) -> None:
        with self._lock:
            self._armed_warmup_sessions[int(account_id)] = time.time()
            self._observed_open_since_arm.discard(int(account_id))

    def cancel_active_inspection(self, account_id: int) -> None:
        with self._lock:
            cancel_ev = self._active_inspections.pop(int(account_id), None)
            if cancel_ev is not None:
                cancel_ev.set()

    def check_warmup_browser_transitions(self, auto_check_enabled: bool) -> None:
        if not auto_check_enabled:
            return
        data_dir = Path(getattr(self.db, "data_dir", self.db.db_path.parent))
        to_trigger: list[int] = []
        with self._lock:
            for acc_id in list(self._armed_warmup_sessions.keys()):
                if acc_id in self._active_inspections:
                    continue
                running = is_profile_running(data_dir, acc_id)
                if running:
                    self._observed_open_since_arm.add(acc_id)
                elif acc_id in self._observed_open_since_arm:
                    self._observed_open_since_arm.discard(acc_id)
                    self._armed_warmup_sessions.pop(acc_id, None)
                    to_trigger.append(acc_id)

        for acc_id in to_trigger:
            t = threading.Thread(
                target=lambda aid=acc_id: self.inspect_account_gcp(aid, auto_triggered=True),
                daemon=True,
            )
            t.start()

    def inspect_account_gcp(
        self, account_id: int, auto_triggered: bool = False
    ) -> dict[str, Any]:
        acc_id = int(account_id)
        acc = self.db.get_account_dto(acc_id)
        if acc is None:
            return {
                "accountId": acc_id,
                "email": "",
                "success": False,
                "autoTriggered": auto_triggered,
                "detectedStatus": "none",
                "summaryNote": "账号不存在",
            }

        cancel_ev = threading.Event()
        with self._lock:
            self._active_inspections[acc_id] = cancel_ev
        try:
            has_rt = bool(str(acc.get("rtToken") or "").strip() or str(acc.get("rtJson") or "").strip())
            if not has_rt:
                return {
                    "accountId": acc_id,
                    "email": acc["email"],
                    "success": False,
                    "autoTriggered": auto_triggered,
                    "detectedStatus": acc.get("gcpStatus") or "none",
                    "summaryNote": "该账号尚未录入 RT，请先通过 OAuth 获取或导入 RT JSON 后实测。",
                    "updatedAccount": acc,
                }

            settings = self.db.get_app_settings_dto()
            eff_proxy = effective_google_proxy_url(acc, settings)
            probe = probe_antigravity_rt(dto_to_legacy_account(acc), proxy_url=eff_proxy, timeout=18.0)
            res = _map_kv_probe_to_dto_result(acc, probe, auto_triggered=auto_triggered)

            if res.get("transient"):
                updated = self.db.record_gcp_check_timeout(acc_id, res.get("summaryNote"))
                res["detectedStatus"] = "timeout"
                res["updatedAccount"] = updated
            else:
                updated = self.db.apply_auto_gcp_check_result(
                    acc_id,
                    res["detectedStatus"],
                    res.get("detectedProjectId"),
                    res.get("detectedExpiryDate"),
                    res.get("summaryNote"),
                    res.get("detectedRtStatus"),
                    res.get("detectedRtTier"),
                    res.get("detectedRegion"),
                )
                res["updatedAccount"] = updated

            self._emit("gcpSyncCompleted", res)
            if res.get("updatedAccount") is not None:
                self._emit("accountUpdated", res["updatedAccount"])
            return res
        finally:
            with self._lock:
                if self._active_inspections.get(acc_id) is cancel_ev:
                    self._active_inspections.pop(acc_id, None)

    def batch_inspect_gcp(self, account_ids: list[int]) -> dict[str, Any]:
        clean_ids = []
        seen: set[int] = set()
        for raw_id in account_ids or []:
            val = int(raw_id)
            if val > 0 and val not in seen:
                seen.add(val)
                clean_ids.append(val)

        out: dict[str, Any] = {
            "totalRequested": len(clean_ids),
            "successCount": 0,
            "loginRequiredCount": 0,
            "failedCount": 0,
            "timeoutCount": 0,
            "results": [],
        }
        if not clean_ids:
            return out

        with ThreadPoolExecutor(max_workers=min(4, len(clean_ids))) as pool:
            futs = [pool.submit(self.inspect_account_gcp, aid, False) for aid in clean_ids]
            for fut in as_completed(futs):
                try:
                    res = fut.result()
                except Exception as exc:
                    res = {"success": False, "detectedStatus": "error", "summaryNote": str(exc)}
                out["results"].append(res)
                if res.get("detectedStatus") == "timeout":
                    out["timeoutCount"] += 1
                elif res.get("loginRequired"):
                    out["loginRequiredCount"] += 1
                elif res.get("success"):
                    out["successCount"] += 1
                else:
                    out["failedCount"] += 1
        return out

    def inspect_all_eligible_gcp(self) -> dict[str, Any]:
        eligible_ids = [
            int(acc["id"])
            for acc in self.db.get_all_account_dtos()
            if acc.get("platform") == "google"
            and (str(acc.get("rtToken") or "").strip() or str(acc.get("rtJson") or "").strip())
            and acc.get("saleStatus") != "sold"
        ]
        return self.batch_inspect_gcp(eligible_ids)

    def probe_live_validation_challenge(self, account_id: int) -> dict[str, Any]:
        acc = self.db.get_account_dto(int(account_id))
        if acc is None:
            return {"status": "error", "targetUrl": "", "message": "账号不存在", "updatedAccount": None}
        settings = self.db.get_app_settings_dto()
        eff_proxy = effective_google_proxy_url(acc, settings)
        probe = _kv_probe_validation(dto_to_legacy_account(acc), proxy_url=eff_proxy, timeout=15.0)
        return {
            "status": str(probe.get("status") or "security_checkup"),
            "targetUrl": str(probe.get("target_url") or ""),
            "message": str(probe.get("message") or ""),
            "updatedAccount": acc,
        }

    def inject_rt_into_antigravity(self, account_id: int) -> dict[str, Any]:
        acc = self.db.get_account_dto(int(account_id))
        if acc is None:
            return {"success": False, "message": "未找到指定账号。"}
        settings = self.db.get_app_settings_dto()
        eff_proxy = effective_google_proxy_url(acc, settings)
        raw = inject_rt_to_antigravity_client(dto_to_legacy_account(acc), proxy_url=eff_proxy)
        ok = bool(raw.get("ok"))
        msg = str(
            raw.get("message")
            or raw.get("error")
            or ("已成功注入反重力客户端！请重启 Antigravity 生效。" if ok else "注入反重力失败。")
        )
        return {"success": ok, "message": msg}

    def inspect_openai_account(self, account_id: int) -> dict[str, Any]:
        acc = self.db.get_account_dto(int(account_id))
        if acc is None:
            raise ValueError("找不到指定的账号记录。")

        local_res = inspect_openai_credential(
            acc.get("openaiAccessToken"), acc.get("openaiApiKey")
        )
        dto_res = local_res.to_dto()
        if not local_res.is_valid:
            return dto_res

        api_key = str(acc.get("openaiApiKey") or "").strip()
        live_note = ""
        if api_key:
            is_anthropic = acc.get("platform") == "claude" or api_key.lower().startswith("sk-ant-")
            url = (
                "https://api.anthropic.com/v1/models"
                if is_anthropic
                else "https://api.openai.com/v1/models"
            )
            headers = (
                {"x-api-key": api_key, "anthropic-version": "2023-06-01"}
                if is_anthropic
                else {"Authorization": f"Bearer {api_key}"}
            )
            eff_proxy = effective_google_proxy_url(acc, self.db.get_app_settings_dto())
            opener = _build_urllib_opener(eff_proxy)
            req = urllib.request.Request(url, headers=headers, method="GET")
            try:
                with opener.open(req, timeout=8.0) as resp:
                    body = resp.read().decode("utf-8", errors="ignore")
                    if is_anthropic:
                        has_top = any(k in body.lower() for k in ("claude-opus-4", "claude-sonnet-4", "claude-3-7"))
                        live_note = "Claude API Key 实测有效 (支持 Claude 4 / 3.7)" if has_top else "Claude API Key 实测 200 可用"
                    else:
                        has_top = any(k in body.lower() for k in ("gpt-4o", "o3"))
                        live_note = "API Key 实测有效 (支持 GPT-4o/o系)" if has_top else "API Key 实测 200 可用"
                    if not local_res.detected_plan or local_res.detected_plan == "none":
                        local_res.detected_plan = "api"
            except urllib.error.HTTPError as http_err:
                if http_err.code == 401:
                    dto_res["isValid"] = False
                    dto_res["errorMessage"] = "API Key 已失效或不正确 (401 Unauthorized)"
                    return dto_res
                if http_err.code == 429:
                    live_note = "API Key 有效但额度受限 (429 Quota)"
                elif http_err.code == 403:
                    local_res.detected_plan = "suspended"
                    live_note = (
                        "Anthropic 接口返回 403 Forbidden (地区或组织受限)"
                        if is_anthropic
                        else "OpenAI 接口返回 403 Forbidden (地区或账号受限)"
                    )
                else:
                    live_note = f"API 探测返回 HTTP {http_err.code}"
            except Exception as exc:
                live_note = f"本地解析完成（联网测 API 超时: {exc}）"

        changed = False
        if local_res.detected_plan and local_res.detected_plan != "none" and acc.get("openaiPlan") != local_res.detected_plan:
            acc["openaiPlan"] = local_res.detected_plan
            changed = True
        if local_res.expire_at and acc.get("openaiPlanExpireAt") != local_res.expire_at:
            acc["openaiPlanExpireAt"] = local_res.expire_at
            changed = True
        if live_note:
            acc["openaiNotes"] = merge_auto_gcp_note(acc.get("openaiNotes"), live_note)
            changed = True

        updated = self.db.save_account_dto(acc, "检测 OpenAI/ChatGPT 凭证状态") if changed else acc
        dto_res = local_res.to_dto()
        if live_note:
            dto_res["apiStatusNote"] = live_note
        dto_res["updatedAccount"] = updated
        return dto_res
