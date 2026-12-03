from functools import partial
import http.server
import mimetypes
from pathlib import Path
import socketserver
import threading

import pytest

from src.api import AccountApi
from src.browser_service import find_chromium_executable


def test_embedded_google_workbench_and_unified_settings_ui(tmp_path: Path):
    playwright = pytest.importorskip("playwright.sync_api")
    exe = find_chromium_executable()
    if not exe:
        pytest.skip("Requires an installed Chromium browser")

    api = AccountApi(tmp_path / "data")
    g_acc = api.save_account(
        {
            "account_type": "Google",
            "account": "embed_google@gmail.com",
            "password": "Pass#2026",
            "secret_key": "JBSWY3DPEHPK3PXP",
            "health_status": "可用",
            "antigravity_tier": "Pro",
        }
    )["account"]
    c_acc = api.save_account(
        {
            "account_type": "ChatGPT",
            "account": "embed_gpt@example.com",
            "password": "Gpt#2026",
            "health_status": "可用",
        }
    )["account"]

    web_root = Path(__file__).resolve().parents[1] / "web"

    mimetypes.add_type("application/javascript", ".js")
    mimetypes.add_type("application/javascript", ".mjs")
    mimetypes.add_type("text/css", ".css")

    class _QuietHandler(http.server.SimpleHTTPRequestHandler):
        extensions_map = {
            **http.server.SimpleHTTPRequestHandler.extensions_map,
            ".js": "application/javascript",
            ".mjs": "application/javascript",
            ".css": "text/css",
        }

        def log_message(self, format, *args):
            pass

    handler = partial(_QuietHandler, directory=str(web_root))
    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    srv_thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    srv_thread.start()

    errors: list[str] = []
    try:
        with playwright.sync_playwright() as driver:
            browser = driver.chromium.launch(
                executable_path=exe,
                headless=True,
                args=["--disable-background-networking", "--disable-sync"],
            )
            context = browser.new_context(viewport={"width": 1440, "height": 900})
            page = context.new_page()
            page.set_default_timeout(8000)
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.expose_function(
                "__apiCall",
                lambda method, args: getattr(api, method)(*args),
            )
            page.add_init_script(
                """
                window.pywebview = {
                  api: new Proxy({}, {
                    get: (_, method) => (...args) => window.__apiCall(method, args)
                  })
                };
                """
            )
            page.goto(f"http://127.0.0.1:{port}/index.html")
            page.wait_for_function("state.accounts.length === 2")

            # Verify unified 4-tab Settings modal and default-OFF Google proxy switch
            page.evaluate("openSettingsModal()")
            page.locator("#settings-modal").wait_for(state="visible")
            assert page.locator(".settings-tabs-nav .settings-tab-btn").count() == 4

            page.click('.settings-tab-btn[data-tab="browser"]')
            playwright.expect(page.locator("#pane-browser")).to_be_visible()
            assert page.evaluate("document.getElementById('set-google-proxy-enabled').checked") is False

            # Switch to backup and dicts tabs cleanly
            page.click('.settings-tab-btn[data-tab="backup"]')
            playwright.expect(page.locator("#pane-backup")).to_be_visible()
            page.click('.settings-tab-btn[data-tab="dicts"]')
            playwright.expect(page.locator("#pane-dicts-unified")).to_be_visible()
            page.click('.settings-sub-tab-btn[data-subtab="attrs"]')
            playwright.expect(page.locator("#pane-attrs")).to_be_visible()

            # Enable Google proxy manually & save
            page.click('.settings-tab-btn[data-tab="browser"]')
            page.locator("#pane-browser label.switch-row:has(#set-google-proxy-enabled)").click()
            assert page.evaluate("document.getElementById('set-google-proxy-enabled').checked") is True
            page.click("#pane-browser .btn-save-settings")
            page.wait_for_function("state.settings.google_proxy_enabled === true")
            assert api._ensure_settings()["google_proxy_enabled"] is True

            # Reset back to default OFF for clean state test
            api.save_settings({"google_proxy_enabled": False})

            # Switch to Google platform -> React workbench mounts inside iframe with real SQLite data
            page.evaluate('setFilterType("Google")')
            page.wait_for_function('state.filterType === "Google"')
            playwright.expect(page.locator("#google-workbench-host")).to_be_visible()
            playwright.expect(page.locator("#kv-toolbar")).to_be_hidden()

            frame = page.frame_locator("#google-workbench-frame")
            playwright.expect(frame.get_by_text("Google 维护工作台")).to_be_visible()
            playwright.expect(frame.get_by_role("button", name="embed_google@gmail.com")).to_be_visible()
            # Ensure ChatGPT account does not pollute Google Workbench list
            assert frame.get_by_text("embed_gpt@example.com").count() == 0

            # Switching back to ChatGPT restores KeyVault native card view cleanly
            page.evaluate('setFilterType("ChatGPT")')
            page.wait_for_function('state.filterType === "ChatGPT"')
            playwright.expect(page.locator("#google-workbench-host")).to_be_hidden()
            playwright.expect(page.locator("#kv-toolbar")).to_be_visible()
            playwright.expect(page.locator(f'article.u-card[data-id="{c_acc["id"]}"]')).to_be_visible()
            assert page.locator(f'article.u-card[data-id="{g_acc["id"]}"]').count() == 0

            assert not errors
            browser.close()
    finally:
        httpd.shutdown()
        httpd.server_close()
        api._shutdown()


def test_host_and_google_settings_kernel_status_and_custom_subs(tmp_path: Path):
    playwright = pytest.importorskip("playwright.sync_api")
    exe = find_chromium_executable()
    if not exe:
        pytest.skip("Requires an installed Chromium browser")

    data_dir = tmp_path / "data"
    fp_exe = data_dir / "kernels" / "fp-chromium" / "ungoogled-150" / "chrome.exe"
    fp_exe.parent.mkdir(parents=True, exist_ok=True)
    fp_exe.write_text("exe", encoding="utf-8")

    camo_exe = data_dir / "kernels" / "camoufox" / "camoufox.exe"
    camo_exe.parent.mkdir(parents=True, exist_ok=True)
    camo_exe.write_text("exe", encoding="utf-8")

    api = AccountApi(data_dir)
    api.save_account(
        {
            "account_type": "Google",
            "account": "settings_worker@gmail.com",
            "password": "Pass#2026",
            "health_status": "可用",
        }
    )

    web_root = Path(__file__).resolve().parents[1] / "web"
    mimetypes.add_type("application/javascript", ".js")
    mimetypes.add_type("application/javascript", ".mjs")
    mimetypes.add_type("text/css", ".css")

    class _QuietHandler(http.server.SimpleHTTPRequestHandler):
        extensions_map = {
            **http.server.SimpleHTTPRequestHandler.extensions_map,
            ".js": "application/javascript",
            ".mjs": "application/javascript",
            ".css": "text/css",
        }

        def log_message(self, format, *args):
            pass

    handler = partial(_QuietHandler, directory=str(web_root))
    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    srv_thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    srv_thread.start()

    errors: list[str] = []
    dialogs_seen: list[str] = []
    try:
        with playwright.sync_playwright() as driver:
            browser = driver.chromium.launch(
                executable_path=exe,
                headless=True,
                args=["--disable-background-networking", "--disable-sync"],
            )
            context = browser.new_context(viewport={"width": 1440, "height": 900})
            page = context.new_page()
            page.set_default_timeout(8000)
            page.on("pageerror", lambda err: errors.append(str(err)))

            def _on_dialog(d):
                dialogs_seen.append(d.message)
                d.dismiss()

            page.on("dialog", _on_dialog)
            page.expose_function("__apiCall", lambda method, args: getattr(api, method)(*args))
            page.add_init_script(
                """
                window.pywebview = {
                  api: new Proxy({}, {
                    get: (_, method) => (...args) => window.__apiCall(method, args)
                  })
                };
                """
            )
            page.goto(f"http://127.0.0.1:{port}/index.html")
            page.wait_for_function("state.accounts.length === 1")

            # Host Settings -> Browser & Kernels tab detects deployed kernels and guards deploy button
            page.evaluate("openSettingsModal()")
            page.locator("#settings-modal").wait_for(state="visible")
            page.click('.settings-tab-btn[data-tab="browser"]')
            playwright.expect(page.locator("#pane-browser")).to_be_visible()
            page.wait_for_function(
                "document.getElementById('lbl-fp-kernel-state')?.textContent?.includes('已部署')"
            )
            playwright.expect(page.locator("#lbl-camoufox-kernel-state")).to_contain_text("已部署")
            assert page.locator("#kernel-status-grid .kernel-card").count() == 4
            playwright.expect(page.locator("#btn-deploy-fp-chromium")).to_have_class(
                __import__("re").compile(r".*\bis-installed\b.*")
            )
            playwright.expect(page.locator("#btn-deploy-camoufox")).to_contain_text("已部署 · 重装")

            # Clicking installed deploy button prompts confirm; dismissing prevents re-download
            page.click("#btn-deploy-fp-chromium")
            assert len(dialogs_seen) == 1

            # Host Settings -> Dicts -> Custom Subscriptions tab creates custom subscription synced with backend
            page.click('.settings-tab-btn[data-tab="dicts"]')
            page.click('.settings-sub-tab-btn[data-subtab="custom-subs"]')
            playwright.expect(page.locator("#pane-custom-subs")).to_be_visible()
            page.fill("#sub-name-input", "Pixel 9 Pro")
            page.fill("#sub-short-input", "Pixel 9P")
            page.click("#btn-save-custom-sub")
            playwright.expect(page.locator("#custom-subs-list")).to_contain_text("Pixel 9 Pro")
            subs = api.google_rpc("getAppState")["result"]["settings"]["customSubscriptions"]
            assert any(s.get("label") == "Pixel 9 Pro" for s in subs)

            page.evaluate("closeSettingsModal()")

            # Embedded Google Workbench -> SettingsBackupModal detects installed kernels live
            page.evaluate('setFilterType("Google")')
            frame = page.frame_locator("#google-workbench-frame")
            playwright.expect(frame.get_by_text("Google 维护工作台")).to_be_visible()
            frame.locator('button[title="系统与浏览器设置"]').click()
            frame.get_by_role("button", name="独立隔离浏览器").click()
            playwright.expect(frame.get_by_text("本地浏览器内核部署监控")).to_be_visible()
            playwright.expect(frame.get_by_text("已部署 · 重新安装").first).to_be_visible()
            playwright.expect(frame.get_by_role("button", name="重新检测内核")).to_be_visible()

            assert not errors
            browser.close()
    finally:
        httpd.shutdown()
        httpd.server_close()
        api._shutdown()


def test_google_workbench_modals_account_drawer_browser_env_and_agbak_paste(tmp_path: Path):
    import re

    playwright = pytest.importorskip("playwright.sync_api")
    exe = find_chromium_executable()
    if not exe:
        pytest.skip("Requires an installed Chromium browser")

    # Prepare an encrypted AGBAK1 payload from a separate temporary database
    donor_api = AccountApi(tmp_path / "donor_data")
    donor_api.google_rpc(
        "saveAccount",
        {
            "account": {
                "email": "agbak_imported@gmail.com",
                "platform": "google",
                "password": "AgbakPassword#2026",
                "twoFaSecret": "JBSWY3DPEHPK3PXP",
            }
        },
    )
    agbak_payload = donor_api.db.export_portable_backup_dto("AgbakPass#88")
    donor_api._shutdown()

    data_dir = tmp_path / "data"
    fp_exe = data_dir / "kernels" / "fp-chromium" / "ungoogled-150" / "chrome.exe"
    fp_exe.parent.mkdir(parents=True, exist_ok=True)
    fp_exe.write_text("exe", encoding="utf-8")

    camo_exe = data_dir / "kernels" / "camoufox" / "camoufox.exe"
    camo_exe.parent.mkdir(parents=True, exist_ok=True)
    camo_exe.write_text("exe", encoding="utf-8")

    api = AccountApi(data_dir)
    web_root = Path(__file__).resolve().parents[1] / "web"
    mimetypes.add_type("application/javascript", ".js")
    mimetypes.add_type("application/javascript", ".mjs")
    mimetypes.add_type("text/css", ".css")

    class _QuietHandler(http.server.SimpleHTTPRequestHandler):
        extensions_map = {
            **http.server.SimpleHTTPRequestHandler.extensions_map,
            ".js": "application/javascript",
            ".mjs": "application/javascript",
            ".css": "text/css",
        }

        def log_message(self, format, *args):
            pass

    handler = partial(_QuietHandler, directory=str(web_root))
    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    srv_thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    srv_thread.start()

    errors: list[str] = []
    try:
        with playwright.sync_playwright() as driver:
            browser = driver.chromium.launch(
                executable_path=exe,
                headless=True,
                args=["--disable-background-networking", "--disable-sync"],
            )
            context = browser.new_context(viewport={"width": 1440, "height": 900})
            page = context.new_page()
            page.set_default_timeout(10000)
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.expose_function("__apiCall", lambda method, args: getattr(api, method)(*args))
            page.add_init_script(
                """
                window.pywebview = {
                  api: new Proxy({}, {
                    get: (_, method) => (...args) => window.__apiCall(method, args)
                  })
                };
                """
            )
            page.goto(f"http://127.0.0.1:{port}/index.html")
            page.evaluate('setFilterType("Google")')

            frame = page.frame_locator("#google-workbench-frame")
            playwright.expect(frame.get_by_text("Google 维护工作台")).to_be_visible()

            # 1. Create a Google account via AccountDrawer with live 2FA preview
            frame.locator('button[title="手动录入单个账号"]').click()
            frame.locator('input[placeholder="example@gmail.com"]').fill("e2e_drawer@gmail.com")
            frame.locator('input[placeholder="输入密码"]').fill("DrawerPass#2026")
            frame.locator('input[placeholder="例如：znnhmcak73tuk2zjzuy5uo47mgeq45po"]').fill("JBSWY3DPEHPK3PXP")
            frame.get_by_role("button", name="保存修改").click()
            playwright.expect(frame.get_by_role("button", name="e2e_drawer@gmail.com")).to_be_visible()

            # 2. Open BrowserOAuthModal env config, verify live kernel badges, switch to Camoufox + manual Google proxy
            frame.locator('button[title^="隔离种子 #"]').first.click()
            playwright.expect(frame.get_by_text("隔离浏览器与本地 OAuth 中心")).to_be_visible()
            camo_btn = frame.get_by_role("button", name=re.compile(r"Camoufox 指纹"))
            playwright.expect(camo_btn).to_contain_text("✓")
            camo_btn.click()
            frame.get_by_text("手动为该 Google 账号开启浏览器代理").click()
            frame.get_by_role("button", name="仅保存配置").click()

            # Verify persisted in SQLite
            saved_list = api.google_rpc("getAccounts")["result"]
            e2e_acc = [a for a in saved_list if a["email"] == "e2e_drawer@gmail.com"][0]
            assert e2e_acc["fingerprint"]["kernelMode"] == "camoufox"
            assert e2e_acc["googleProxyEnabled"] is True

            # 3. Host Settings -> Backup -> Paste AGBAK text import (no OS file dialog)
            page.evaluate("openSettingsModal()")
            page.locator("#settings-modal").wait_for(state="visible")
            page.click('.settings-tab-btn[data-tab="backup"]')
            page.click("#btn-toggle-agbak-paste")
            playwright.expect(page.locator("#agbak-paste-box")).to_be_visible()
            page.fill("#set-agbak-password", "AgbakPass#88")
            page.fill("#set-agbak-raw", agbak_payload)
            page.click("#agbak-paste-box button.btn-primary")
            page.wait_for_function(
                "state.accounts.some((a) => a.account === 'agbak_imported@gmail.com')"
            )

            assert not errors
            browser.close()
    finally:
        httpd.shutdown()
        httpd.server_close()
        api._shutdown()


def test_main_http_adapter_forces_javascript_mime_for_es_modules():
    import mimetypes
    import webview.http as webview_http
    from main import install_no_cache_http_adapter

    install_no_cache_http_adapter()
    assert mimetypes.guess_type("google/assets/index-demo.js")[0] in (
        "application/javascript",
        "text/javascript",
    )

    captured = {}

    class _DummyBase:
        def run(self, handler):
            def inner_app(_env, start_response):
                return start_response("200 OK", [("Content-Type", "text/plain; charset=utf-8")])

            def fake_start_response(status, headers, exc_info=None):
                captured["headers"] = dict(headers)

            # _NoCacheThreadedAdapter wraps the inner WSGI handler in super().run(_no_cache_handler).
            handler._kv_test_called = True  # type: ignore[attr-defined]
            environ = {"PATH_INFO": "/google/assets/index-demo.js"}
            # Invoke via wrapper around app by temporarily replacing self? Wait: handler IS _no_cache_handler
            # Look at _NoCacheThreadedAdapter.run: it passes _no_cache_handler into super().run(...)
            return handler(environ, fake_start_response)

    orig_adapter = webview_http.ThreadedAdapter
    try:
        webview_http.ThreadedAdapter = _DummyBase
        install_no_cache_http_adapter()
        adapter = webview_http.ThreadedAdapter()

        def app(environ, start_response):
            return start_response("200 OK", [("Content-Type", "text/plain; charset=utf-8")])

        adapter.run(app)
        assert captured["headers"]["Content-Type"].startswith("application/javascript")
    finally:
        webview_http.ThreadedAdapter = orig_adapter

