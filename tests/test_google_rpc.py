import json
from pathlib import Path

from src.api import AccountApi, DEFAULT_SETTINGS


def _rpc_ok(api: AccountApi, action: str, params: dict | None = None):
    res = api.google_rpc(action, params or {})
    assert res["ok"] is True, f"{action} failed: {res}"
    return res["result"]


def test_google_rpc_settings_sync_and_default_proxy_off(tmp_path: Path):
    data_dir = tmp_path / "data"
    api = AccountApi(data_dir=data_dir)

    assert DEFAULT_SETTINGS["google_proxy_enabled"] is False
    assert DEFAULT_SETTINGS["enable_google_qr_sms_helper"] is False

    app_state = _rpc_ok(api, "getAppState")
    assert app_state["settings"]["isUnlocked"] is True
    assert app_state["settings"]["googleProxyEnabled"] is False
    assert app_state["settings"]["enableGoogleQrSmsHelper"] is False

    # Updating Google browser settings via RPC syncs to settings.json
    updated = _rpc_ok(
        api,
        "saveBrowserSettings",
        {
            "preferredBrowser": "camoufox",
            "customBrowserPath": "C:/browsers/custom.exe",
            "camoufoxPath": "D:/ai/kernels/camoufox/camoufox.exe",
            "defaultStartUrl": "https://mail.google.com/",
            "defaultBrowserLang": "en-US",
            "autoCheckGcpOnWarmup": False,
            "enableGoogleQrSmsHelper": True,
            "googleProxyEnabled": True,
            "autoProbeGeoOnLaunch": False,
            "oauthClientId": "cid-1",
            "oauthClientSecret": "sec-1",
            "oauthScopes": "openid email",
        },
    )
    assert updated["googleProxyEnabled"] is True
    assert updated["preferredBrowser"] == "camoufox"
    assert updated["enableGoogleQrSmsHelper"] is True
    assert updated["autoProbeGeoOnLaunch"] is False

    saved_json = json.loads((data_dir / "settings.json").read_text(encoding="utf-8"))
    assert saved_json["google_proxy_enabled"] is True
    assert saved_json["preferred_browser"] == "camoufox"
    assert saved_json["enable_google_qr_sms_helper"] is True
    assert saved_json["auto_probe_geo_on_launch"] is False

    # Reverse sync from KeyVault save_settings -> Google app_meta
    s2 = api.save_settings({"google_proxy_enabled": False, "enable_google_qr_sms_helper": False})
    assert s2["google_proxy_enabled"] is False
    assert _rpc_ok(api, "getAppState")["settings"]["googleProxyEnabled"] is False


def test_google_rpc_account_crud_proxy_toggle_and_batches(tmp_path: Path):
    data_dir = tmp_path / "data"
    api = AccountApi(data_dir=data_dir)

    saved = _rpc_ok(
        api,
        "saveAccount",
        {
            "account": {
                "platform": "google",
                "email": "worker01@gmail.com",
                "password": "InitPass#123",
                "recoveryEmail": "rec@example.com",
                "twoFaSecret": "JBSWY3DPEHPK3PXP",
                "groupName": "主力组",
                "region": "US",
                "browserProxy": "127.0.0.1:7890",
            },
            "changeNote": "首次入库",
        },
    )
    aid = saved["id"]
    assert saved["googleProxyEnabled"] is False

    # Per-account manual proxy opt-in toggle preserves fingerprint
    toggled = _rpc_ok(
        api,
        "setAccountGoogleProxy",
        {"accountId": aid, "enabled": True},
    )
    assert toggled["googleProxyEnabled"] is True
    assert toggled["fingerprint"]["seed"] == saved["fingerprint"]["seed"]

    # Credential update writes history entry
    q_up = _rpc_ok(
        api,
        "quickUpdateCredentials",
        {
            "id": aid,
            "password": "NewPass#456",
            "changeNote": "手动改密",
        },
    )
    assert q_up["password"] == "NewPass#456"
    hist = _rpc_ok(api, "getCredentialHistory", {"accountId": aid})
    assert any(h["fieldName"] == "password" for h in hist)

    # Security & warming & metadata updates
    sec = _rpc_ok(
        api,
        "quickUpdateSecurity",
        {
            "id": aid,
            "securityStatus": "secured",
            "secPwdChanged": True,
            "secRecoveryChanged": True,
            "sec2faReset": True,
            "secDevicesCleared": True,
        },
    )
    assert sec["securityStatus"] == "secured"

    stat = _rpc_ok(
        api,
        "quickUpdateAccountStatus",
        {"id": aid, "accountStatus": "risk", "issueNotes": "需养号"},
    )
    assert stat["accountStatus"] == "risk"

    # Quick sale + backup snapshot + groups/subscriptions + RT inspect
    sale = _rpc_ok(
        api,
        "executeQuickSale",
        {
            "accountIds": [aid],
            "saleType": "成品号",
            "buyerInfo": "buyer_demo",
            "salePrice": 120.0,
            "saleNotes": "测试出号",
            "exportTemplate": "{email}----{password}",
            "markAsSold": True,
        },
    )
    assert sale["updatedCount"] == 1
    assert "worker01@gmail.com----NewPass#456" in sale["exportText"]

    snap = _rpc_ok(api, "createManualBackup", {"label": "unit_test"})
    assert snap["fileName"]
    assert any(b["fileName"] == snap["fileName"] for b in _rpc_ok(api, "listBackups"))

    rt_info = _rpc_ok(
        api,
        "inspectRtJson",
        {"rawJson": json.dumps({"email": "worker01@gmail.com", "refresh_token": "1//0g_demo_token"})},
    )
    assert rt_info["isValidJson"] is True
    assert rt_info["extractedToken"] == "1//0g_demo_token"

    del_res = _rpc_ok(api, "deleteAccounts", {"ids": [aid]})
    assert del_res["deletedCount"] == 1


class _FakeBrowserProcess:
    def __init__(self, pid: int = 43210):
        self.pid = pid

    def poll(self):
        return None

    def wait(self, timeout=None):
        import subprocess

        raise subprocess.TimeoutExpired("chrome", timeout)


def test_launch_account_browser_google_direct_and_manual_proxy(tmp_path: Path, monkeypatch):
    from src import browser_service
    from src import google_rpc_router
    from src.api import AccountApi

    fake_chrome = tmp_path / "chrome.exe"
    fake_chrome.write_text("exe", encoding="utf-8")

    popen_cmds: list[list[str]] = []

    def _fake_popen(cmd, *args, **kwargs):
        popen_cmds.append([str(x) for x in cmd])
        return _FakeBrowserProcess(43210 + len(popen_cmds))

    monkeypatch.setattr(browser_service, "detect_chrome_path", lambda: str(fake_chrome))
    monkeypatch.setattr(browser_service, "find_chromium_executable", lambda: str(fake_chrome))
    monkeypatch.setattr(browser_service.subprocess, "Popen", _fake_popen)
    monkeypatch.setattr(browser_service, "_start_cdp_injector", lambda *a, **kw: None)
    monkeypatch.setattr(browser_service, "_is_local_port_open", lambda port, timeout=0.08: True)
    monkeypatch.setattr(google_rpc_router, "ensure_qr_extension_extracted", lambda data_dir: "")

    api = AccountApi(tmp_path / "data")
    saved = _rpc_ok(
        api,
        "saveAccount",
        {
            "account": {
                "email": "launch_worker@gmail.com",
                "platform": "google",
                "twoFaSecret": "JBSWY3DPEHPK3PXP",
            }
        },
    )
    aid = int(saved["id"])

    try:
        # Default Google launch keeps proxy OFF
        res_direct = _rpc_ok(
            api,
            "launchAccountBrowser",
            {"accountId": aid, "useClipboardUrl": False},
        )
        assert res_direct["launched"] is True
        info_direct = res_direct["launchInfo"]
        assert info_direct["proxyUsed"] == "直连本机网络"
        assert str(fake_chrome) in info_direct["browserExe"]
        assert info_direct["engineUsed"]
        assert not any(arg.startswith("--proxy-server=") for arg in popen_cmds[-1])

        # Profile directory callback wired on AccountApi reflects disk profile state
        accounts = _rpc_ok(api, "getAccounts")
        matched = [a for a in accounts if int(a["id"]) == aid][0]
        assert matched["browserProfileExists"] is True

        browser_service._LAUNCHED_PIDS.pop(aid, None)

        # Manual Google proxy opt-in passes --proxy-server and updates launchInfo
        _rpc_ok(
            api,
            "setAccountGoogleProxy",
            {"accountId": aid, "enabled": True, "browserProxy": "http://127.0.0.1:7890"},
        )
        res_proxy = _rpc_ok(
            api,
            "launchAccountBrowser",
            {"accountId": aid, "useClipboardUrl": False},
        )
        assert res_proxy["launched"] is True
        assert res_proxy["launchInfo"]["proxyUsed"] == "http://127.0.0.1:7890"
        assert "--proxy-server=http://127.0.0.1:7890" in popen_cmds[-1]
    finally:
        browser_service._LAUNCHED_PIDS.pop(aid, None)


def test_nested_kernel_detection_fp_chromium_and_camoufox(tmp_path: Path):
    from src.google_browser_kernels import detect_camoufox_path, detect_fingerprint_chromium_path

    data_dir = tmp_path / "data"
    fp_exe = data_dir / "kernels" / "fp-chromium" / "ungoogled-chromium_150.0_win64" / "chrome.exe"
    fp_exe.parent.mkdir(parents=True, exist_ok=True)
    fp_exe.write_text("exe", encoding="utf-8")

    camo_exe = data_dir / "kernels" / "camoufox" / "camoufox-135-win" / "camoufox.exe"
    camo_exe.parent.mkdir(parents=True, exist_ok=True)
    camo_exe.write_text("exe", encoding="utf-8")

    assert Path(detect_fingerprint_chromium_path("", data_dir)) == fp_exe
    assert Path(detect_camoufox_path("", data_dir)) == camo_exe


def test_clear_profile_cache_and_running_guard(tmp_path: Path, monkeypatch):
    from src import google_rpc_router
    from src.api import AccountApi

    api = AccountApi(tmp_path / "data")
    saved = _rpc_ok(
        api,
        "saveAccount",
        {"account": {"email": "cache_worker@gmail.com", "platform": "google"}},
    )
    aid = int(saved["id"])

    cache_file = tmp_path / "data" / "browsers" / f"acc_{aid}" / "Default" / "Cache" / "Cache_Data" / "entry.bin"
    cache_file.parent.mkdir(parents=True, exist_ok=True)
    cache_file.write_bytes(b"cached")

    monkeypatch.setattr(google_rpc_router, "is_profile_running", lambda data_dir, account_id: False)
    cleared = _rpc_ok(api, "clearProfileCache", {"accountId": aid})
    assert cleared["cleared"] is True
    assert not cache_file.exists()

    monkeypatch.setattr(google_rpc_router, "is_profile_running", lambda data_dir, account_id: True)
    blocked = api.google_rpc("clearProfileCache", {"accountId": aid})
    assert blocked["ok"] is False


def test_preview_totp_batch_gcp_and_inject_rt_schemas(tmp_path: Path, monkeypatch):
    from src.api import AccountApi

    api = AccountApi(tmp_path / "data")
    saved = _rpc_ok(
        api,
        "saveAccount",
        {"account": {"email": "schema_worker@gmail.com", "platform": "google"}},
    )
    aid = int(saved["id"])

    totp_ok = _rpc_ok(api, "previewTotp", {"secret": "jbsw y3dp ehpk 3pxp"})
    assert totp_ok["isValid"] is True
    assert totp_ok["normalizedSecret"] == "JBSWY3DPEHPK3PXP"
    assert len(totp_ok["currentTotp"]) == 6
    assert len(totp_ok["nextTotp"]) == 6
    assert totp_ok["remainingSeconds"] > 0
    assert totp_ok["errorMessage"] == ""

    totp_bad = _rpc_ok(api, "previewTotp", {"secret": "not-valid-base32!!!"})
    assert totp_bad["isValid"] is False
    assert totp_bad["errorMessage"]

    batch = _rpc_ok(api, "batchInspectGcp", {"accountIds": [aid]})
    assert batch["totalRequested"] == 1
    for key in ("successCount", "loginRequiredCount", "failedCount", "timeoutCount", "results"):
        assert key in batch

    inject = _rpc_ok(api, "injectRtIntoAntigravity", {"accountId": aid})
    assert set(inject.keys()) == {"success", "message"}
    assert inject["success"] is False


def test_start_builtin_oauth_resolve_env_no_typeerror(tmp_path: Path, monkeypatch):
    import webbrowser
    from src import google_oauth_headless
    from src.api import AccountApi

    api = AccountApi(tmp_path / "data")
    saved = _rpc_ok(
        api,
        "saveAccount",
        {"account": {"email": "oauth_worker@gmail.com", "platform": "google"}},
    )
    aid = int(saved["id"])

    captured_kwargs: list[dict] = []

    def _fake_start_session(**kwargs):
        captured_kwargs.append(dict(kwargs))
        return {
            "ok": True,
            "session_id": "sess-test-1",
            "account_id": aid,
            "status": "pending",
            "auth_url": "https://accounts.google.com/o/oauth2/v2/auth?test=1",
            "redirect_uri": "http://127.0.0.1:1/oauth-callback",
        }

    monkeypatch.setattr(api._oauth, "start_session", _fake_start_session)
    monkeypatch.setattr(webbrowser, "open", lambda url: True)

    res = api.start_builtin_oauth(aid, launch_isolated=False)
    assert res["ok"] is True
    assert res["session_id"] == "sess-test-1"
    assert captured_kwargs[-1]["proxy_url"] == ""

    def _failing_launch(*args, **kwargs):
        return {"ok": False, "error": "mock visible browser launch failed"}

    oauth_res = google_oauth_headless.start_built_in_oauth(
        api.db,
        {"accountId": aid, "autoLogin": False},
        launch_browser_fn=_failing_launch,
    )
    assert oauth_res["success"] is False
    assert "mock visible browser launch failed" in oauth_res["errorMessage"]


def test_detect_browser_kernels_and_idempotent_deploy(tmp_path: Path, monkeypatch):
    from src import google_rpc_router
    from src.api import AccountApi
    from src.google_browser_kernels import build_browser_kernel_status

    data_dir = tmp_path / "data"
    fp_exe = data_dir / "kernels" / "fp-chromium" / "ungoogled-150" / "chrome.exe"
    fp_exe.parent.mkdir(parents=True, exist_ok=True)
    fp_exe.write_text("exe", encoding="utf-8")

    camo_exe = data_dir / "kernels" / "camoufox" / "camoufox.exe"
    camo_exe.parent.mkdir(parents=True, exist_ok=True)
    camo_exe.write_text("exe", encoding="utf-8")

    api = AccountApi(data_dir)
    try:
        res = _rpc_ok(api, "detectBrowserKernels")
        assert Path(res["paths"]["fp_chromium"]) == fp_exe
        assert Path(res["paths"]["camoufox"]) == camo_exe
        ks = res["kernelStatus"]
        assert ks["fp_chromium"]["installed"] is True
        assert ks["camoufox"]["installed"] is True
        assert ks["fp_chromium"]["configuredInvalid"] is False
        assert ks["camoufox"]["configuredInvalid"] is False

        invalid_res = _rpc_ok(
            api,
            "detectBrowserKernels",
            {
                "customBrowserPath": str(tmp_path / "missing" / "chrome.exe"),
                "camoufoxPath": str(tmp_path / "missing" / "camoufox.exe"),
            },
        )
        assert invalid_res["kernelStatus"]["fp_chromium"]["configuredInvalid"] is True
        assert invalid_res["kernelStatus"]["camoufox"]["configuredInvalid"] is True

        empty_ks = build_browser_kernel_status({}, "", str(tmp_path / "missing" / "camoufox.exe"))
        assert empty_ks["fp_chromium"]["installed"] is False
        assert empty_ks["camoufox"]["installed"] is False
        assert empty_ks["camoufox"]["configuredInvalid"] is True

        monkeypatch.setattr(
            google_rpc_router,
            "download_and_deploy_fp_chromium",
            lambda *a, **kw: (_ for _ in ()).throw(AssertionError("should not download fp_chromium")),
        )
        monkeypatch.setattr(
            google_rpc_router,
            "download_and_deploy_camoufox",
            lambda *a, **kw: (_ for _ in ()).throw(AssertionError("should not download camoufox")),
        )

        fp_deploy = _rpc_ok(api, "autoDeployFpChromiumKernel", {"force": False})
        assert fp_deploy["deployed"] is True
        assert fp_deploy["alreadyInstalled"] is True
        assert Path(fp_deploy["path"]) == fp_exe

        camo_deploy = _rpc_ok(api, "autoDeployCamoufoxKernel", {"force": False})
        assert camo_deploy["deployed"] is True
        assert camo_deploy["alreadyInstalled"] is True
        assert Path(camo_deploy["path"]) == camo_exe

        forced_calls: list[bool] = []
        monkeypatch.setattr(
            google_rpc_router,
            "download_and_deploy_fp_chromium",
            lambda *a, force=False, **kw: (forced_calls.append(force), str(fp_exe))[1],
        )
        fp_force = _rpc_ok(api, "autoDeployFpChromiumKernel", {"force": True})
        assert fp_force["alreadyInstalled"] is False
        assert forced_calls == [True]
    finally:
        api._shutdown()


def test_portable_agbak_paste_text_roundtrip(tmp_path: Path, monkeypatch):
    from src import google_rpc_router
    from src.api import AccountApi

    src_api = AccountApi(tmp_path / "src_data")
    dst_api = AccountApi(tmp_path / "dst_data")
    try:
        _rpc_ok(
            src_api,
            "saveAccount",
            {
                "account": {
                    "email": "agbak_paste@gmail.com",
                    "platform": "google",
                    "password": "StrongPassword!99",
                    "twoFaSecret": "JBSWY3DPEHPK3PXP",
                    "recoveryEmail": "rec_agbak@example.com",
                }
            },
        )
        agbak_text = src_api.db.export_portable_backup_dto("SyncPass#2026")
        assert agbak_text.startswith("AGBAK1:")

        monkeypatch.setattr(
            google_rpc_router,
            "_pick_file_dialog",
            lambda **kwargs: (_ for _ in ()).throw(AssertionError("file dialog must not open for rawPackageContent")),
        )
        imp = _rpc_ok(
            dst_api,
            "importPortableBackupFile",
            {
                "password": "SyncPass#2026",
                "duplicateStrategy": "overwrite",
                "rawPackageContent": agbak_text,
            },
        )
        assert imp["canceled"] is False
        assert imp["result"]["inserted"] == 1

        imported = _rpc_ok(dst_api, "getAccounts")
        assert len(imported) == 1
        assert imported[0]["email"] == "agbak_paste@gmail.com"
        assert imported[0]["password"] == "StrongPassword!99"
        assert imported[0]["twoFaSecret"] == "JBSWY3DPEHPK3PXP"
        assert imported[0]["recoveryEmail"] == "rec_agbak@example.com"
    finally:
        src_api._shutdown()
        dst_api._shutdown()


def test_camoufox_launch_fields_duplicate_guard_and_auth_proxy_relay(tmp_path: Path, monkeypatch):
    from src import browser_service, google_rpc_router, maintenance_service
    from src.api import AccountApi

    data_dir = tmp_path / "data"
    camo_exe = data_dir / "kernels" / "camoufox" / "camoufox.exe"
    camo_exe.parent.mkdir(parents=True, exist_ok=True)
    camo_exe.write_text("exe", encoding="utf-8")

    popen_calls: list[tuple[list[str], dict]] = []

    def _fake_popen(cmd, *args, **kwargs):
        popen_calls.append(([str(x) for x in cmd], dict(kwargs.get("env") or {})))
        return _FakeBrowserProcess(55100 + len(popen_calls))

    opened_paths: list[Path] = []
    monkeypatch.setattr(browser_service.subprocess, "Popen", _fake_popen)
    monkeypatch.setattr(browser_service, "_is_local_port_open", lambda port, timeout=0.08: True)
    monkeypatch.setattr(
        maintenance_service,
        "resolve_proxy_for_chromium_and_urllib",
        lambda raw: {"chromium_arg": "http://127.0.0.1:18999", "urllib_proxy": "http://127.0.0.1:18999"},
    )
    monkeypatch.setattr(google_rpc_router, "_open_in_explorer", lambda p: opened_paths.append(Path(p)))

    api = AccountApi(data_dir)
    aid = 0
    try:
        saved = _rpc_ok(
            api,
            "saveAccount",
            {"account": {"email": "camo_worker@gmail.com", "platform": "google"}},
        )
        aid = int(saved["id"])
        fp = dict(saved["fingerprint"])
        fp["kernelMode"] = "camoufox"
        _rpc_ok(
            api,
            "saveAccountFingerprint",
            {
                "accountId": aid,
                "fingerprint": fp,
                "browserProxy": "38.12.34.56:8800:proxyuser:proxypass",
                "browserLang": "en-US",
                "googleProxyEnabled": True,
            },
        )

        res1 = _rpc_ok(api, "launchAccountBrowser", {"accountId": aid, "useClipboardUrl": False})
        assert res1["launched"] is True
        info1 = res1["launchInfo"]
        assert info1["engineUsed"] == "camoufox"
        assert Path(info1["browserExe"]) == camo_exe
        assert info1["fingerprintSummary"]
        assert len(popen_calls) == 1
        assert "CAMOU_CONFIG_1" in popen_calls[0][1]

        cam_dir = data_dir / "browsers" / f"acc_{aid}_camoufox"
        user_js = (cam_dir / "user.js").read_text(encoding="utf-8")
        assert 'user_pref("network.proxy.http", "127.0.0.1");' in user_js
        assert 'user_pref("network.proxy.http_port", 18999);' in user_js

        # openProfileFolder routes to Camoufox profile directory
        opened = _rpc_ok(api, "openProfileFolder", {"accountId": aid})
        assert Path(opened["path"]) == cam_dir
        assert opened_paths[-1] == cam_dir

        # Simulate active parent.lock -> duplicate launch skips second Popen
        (cam_dir / "parent.lock").write_text("lock", encoding="utf-8")
        monkeypatch.setattr(browser_service, "_is_windows_file_locked", lambda p: True)
        monkeypatch.setattr(browser_service, "_is_process_alive", lambda pid: True)
        res2 = _rpc_ok(api, "launchAccountBrowser", {"accountId": aid, "useClipboardUrl": False})
        assert res2["launched"] is True
        assert res2["launchInfo"]["engineUsed"] == "camoufox"
        assert Path(res2["launchInfo"]["browserExe"]) == camo_exe
        assert len(popen_calls) == 1
    finally:
        if aid:
            browser_service._LAUNCHED_PIDS.pop(aid, None)
        api._shutdown()


def test_google_workbench_core_workflow_rpcs(tmp_path: Path):
    from src.api import AccountApi

    api = AccountApi(tmp_path / "data")
    try:
        # 1. Batch preview & import
        raw_lines = "wf_one@gmail.com----Pwd#101----JBSWY3DPEHPK3PXP\nwf_two@gmail.com----Pwd#202----JBSWY3DPEHPK3PXP"
        preview = _rpc_ok(api, "previewImport", {"rawText": raw_lines, "defaultPlatform": "google"})
        assert len(preview) == 2 and all(item["isValid"] for item in preview)
        batch_res = _rpc_ok(api, "importBatch", {"items": preview, "duplicateStrategy": "overwrite"})
        assert batch_res["inserted"] == 2

        accounts = _rpc_ok(api, "getAccounts")
        by_email = {a["email"]: int(a["id"]) for a in accounts}
        aid1, aid2 = by_email["wf_one@gmail.com"], by_email["wf_two@gmail.com"]

        # 2. Custom groups save / rename / delete
        _rpc_ok(api, "saveCustomGroups", {"groups": [{"name": "美区养号", "color": "indigo"}]})
        _rpc_ok(api, "batchUpdateFields", {"ids": [aid1], "groupName": "美区养号"})
        renamed = _rpc_ok(api, "renameAccountGroup", {"oldName": "美区养号", "newName": "美区精品", "color": "emerald"})
        assert any(g["name"] == "美区精品" for g in renamed["customGroups"])
        assert any(a["id"] == aid1 and a["groupName"] == "美区精品" for a in renamed["accounts"])
        deleted = _rpc_ok(api, "deleteAccountGroup", {"groupName": "美区精品"})
        assert all(g["name"] != "美区精品" for g in deleted["customGroups"])

        # 3. Quick credential update & history + backup codes parsing
        _rpc_ok(api, "quickUpdateCredentials", {"id": aid1, "password": "NewPwd#999", "changeNote": "定期轮换"})
        hist = _rpc_ok(api, "getCredentialHistory", {"accountId": aid1})
        assert len(hist) >= 1
        parsed_codes = _rpc_ok(api, "parseBackupCodes", {"rawText": "1234 5678\n87654321"})
        assert parsed_codes["count"] == 2

        # 4. Advanced batch update
        adv = _rpc_ok(
            api,
            "batchUpdateAdvanced",
            {"ids": [aid1, aid2], "updateRegion": True, "region": "US", "updateRegYear": True, "regYear": "2024"},
        )
        assert adv["updatedCount"] == 2

        # 5. Quick sale marks account sold & blocks browser launch
        sale = _rpc_ok(
            api,
            "executeQuickSale",
            {
                "accountIds": [aid2],
                "markAsSold": True,
                "salePrice": 120,
                "buyerInfo": "buyer_a",
            },
        )
        assert sale["updatedCount"] == 1
        assert "wf_two@gmail.com" in sale["exportText"]
        sold_acc = [a for a in _rpc_ok(api, "getAccounts") if int(a["id"]) == aid2][0]
        assert sold_acc["saleStatus"] == "sold"
        blocked_launch = api.google_rpc("launchAccountBrowser", {"accountId": aid2, "useClipboardUrl": False})
        assert blocked_launch["ok"] is False

        # 6. Manual backup & restore
        snap = _rpc_ok(api, "createManualBackup", {"label": "测试快照"})
        assert snap["fileName"]
        backups = _rpc_ok(api, "listBackups")
        assert any(b["fileName"] == snap["fileName"] for b in backups)
        restored = _rpc_ok(api, "restoreLocalBackup", {"fullPath": snap["fullPath"]})
        assert len(restored["accounts"]) == 2

        # 7. Master password enable -> unlock -> disable
        mp_on = _rpc_ok(api, "setMasterPassword", {"newPassword": "Vault#2026"})
        assert mp_on["settings"]["authMode"] == "password"
        unlocked = _rpc_ok(api, "unlockMasterPassword", {"password": "Vault#2026"})
        assert unlocked["unlocked"] is True
        mp_off = _rpc_ok(api, "disableMasterPassword", {"currentPassword": "Vault#2026"})
        assert mp_off["settings"]["authMode"] == "dpapi"
    finally:
        api._shutdown()


def test_rpc_launch_account_browser_reports_platform_target_url_for_non_google(tmp_path: Path, monkeypatch):
    from src import browser_service
    from src.api import AccountApi

    data_dir = tmp_path / "data"
    fake_chrome = tmp_path / "chrome.exe"
    fake_chrome.write_bytes(b"")

    monkeypatch.setattr(browser_service, "detect_chrome_path", lambda: str(fake_chrome))
    monkeypatch.setattr(browser_service, "find_chromium_executable", lambda: str(fake_chrome))
    monkeypatch.setattr(browser_service, "activate_proxy_node", lambda *a, **kw: {"ok": True, "switched": False})
    monkeypatch.setattr(browser_service.subprocess, "Popen", lambda *a, **kw: _FakeBrowserProcess(66101))

    api = AccountApi(data_dir)
    aid = 0
    try:
        saved = _rpc_ok(
            api,
            "saveAccount",
            {"account": {"email": "rpc_chat@example.com", "platform": "chatgpt"}},
        )
        aid = int(saved["id"])
        res = _rpc_ok(api, "launchAccountBrowser", {"accountId": aid, "useClipboardUrl": False})
        assert res["launched"] is True
        assert res["launchInfo"]["targetUrl"] == "https://chatgpt.com/"
    finally:
        if aid:
            browser_service._LAUNCHED_PIDS.pop(aid, None)
        api._shutdown()
