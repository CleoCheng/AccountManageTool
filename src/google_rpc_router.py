"""Unified RPC router for the React 19 Google Account Maintenance Workbench.

Ports all 73+ cases from ``MainForm.RpcRouter.cs`` and bridges file pickers,
clipboard, multi-kernel browser launch, OAuth/region background workers,
RT/GCP inspection, ZIP/README archive import, and AGBAK1 portable backups
to KeyVault's ``AccountApi`` & ``DatabaseService``.
"""

from __future__ import annotations

import base64
from datetime import datetime
import json
import os
from pathlib import Path
import random
import subprocess
import sys
import threading
import time
from typing import Any
import webbrowser

from src.archive_import_service import (
    extract_rt_json_items_from_files,
    inspect_openai_credential,
    inspect_rt_json,
)
from src.backup_codes_service import BackupCodesService
from src.browser_service import (
    _camoufox_profile_has_active_lock,
    _profile_has_active_lock,
    detect_chrome_path,
    detect_edge_path,
    get_target_url,
    is_profile_running,
    reset_rejected_login_session,
)
from src.db_service import normalize_gmail_address
from src.fingerprint_service import GPU_CATALOG, is_unsupported_antigravity_region
from src.google_browser_kernels import (
    build_browser_kernel_status,
    clear_profile_cache,
    detect_camoufox_path,
    detect_fingerprint_chromium_path,
    download_and_deploy_camoufox,
    download_and_deploy_fp_chromium,
    get_camoufox_profile_directory,
    get_profile_stats,
    resolve_effective_engine,
)
from src.google_gcp_service import export_rt_json_files_to_dir, sync_from_local_antigravity_tools
from src.google_oauth_headless import (
    cancel_active_oauth,
    cancel_active_region_fetch,
    fetch_account_region,
    start_built_in_oauth,
)
from src.google_qr_sms_extension import ensure_extracted as ensure_qr_extension_extracted
from src.totp_service import get_current_and_next_code, normalize_secret
from src.url_dispatcher import (
    disable_windows_url_interception,
    enable_windows_url_interception,
    is_windows_url_interception_enabled,
)

DEFAULT_EXPORT_TEMPLATE = "{email}----{password}----{twoFaSecret}"


def _sync_clipboard_get() -> str:
    if sys.platform != "win32":
        return ""
    res = [""]

    def _run():
        import clr

        clr.AddReference("System.Windows.Forms")
        from System.Windows.Forms import Clipboard

        try:
            if Clipboard.ContainsText():
                res[0] = Clipboard.GetText() or ""
        except Exception:
            res[0] = ""

    _run_on_sta(_run)
    return res[0]


def _sync_clipboard_set(text: str) -> bool:
    if sys.platform != "win32":
        return False
    ok = [False]

    def _run():
        import clr

        clr.AddReference("System.Windows.Forms")
        from System.Windows.Forms import Clipboard

        try:
            if text:
                Clipboard.SetDataObject(text, True, 4, 50)
            else:
                Clipboard.Clear()
            ok[0] = True
        except Exception:
            ok[0] = False

    _run_on_sta(_run)
    return ok[0]


def _run_on_sta(fn) -> Any:
    if sys.platform != "win32":
        return fn()
    try:
        from System.Threading import ApartmentState, Thread as NetThread, ThreadStart

        if NetThread.CurrentThread.GetApartmentState() == ApartmentState.STA:
            return fn()
        box: dict[str, Any] = {"val": None, "err": None}

        def _entry():
            try:
                box["val"] = fn()
            except Exception as exc:
                box["err"] = exc

        t = NetThread(ThreadStart(_entry))
        t.IsBackground = True
        t.SetApartmentState(ApartmentState.STA)
        t.Start()
        t.Join()
        if box["err"] is not None:
            raise box["err"]
        return box["val"]
    except ImportError:
        return fn()


def _pick_file_dialog(
    *,
    title: str,
    file_filter: str,
    multiselect: bool = False,
    save: bool = False,
    default_name: str = "",
) -> list[str]:
    if sys.platform != "win32":
        return []
    chosen: list[str] = []

    def _run():
        import clr

        clr.AddReference("System.Windows.Forms")
        from System.Windows.Forms import DialogResult, OpenFileDialog, SaveFileDialog

        if save:
            dlg = SaveFileDialog()
            dlg.Title = title
            dlg.Filter = file_filter
            if default_name:
                dlg.FileName = default_name
            if dlg.ShowDialog() == DialogResult.OK and dlg.FileName:
                chosen.append(str(dlg.FileName))
        else:
            dlg = OpenFileDialog()
            dlg.Title = title
            dlg.Filter = file_filter
            dlg.Multiselect = bool(multiselect)
            dlg.CheckFileExists = True
            if dlg.ShowDialog() == DialogResult.OK:
                if multiselect and dlg.FileNames:
                    chosen.extend(str(x) for x in dlg.FileNames)
                elif dlg.FileName:
                    chosen.append(str(dlg.FileName))

    _run_on_sta(_run)
    return chosen


def _pick_folder_dialog(description: str) -> str:
    if sys.platform != "win32":
        return ""
    chosen = [""]

    def _run():
        import clr

        clr.AddReference("System.Windows.Forms")
        from System.Windows.Forms import DialogResult, FolderBrowserDialog

        dlg = FolderBrowserDialog()
        dlg.Description = description
        dlg.UseDescriptionForTitle = True
        if dlg.ShowDialog() == DialogResult.OK and dlg.SelectedPath:
            chosen[0] = str(dlg.SelectedPath)

    _run_on_sta(_run)
    return chosen[0]


def _open_in_explorer(target_path: Path) -> None:
    if sys.platform == "win32":
        try:
            subprocess.Popen(["explorer.exe", str(target_path)], close_fds=True)
            return
        except Exception:
            pass
    try:
        os.startfile(str(target_path))  # type: ignore[attr-defined]
    except Exception:
        pass


def _queue_auto_rt_probe(api, matched_ids: list[int] | None) -> None:
    if not matched_ids:
        return
    ids = list(dict.fromkeys(int(i) for i in matched_ids if int(i) > 0))
    if not ids:
        return
    settings = api.db.get_app_settings_dto()
    if not settings.get("autoCheckGcpOnWarmup") and len(ids) > 5:
        return

    def _worker():
        for i, aid in enumerate(ids):
            if i > 0:
                time.sleep(random.uniform(0.9, 1.7))
            try:
                api.gcp.inspect_account_gcp(aid, auto_triggered=True)
            except Exception:
                pass

    threading.Thread(target=_worker, name="kv-queue-rt-probe", daemon=True).start()


def _sync_settings_json_from_dto(api, dto: dict[str, Any]) -> None:
    """Keep KeyVault ``settings.json`` synchronized with SQLite ``app_meta`` changes."""
    try:
        payload = {
            "totp_offset_seconds": int(dto.get("totpOffsetSeconds") or 0),
            "preferred_browser": str(dto.get("preferredBrowser") or "auto"),
            "custom_browser_path": str(dto.get("customBrowserPath") or ""),
            "camoufox_path": str(dto.get("camoufoxPath") or ""),
            "default_start_url": str(dto.get("defaultStartUrl") or "https://myaccount.google.com/"),
            "default_browser_lang": str(dto.get("defaultBrowserLang") or "match_region"),
            "url_interception_enabled": bool(dto.get("urlInterceptionEnabled", False)),
            "enable_google_qr_sms_helper": bool(dto.get("enableGoogleQrSmsHelper", False)),
            "google_proxy_enabled": bool(dto.get("googleProxyEnabled", False)),
            "auto_probe_geo_on_launch": bool(dto.get("autoProbeGeoOnLaunch", True)),
        }
        api.save_settings(payload, _sync_to_db=False)
    except Exception:
        pass


def dispatch_google_rpc(api, action: str, params: dict[str, Any] | None = None) -> Any:
    """Execute one Google Workbench RPC call and return its raw result payload."""
    p = params if isinstance(params, dict) else {}
    db = api.db

    if action == "copyToClipboard":
        text = str(p.get("text") or "")
        copied = _sync_clipboard_set(text) if text else True
        return {"copied": bool(copied)}

    if action == "openDataFolder":
        _open_in_explorer(api.data_dir)
        return {"opened": True}

    if action == "openExternalUrl":
        url = str(p.get("url") or "").strip()
        if url.lower().startswith(("https://", "http://")):
            try:
                webbrowser.open(url)
                return {"opened": True}
            except Exception as exc:
                return {"opened": False, "error": str(exc)}
        return {"opened": False, "error": "无效的 URL"}

    if action == "getClipboardText":
        return {"text": _sync_clipboard_get().strip()}

    if action == "pickBrowserExecutable":
        files = _pick_file_dialog(
            title="选择浏览器内核可执行文件 (chrome.exe / msedge.exe / camoufox.exe)",
            file_filter="浏览器可执行文件 (*.exe)|*.exe|所有文件 (*.*)|*.*",
        )
        return {"canceled": not files, "path": files[0] if files else ""}

    if action == "pickCamoufoxExecutable":
        files = _pick_file_dialog(
            title="选择 Camoufox 指纹内核可执行文件 (camoufox.exe)",
            file_filter="Camoufox 内核 (camoufox.exe)|camoufox.exe|可执行文件 (*.exe)|*.exe|所有文件 (*.*)|*.*",
        )
        return {"canceled": not files, "path": files[0] if files else ""}

    if action == "detectBrowserKernels":
        cur = db.get_app_settings_dto()
        has_custom = "customBrowserPath" in p and p.get("customBrowserPath") is not None
        has_camo = "camoufoxPath" in p and p.get("camoufoxPath") is not None
        eff_custom = str(p.get("customBrowserPath") or "") if has_custom else str(cur.get("customBrowserPath") or "")
        eff_camo = str(p.get("camoufoxPath") or "") if has_camo else str(cur.get("camoufoxPath") or "")
        paths = detect_all_browser_paths(api.data_dir, eff_custom, eff_camo)
        kernel_status = build_browser_kernel_status(paths, eff_custom, eff_camo)
        settings_dto = dict(cur)
        settings_dto["detectedChromePath"] = paths.get("chrome", "")
        settings_dto["detectedEdgePath"] = paths.get("edge", "")
        settings_dto["detectedCamoufoxPath"] = paths.get("camoufox", "")
        settings_dto["detectedFpChromiumPath"] = paths.get("fp_chromium", "")
        settings_dto["kernelStatus"] = kernel_status
        return {"paths": paths, "kernelStatus": kernel_status, "settings": settings_dto}

    if action == "openKernelFolder":
        kernel_key = str(p.get("kernel") or "").strip().lower()
        if kernel_key in ("camoufox",):
            cur = db.get_app_settings_dto()
            detected = detect_camoufox_path(cur.get("camoufoxPath"), api.data_dir)
            target = Path(detected).parent if detected else (api.data_dir / "kernels" / "camoufox")
        elif kernel_key in ("fp_chromium", "fp-chromium"):
            cur = db.get_app_settings_dto()
            detected = detect_fingerprint_chromium_path(cur.get("customBrowserPath"), api.data_dir)
            target = Path(detected).parent if detected else (api.data_dir / "kernels" / "fp-chromium")
        else:
            target = api.data_dir / "kernels"
        target.mkdir(parents=True, exist_ok=True)
        _open_in_explorer(target)
        return {"opened": True, "path": str(target)}

    if action == "autoDeployCamoufoxKernel":
        cur = db.get_app_settings_dto()
        force = bool(p.get("force", False))
        existing = "" if force else detect_camoufox_path(cur.get("camoufoxPath"), api.data_dir)
        already_installed = bool(existing)
        exe_path = existing or download_and_deploy_camoufox(
            api.data_dir,
            cur.get("camoufoxPath"),
            force=force,
        )
        updated = db.save_browser_and_oauth_settings_dto(
            cur.get("preferredBrowser") or "auto",
            cur.get("customBrowserPath") or "",
            cur.get("defaultStartUrl") or "https://myaccount.google.com/",
            cur.get("defaultBrowserLang") or "match_region",
            cur.get("oauthClientId") or "",
            cur.get("oauthClientSecret") or "",
            cur.get("oauthScopes") or "openid email profile",
            bool(cur.get("autoCheckGcpOnWarmup", False)),
            camoufox_path=exe_path,
        )
        _sync_settings_json_from_dto(api, updated)
        return {
            "deployed": True,
            "alreadyInstalled": already_installed,
            "path": exe_path,
            "settings": updated,
        }

    if action == "autoDeployFpChromiumKernel":
        cur = db.get_app_settings_dto()
        force = bool(p.get("force", False))
        existing = "" if force else detect_fingerprint_chromium_path(cur.get("customBrowserPath"), api.data_dir)
        already_installed = bool(existing)
        exe_path = existing or download_and_deploy_fp_chromium(
            api.data_dir,
            cur.get("customBrowserPath"),
            force=force,
        )
        updated = db.get_app_settings_dto()
        _sync_settings_json_from_dto(api, updated)
        return {
            "deployed": True,
            "alreadyInstalled": already_installed,
            "path": exe_path,
            "settings": updated,
        }

    if action == "openProfileFolder":
        aid = int(p.get("accountId") or 0)
        pdir = api.data_dir / "browsers" / f"acc_{aid}"
        cam_dir = get_camoufox_profile_directory(api.data_dir, aid)
        acc = db.get_account_dto(aid) if aid > 0 else None
        settings_dto = db.get_app_settings_dto()
        eff_engine = (
            resolve_effective_engine(acc, settings_dto, (acc or {}).get("fingerprint") or {})
            if acc
            else "auto"
        )
        target_dir = (
            cam_dir
            if (
                _camoufox_profile_has_active_lock(cam_dir)
                or (
                    not _profile_has_active_lock(pdir)
                    and (eff_engine == "camoufox" or (cam_dir.exists() and not pdir.exists()))
                )
            )
            else pdir
        )
        target_dir.mkdir(parents=True, exist_ok=True)
        _open_in_explorer(target_dir)
        return {"opened": True, "path": str(target_dir)}

    if action == "launchAccountBrowser":
        aid = int(p.get("accountId") or 0)
        target_url = str(p.get("targetUrl") or "").strip()
        use_clip = bool(p.get("useClipboardUrl", False))
        force_legacy = bool(p.get("forceExternalLegacy", False))
        if use_clip:
            clip = _sync_clipboard_get().strip()
            if not clip or not clip.lower().startswith(("https://", "http://")):
                return {
                    "launched": False,
                    "needsUrlInput": True,
                    "clipboardPreview": (clip[:80] + "...") if len(clip) > 80 else clip,
                }
            target_url = clip

        api.gcp.cancel_active_inspection(aid)
        acc = db.get_account_dto(aid)
        if acc is None:
            raise ValueError("找不到指定的账号记录。")
        settings_dto = db.get_app_settings_dto()
        is_google = not acc.get("platform") or str(acc.get("platform")).lower() == "google"
        should_gcp = bool(settings_dto.get("autoCheckGcpOnWarmup")) and is_google
        pdir = api.data_dir / "browsers" / f"acc_{aid}"
        if should_gcp:
            api.gcp.arm_warmup_session(aid)

        res = api.launch_browser(
            aid,
            target_url=target_url,
            pure_native=True,
            force_external_legacy=force_legacy,
        )
        if not res.get("ok"):
            raise RuntimeError(res.get("error") or "启动浏览器失败。")
        updated_dto = db.get_account_dto(aid)
        resolved_acct_type = str(acc.get("accountType") or acc.get("platform") or "Google")
        launch_info = {
            "accountId": aid,
            "email": acc.get("email") or "",
            "browserExe": res.get("exe_path") or res.get("browser_exe") or "",
            "engineUsed": res.get("kernel_engine") or res.get("engine") or res.get("engine_used") or "chrome",
            "fingerprintSummary": res.get("fp_summary") or res.get("fingerprint_summary") or "",
            "profileDir": str(res.get("profile_dir") or pdir),
            "targetUrl": target_url or get_target_url(resolved_acct_type, settings=api._ensure_settings()),
            "proxyUsed": res.get("runtime_proxy") or "直连本机网络",
            "updatedAccount": updated_dto,
        }
        api._emit_google_event("accountUpdated", updated_dto)
        return {
            "launched": True,
            "needsUrlInput": False,
            "realtimeGcpSync": should_gcp,
            "hasLegacyChromeCookies": (pdir / "Default" / "Network" / "Cookies").is_file()
            or (pdir / "Default" / "Cookies").is_file(),
            "launchInfo": launch_info,
        }

    if action == "launchVerifyAccount":
        aid = int(p.get("accountId") or 0)
        api.gcp.cancel_active_inspection(aid)
        probe = api.gcp.probe_live_validation_challenge(aid)
        target_url = str(probe.get("targetUrl") or "").strip()
        launched = False
        if target_url:
            settings_dto = db.get_app_settings_dto()
            acc = db.get_account_dto(aid) or {}
            is_google = not acc.get("platform") or str(acc.get("platform")).lower() == "google"
            should_gcp = bool(settings_dto.get("autoCheckGcpOnWarmup")) and is_google
            if should_gcp:
                api.gcp.arm_warmup_session(aid)
            launch_res = api.launch_browser(aid, target_url=target_url, pure_native=True)
            if launch_res.get("ok"):
                updated_dto = db.get_account_dto(aid)
                probe["updatedAccount"] = updated_dto
                if updated_dto:
                    api._emit_google_event("accountUpdated", updated_dto)
                launched = True
        return {
            "launched": launched,
            "status": probe.get("status") or "",
            "targetUrl": target_url,
            "message": probe.get("message") or "",
            "updatedAccount": probe.get("updatedAccount"),
        }

    if action == "startBuiltInOAuth":
        aid = int(p.get("accountId") or 0)
        api.gcp.cancel_active_inspection(aid)
        res = start_built_in_oauth(
            db,
            p,
            on_status_event=lambda payload: api._emit_google_event("oauthAutoStatus", payload),
            gcp_coordinator=api.gcp,
            launch_browser_fn=lambda aid_val, url_val: api.launch_browser(
                aid_val, target_url=url_val, pure_native=True
            ),
        )
        if res.get("updatedAccount"):
            api._emit_google_event("accountUpdated", res["updatedAccount"])
        return res

    if action == "cancelBuiltInOAuth":
        aid = int(p.get("accountId") or 0) or None
        cnt = cancel_active_oauth(account_id=aid, reason="已手动中断 OAuth 授权。")
        return {"canceled": True, "count": cnt}

    if action == "fetchAccountRegion":
        aid = int(p.get("accountId") or 0)
        preempt = bool(p.get("preemptOtherSessions", True))
        res = fetch_account_region(
            db,
            aid,
            preempt_other=preempt,
            on_status_event=lambda payload: api._emit_google_event("regionAutoStatus", payload),
        )
        if res.get("updatedAccount"):
            api._emit_google_event("accountUpdated", res["updatedAccount"])
        return res

    if action == "cancelFetchAccountRegion":
        aid = int(p.get("accountId") or 0) or None
        cnt = cancel_active_region_fetch(account_id=aid, reason="已手动中断地区获取。")
        return {"canceled": True, "count": cnt}

    if action == "inspectAccountGcp":
        return api.gcp.inspect_account_gcp(int(p.get("accountId") or 0), auto_triggered=False)

    if action == "batchInspectGcp":
        ids = [int(i) for i in (p.get("accountIds") or [])]
        return api.gcp.batch_inspect_gcp(ids)

    if action == "inspectAllEligibleGcp":
        return api.gcp.inspect_all_eligible_gcp()

    if action == "inspectOpenAiAccount":
        return api.gcp.inspect_openai_account(int(p.get("accountId") or 0))

    if action == "saveTextToFile":
        default_name = str(p.get("defaultFileName") or "accounts_export.txt")
        filt = str(
            p.get("filter")
            or "文本文件 (*.txt)|*.txt|CSV 表格 (*.csv)|*.csv|JSON 文件 (*.json)|*.json|所有文件 (*.*)|*.*"
        )
        content = str(p.get("content") or "")
        chosen = _pick_file_dialog(title="选择导出保存位置", file_filter=filt, save=True, default_name=default_name)
        if not chosen:
            return {"saved": False, "filePath": ""}
        out_path = Path(chosen[0])
        encoding = "utf-8-sig" if out_path.suffix.lower() == ".csv" else "utf-8"
        out_path.write_text(content, encoding=encoding)
        return {"saved": True, "filePath": str(out_path)}

    if action == "pickAndPreviewImportArchive":
        default_platform = str(p.get("defaultPlatform") or "auto")
        chosen = _pick_file_dialog(
            title="选择提取压缩包 (.zip)、JSON 文件或账号文本",
            file_filter="账号压缩包 / JSON / 文本 (*.zip;*.json;*.txt;*.csv)|*.zip;*.json;*.txt;*.csv|ZIP 压缩包 (*.zip)|*.zip|JSON 文件 (*.json)|*.json|所有文件 (*.*)|*.*",
            multiselect=True,
        )
        if not chosen:
            return {"canceled": True}
        payloads = [(Path(f).name, Path(f).read_bytes()) for f in chosen]
        return {"canceled": False, "result": db.preview_import_archive_files_dto(payloads, default_platform)}

    if action == "previewImportArchiveFiles":
        default_platform = str(p.get("defaultPlatform") or "auto")
        payloads: list[tuple[str, bytes]] = []
        for f in p.get("files") or []:
            b64 = str((f or {}).get("base64Content") or "")
            if not b64.strip():
                continue
            if "," in b64:
                b64 = b64.split(",", 1)[1]
            payloads.append((str((f or {}).get("fileName") or "upload.bin"), base64.b64decode(b64)))
        return db.preview_import_archive_files_dto(payloads, default_platform)

    if action == "pickAndImportRtJsonFiles":
        chosen = _pick_file_dialog(
            title="选择一个或多个反重力 RT JSON 文件或提取压缩包 (.zip)",
            file_filter="JSON 或 提取压缩包 (*.json;*.zip)|*.json;*.zip|JSON 文件 (*.json)|*.json|ZIP 压缩包 (*.zip)|*.zip|所有文件 (*.*)|*.*",
            multiselect=True,
        )
        if not chosen:
            return {"canceled": True}
        raw_files = [(Path(f).name, Path(f).read_bytes()) for f in chosen]
        items = extract_rt_json_items_from_files(raw_files)
        import_res = db.import_rt_json_batch_dto(items)
        _queue_auto_rt_probe(api, import_res.get("matchedAccountIds"))
        return {"canceled": False, "result": import_res}

    if action == "syncFromLocalAntigravityTools":
        pick_folder = bool(p.get("pickFolder", False))
        chosen_paths: list[Path] | None = None
        if pick_folder:
            folder = _pick_folder_dialog("请选择反重力工具存放账号 JSON 的目录")
            if not folder:
                return {"canceled": True}
            chosen_paths = [Path(folder)]
        sync_res = sync_from_local_antigravity_tools(db, chosen_paths)
        if not pick_folder and not sync_res.get("matchedAccountIds") and not sync_res.get("unmatchedCount"):
            # Mirror C#: if nothing found at default locations, ask user to pick a directory.
            folder = _pick_folder_dialog("未在默认路径发现反重力账号数据，请选择存放账号 JSON 的目录")
            if not folder:
                return {"canceled": True}
            sync_res = sync_from_local_antigravity_tools(db, [Path(folder)])
        matched = [int(mid) for mid in (sync_res.get("matchedAccountIds") or []) if int(mid) > 0]
        if matched:
            _queue_auto_rt_probe(api, matched)
            for mid in matched:
                acc_dto = db.get_account_dto(mid)
                if acc_dto:
                    api._emit_google_event("accountUpdated", acc_dto)
        return {"canceled": False, "result": sync_res}

    if action == "exportRtJsonFiles":
        ids = [int(i) for i in (p.get("accountIds") or [])]
        mode = str(p.get("mode") or "merged")
        is_dir = mode in ("individual", "agy_individual")
        if is_dir:
            dest = _pick_folder_dialog(
                "选择导出 agy / Magpie 导入用 JSON 文件的目标文件夹"
                if mode == "agy_individual"
                else "选择导出独立 RT JSON 文件的目标文件夹"
            )
            if not dest:
                return {"saved": False, "count": 0, "path": ""}
        else:
            ts = datetime.now().strftime("%Y%m%d_%H%M")
            def_name = f"agy_magpie_rt_{ts}.json" if mode == "agy_merged" else f"antigravity_rt_{ts}.json"
            picked = _pick_file_dialog(
                title="导出合并的 RT JSON 数组文件",
                file_filter="JSON 文件 (*.json)|*.json",
                save=True,
                default_name=def_name,
            )
            if not picked:
                return {"saved": False, "count": 0, "path": ""}
            dest = picked[0]
        return export_rt_json_files_to_dir(db, ids, mode, dest)

    if action == "exportPortableBackupFile":
        pwd = str(p.get("password") or "")
        enc_content = db.export_portable_backup_dto(pwd)
        ts = datetime.now().strftime("%Y%m%d_%H%M")
        picked = _pick_file_dialog(
            title="保存跨电脑加密备份包",
            file_filter="跨电脑加密备份包 (*.agbak)|*.agbak",
            save=True,
            default_name=f"accounts_portable_{ts}.agbak",
        )
        if not picked:
            return {"saved": False, "filePath": ""}
        Path(picked[0]).write_text(enc_content, encoding="utf-8")
        return {"saved": True, "filePath": picked[0]}

    if action == "importPortableBackupFile":
        pwd = str(p.get("password") or "")
        strategy = str(p.get("duplicateStrategy") or "skip")
        raw_content = str(p.get("rawPackageContent") or "").strip()
        if raw_content:
            res = db.import_portable_backup_dto(raw_content, pwd, strategy)
            return {"canceled": False, "result": res}
        picked = _pick_file_dialog(
            title="选择要恢复的跨电脑加密备份包 (.agbak)",
            file_filter="跨电脑加密备份包 (*.agbak)|*.agbak|所有文件 (*.*)|*.*",
        )
        if not picked:
            return {"canceled": True}
        content = Path(picked[0]).read_text(encoding="utf-8")
        res = db.import_portable_backup_dto(content, pwd, strategy)
        return {"canceled": False, "result": res}

    if action == "injectRtIntoAntigravity":
        return api.gcp.inject_rt_into_antigravity(int(p.get("accountId") or 0))

    if action == "getAppState":
        settings_dto = db.get_app_settings_dto()
        accounts = db.get_all_account_dtos() if settings_dto.get("isUnlocked") else []
        _, _, rem, _ = get_current_and_next_code(None, int(settings_dto.get("totpOffsetSeconds") or 0))
        return {
            "settings": settings_dto,
            "accounts": accounts,
            "totpRemainingSeconds": rem,
        }

    if action == "unlockMasterPassword":
        ok = db.unlock_master_password_dto(str(p.get("password") or ""))
        settings_dto = db.get_app_settings_dto()
        accounts = db.get_all_account_dtos() if ok else []
        _, _, rem, _ = get_current_and_next_code(None, int(settings_dto.get("totpOffsetSeconds") or 0))
        return {
            "unlocked": ok,
            "settings": settings_dto,
            "accounts": accounts,
            "totpRemainingSeconds": rem,
        }

    if action == "setMasterPassword":
        db.set_master_password_dto(str(p.get("newPassword") or ""), p.get("currentPassword"))
        return {"settings": db.get_app_settings_dto()}

    if action == "disableMasterPassword":
        db.disable_master_password_dto(str(p.get("currentPassword") or ""))
        return {"settings": db.get_app_settings_dto()}

    if action == "savePreferences":
        updated = db.save_preferences_dto(
            int(p.get("totpOffsetSeconds") or 0),
            str(p.get("defaultExportTemplate") or DEFAULT_EXPORT_TEMPLATE),
            bool(p.get("smartTotpCopy", True)),
            bool(p.get("maskSensitiveFields", True)),
            bool(p.get("maskEmailAccount", False)),
        )
        _sync_settings_json_from_dto(api, updated)
        return updated

    if action == "saveBrowserSettings":
        enable_qr = bool(p["enableGoogleQrSmsHelper"]) if "enableGoogleQrSmsHelper" in p else None
        google_proxy = bool(p["googleProxyEnabled"]) if "googleProxyEnabled" in p else None
        auto_geo = bool(p["autoProbeGeoOnLaunch"]) if "autoProbeGeoOnLaunch" in p else None
        camo_path = str(p["camoufoxPath"]) if "camoufoxPath" in p and p["camoufoxPath"] is not None else None
        updated = db.save_browser_and_oauth_settings_dto(
            str(p.get("preferredBrowser") or "auto"),
            str(p.get("customBrowserPath") or ""),
            str(p.get("defaultStartUrl") or "https://myaccount.google.com/"),
            str(p.get("defaultBrowserLang") or "match_region"),
            str(p.get("oauthClientId") or ""),
            str(p.get("oauthClientSecret") or ""),
            str(p.get("oauthScopes") or "openid email profile"),
            bool(p.get("autoCheckGcpOnWarmup", False)),
            camoufox_path=camo_path,
            enable_google_qr_sms_helper=enable_qr,
            google_proxy_enabled=google_proxy,
            auto_probe_geo_on_launch=auto_geo,
        )
        _sync_settings_json_from_dto(api, updated)
        return updated

    if action == "toggleGoogleQrSmsHelper":
        target = bool(p.get("enable", False))
        db.set_google_qr_sms_helper_enabled(target)
        ext_dir = ensure_qr_extension_extracted(api.data_dir)
        settings_dto = db.get_app_settings_dto()
        _sync_settings_json_from_dto(api, settings_dto)
        fp_path = detect_fingerprint_chromium_path(settings_dto.get("customBrowserPath"), api.data_dir)
        return {
            "success": True,
            "enabled": target,
            "extensionDir": ext_dir,
            "fpChromiumReady": bool(fp_path),
        }

    if action == "openGoogleQrSmsHelperFolder":
        ext_dir = ensure_qr_extension_extracted(api.data_dir)
        _open_in_explorer(Path(ext_dir))
        return {"opened": True, "path": ext_dir}

    if action == "getUrlInterceptionStatus":
        return {"enabled": is_windows_url_interception_enabled()}

    if action == "toggleUrlInterception":
        target = bool(p.get("enable", not is_windows_url_interception_enabled()))
        res = api.toggle_url_interception(target)
        db.set_url_interception_user_preference(bool(res.get("enabled")))
        return {"success": bool(res.get("ok")), "enabled": bool(res.get("enabled"))}

    if action == "getProfileStats":
        aid = int(p.get("accountId") or 0)
        return get_profile_stats(
            api.data_dir,
            aid,
            is_running_fn=is_profile_running,
        )

    if action == "regenerateFingerprint":
        aid = int(p.get("accountId") or 0)
        updated = db.regenerate_account_fingerprint_dto(aid)
        api._notify_hud_account(db.get_account(aid))
        api._emit_google_event("accountUpdated", updated)
        return updated

    if action == "saveAccountFingerprint":
        aid = int(p.get("accountId") or 0)
        fp = p.get("fingerprint")
        if not isinstance(fp, dict):
            raise ValueError("指纹配置参数格式无效。")
        gproxy = bool(p["googleProxyEnabled"]) if "googleProxyEnabled" in p and p["googleProxyEnabled"] is not None else None
        updated = db.save_account_fingerprint_and_env_dto(
            aid, fp, p.get("browserProxy"), p.get("browserLang"), google_proxy_enabled=gproxy
        )
        api._notify_hud_account(db.get_account(aid))
        api._emit_google_event("accountUpdated", updated)
        return updated

    if action == "setAccountGoogleProxy":
        aid = int(p.get("accountId") or 0)
        enabled = bool(p.get("enabled", False))
        acc_dto = db.get_account_dto(aid)
        if not acc_dto:
            raise ValueError("找不到指定的账号记录。")
        b_proxy = str(p["browserProxy"]) if "browserProxy" in p and p["browserProxy"] is not None else None
        updated = db.save_account_fingerprint_and_env_dto(
            aid,
            acc_dto.get("fingerprint") or {},
            b_proxy,
            None,
            google_proxy_enabled=enabled,
        )
        api._notify_hud_account(db.get_account(aid))
        api._emit_google_event("accountUpdated", updated)
        return updated

    if action == "batchRegenerateFingerprints":
        ids = [int(i) for i in (p.get("ids") or [])]
        cnt = db.batch_regenerate_fingerprints_dto(ids)
        return {"updatedCount": cnt, "accounts": db.get_all_account_dtos()}

    if action == "getGpuPresets":
        return GPU_CATALOG

    if action == "clearProfileCache":
        aid = int(p.get("accountId") or 0)
        clear_profile_cache(api.data_dir, aid, is_running_fn=is_profile_running)
        updated = db.get_account_dto(aid)
        return {"cleared": True, "account": updated}

    if action == "resetRejectedLoginSession":
        aid = int(p.get("accountId") or 0)
        reset_rejected_login_session(api.data_dir, aid)
        return {"reset": True, "account": db.get_account_dto(aid)}

    if action == "getAccounts":
        return db.get_all_account_dtos()

    if action == "getLiveTotp":
        return db.get_live_totp_batch_dto()

    if action == "previewTotp":
        sec = str(p.get("secret") or "")
        settings_dto = db.get_app_settings_dto()
        norm = normalize_secret(sec)
        cur, nxt, rem, _ = get_current_and_next_code(
            sec, int(settings_dto.get("totpOffsetSeconds") or 0)
        )
        valid = bool(cur)
        return {
            "normalizedSecret": norm,
            "isValid": valid,
            "currentTotp": cur,
            "nextTotp": nxt,
            "remainingSeconds": rem,
            "errorMessage": ""
            if valid
            else ("请输入 2FA 密钥" if not sec.strip() else "无效的 Base32 2FA 密钥"),
        }

    if action == "parseBackupCodes":
        parsed = BackupCodesService.parse_backup_codes(str(p.get("rawText") or ""))
        return {
            "count": len(parsed.codes),
            "codes": parsed.codes,
            "formatted": parsed.formatted,
            "detectedEmail": parsed.detected_email,
        }

    if action == "importBackupCodesFromDownloads":
        from datetime import timedelta, timezone

        aid = int(p.get("accountId") or 0)
        save_flag = bool(p.get("save", False))
        acc = db.get_account_dto(aid) if aid > 0 else None
        pdir = (api.data_dir / "browsers" / f"acc_{aid}") if acc else None
        dirs = BackupCodesService.get_candidate_download_directories(pdir)
        match = BackupCodesService.scan_recent_backup_code_files(
            dirs,
            datetime.now(timezone.utc) - timedelta(days=7),
            acc.get("email") if acc else None,
        )
        if match is None:
            return {"found": False, "fileName": "", "codes": [], "formatted": "", "count": 0, "account": None}
        updated = None
        if save_flag and acc is not None:
            updated = db.quick_update_credentials_dto(
                {
                    "id": aid,
                    "backupCodes": match.parsed.formatted,
                    "changeNote": f"导入下载安全码({match.file_name})",
                }
            )
            api._notify_hud_account(db.get_account(aid))
            api._emit_google_event("accountUpdated", updated)
        return {
            "found": True,
            "fileName": match.file_name,
            "codes": match.parsed.codes,
            "formatted": match.parsed.formatted,
            "count": len(match.parsed.codes),
            "account": updated,
        }

    if action == "quickUpdateCredentials":
        updated = db.quick_update_credentials_dto(p)
        if updated:
            api._notify_hud_account(db.get_account(int(updated["id"])))
            api._emit_google_event("accountUpdated", updated)
        return updated

    if action == "saveAccount":
        dto = p.get("account")
        if not isinstance(dto, dict):
            raise ValueError("账号数据格式无效。")
        note = str(p.get("changeNote") or "")
        prev = db.get_account_dto(int(dto.get("id") or 0)) if int(dto.get("id") or 0) > 0 else None
        saved = db.save_account_dto(dto, note)
        api._notify_hud_account(db.get_account(int(saved["id"])))
        api._emit_google_event("accountUpdated", saved)
        is_google = not saved.get("platform") or str(saved.get("platform")).lower() == "google"
        rt_changed = is_google and (
            (saved.get("rtJson") and saved.get("rtJson") != (prev or {}).get("rtJson", ""))
            or (saved.get("rtToken") and saved.get("rtToken") != (prev or {}).get("rtToken", ""))
        )
        if rt_changed:
            sid = int(saved["id"])
            threading.Thread(
                target=lambda: api.gcp.inspect_account_gcp(sid, auto_triggered=True),
                daemon=True,
            ).start()
        return saved

    if action == "deleteAccounts":
        ids = [int(i) for i in (p.get("ids") or [])]
        return {"deletedCount": db.delete_accounts_dto(ids)}

    if action == "getCredentialHistory":
        return db.get_credential_history_dtos(int(p.get("accountId") or 0))

    if action == "quickUpdateSecurity":
        aid = int(p.get("id") or 0)
        updated = db.quick_update_security_dto(
            aid,
            str(p.get("securityStatus") or "secured"),
            bool(p.get("secPwdChanged", False)),
            bool(p.get("secRecoveryChanged", False)),
            bool(p.get("sec2faReset", False)),
            bool(p.get("secDevicesCleared", False)),
        )
        if updated:
            api._notify_hud_account(db.get_account(int(updated["id"])))
            api._emit_google_event("accountUpdated", updated)
        return updated

    if action == "quickUpdateAccountStatus":
        aid = int(p.get("id") or 0)
        updated = db.quick_update_account_status_dto(
            aid,
            str(p.get("accountStatus") or "normal"),
            p.get("gameTags"),
            p.get("issueNotes"),
        )
        if str(p.get("accountStatus") or "").lower() == "risk":
            try:
                reset_rejected_login_session(api.data_dir, aid)
            except Exception:
                pass
        if updated:
            api._notify_hud_account(db.get_account(aid))
            api._emit_google_event("accountUpdated", updated)
        return updated

    if action == "resetAccountWarmingTime":
        aid = int(p.get("id") or p.get("accountId") or 0)
        updated = db.reset_account_warming_time_dto(aid)
        try:
            reset_rejected_login_session(api.data_dir, aid)
        except Exception:
            pass
        if updated:
            api._notify_hud_account(db.get_account(aid))
            api._emit_google_event("accountUpdated", updated)
        return updated

    if action == "quickUpdateAccountMeta":
        updated = db.quick_update_account_meta_dto(p)
        if updated:
            api._notify_hud_account(db.get_account(int(updated["id"])))
            api._emit_google_event("accountUpdated", updated)
        return updated

    if action == "batchUpdateFields":
        ids = [int(i) for i in (p.get("ids") or [])]
        cnt = db.batch_update_fields_dto(p)
        grp = str(p.get("groupName") or "").strip().lower()
        if str(p.get("accountStatus") or "").lower() == "risk" or grp in ("扫码养号", "scan_qr"):
            for aid in ids:
                try:
                    reset_rejected_login_session(api.data_dir, aid)
                except Exception:
                    pass
        return {"updatedCount": cnt}

    if action == "batchUpdateAdvanced":
        cnt = db.batch_update_advanced_dto(p)
        grp = str(p.get("groupName") or "").strip().lower()
        if (p.get("updateAccountStatus") and str(p.get("accountStatus") or "").lower() == "risk") or (
            p.get("updateGroupName") and grp in ("扫码养号", "scan_qr")
        ):
            for aid in p.get("ids") or []:
                try:
                    reset_rejected_login_session(api.data_dir, int(aid))
                except Exception:
                    pass
        return {"updatedCount": cnt, "accounts": db.get_all_account_dtos()}

    if action == "saveCustomGroups":
        return {"customGroups": db.save_custom_groups_dto(p.get("groups") or [])}

    if action == "renameAccountGroup":
        grps = db.rename_account_group_dto(
            str(p.get("oldName") or ""),
            str(p.get("newName") or ""),
            p.get("color"),
        )
        return {"customGroups": grps, "accounts": db.get_all_account_dtos()}

    if action == "deleteAccountGroup":
        grps = db.delete_account_group_dto(str(p.get("groupName") or ""))
        return {"customGroups": grps, "accounts": db.get_all_account_dtos()}

    if action == "saveCustomSubscriptions":
        return {"customSubscriptions": db.save_custom_subscriptions_dto(p.get("subscriptions") or [])}

    if action == "deleteCustomSubscription":
        subs = db.delete_custom_subscription_dto(
            str(p.get("key") or ""),
            bool(p.get("clearAccounts", False)),
        )
        return {"customSubscriptions": subs, "accounts": db.get_all_account_dtos()}

    if action == "inspectOpenAiCredential":
        return inspect_openai_credential(
            str(p.get("rawTokenOrJson") or ""), str(p.get("rawApiKey") or "")
        ).to_dto()

    if action == "previewImport":
        return db.preview_import_dto(
            str(p.get("rawText") or ""), str(p.get("defaultPlatform") or "auto")
        )

    if action == "refreshImportPreviewItems":
        return db.refresh_import_preview_items_dto(
            p.get("items") or [], str(p.get("defaultPlatform") or "auto")
        )

    if action == "importBatch":
        res = db.import_batch_dto(p)
        _queue_auto_rt_probe(api, res.get("rtAttachedAccountIds"))
        return res

    if action == "inspectRtJson":
        return inspect_rt_json(str(p.get("rawJson") or "")).to_dto()

    if action == "importRtJsonText":
        raw_content = str(p.get("rawContent") or "")
        res = db.import_rt_json_batch_dto([{"fileName": "粘贴内容", "rawContent": raw_content}])
        _queue_auto_rt_probe(api, res.get("matchedAccountIds"))
        return res

    if action == "executeQuickSale":
        res = db.execute_quick_sale_dto(p)
        if res.get("updatedAccount"):
            api._emit_google_event("accountUpdated", res["updatedAccount"])
        return res

    if action == "listBackups":
        return db.list_backups_dto()

    if action == "createManualBackup":
        label = str(p.get("label") or "手动快照")
        info = db.create_rolling_backup(reason=label, min_interval_minutes=0)
        if isinstance(info, dict) and info.get("path"):
            fp = Path(str(info["path"]))
            return {
                "fileName": fp.name,
                "fullPath": str(fp),
                "sizeBytes": fp.stat().st_size if fp.exists() else 0,
                "createdAt": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            }
        backups = db.list_backups_dto()
        return backups[0] if backups else {}

    if action == "restoreLocalBackup":
        full_path = str(p.get("fullPath") or "")
        if not full_path:
            raise ValueError("备份文件路径为空。")
        fname = Path(full_path).name
        db.restore_backup(fname)
        settings_dto = db.get_app_settings_dto()
        accounts = db.get_all_account_dtos() if settings_dto.get("isUnlocked") else []
        return {"settings": settings_dto, "accounts": accounts}

    if action == "getProxyNodesBridge":
        return api.get_proxy_nodes("Google")

    if action == "testProxyNodeBridge":
        return api.verify_proxy_node(
            str(p.get("proxyNode") or ""),
            account_id=int(p.get("accountId") or 0) or None,
        )

    if action == "allocateGoogleNode":
        aid = int(p.get("accountId") or 0)
        return {"ok": True, "node": api.allocate_node_for_domain_email(aid)}

    raise ValueError(f"未知的接口调用: {action}")


def detect_all_browser_paths(data_dir: Path, custom_browser: str = "", camoufox_path: str = "") -> dict[str, str]:
    """Return detected Chrome/Edge/Camoufox/FP-Chromium executable paths for app settings."""
    return {
        "chrome": detect_chrome_path() or "",
        "edge": detect_edge_path() or "",
        "camoufox": detect_camoufox_path(camoufox_path, data_dir) or "",
        "fp_chromium": detect_fingerprint_chromium_path(custom_browser, data_dir) or "",
    }


__all__ = ["dispatch_google_rpc", "detect_all_browser_paths"]
