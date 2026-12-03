from pathlib import Path
import pytest

from src.api import AccountApi
from src.browser_service import find_chromium_executable


def test_settings_modal_sort_mode_and_open_count_in_ui(tmp_path: Path, monkeypatch):
    playwright = pytest.importorskip("playwright.sync_api")
    exe = find_chromium_executable()
    if not exe:
        pytest.skip("Requires an installed Chromium browser")

    api = AccountApi(tmp_path / "data")
    g_ok = api.save_account({"account_type": "Google", "account": "healthy@gmail.com", "health_status": "可用"})["account"]
    g_banned = api.save_account({"account_type": "Google", "account": "banned@gmail.com", "health_status": "封号"})["account"]
    g_captcha = api.save_account({"account_type": "Google", "account": "captcha@gmail.com", "health_status": "人机"})["account"]
    g_unavail = api.save_account({"account_type": "Google", "account": "disabled@gmail.com", "health_status": "不可用"})["account"]
    c_banned = api.save_account({"account_type": "ChatGPT", "account": "chatgpt_banned@example.com", "health_status": "封号"})["account"]

    # Record 2 launches for g_ok so open_count=2 and browser_last_opened_at is non-empty
    api.db.record_browser_launch(g_ok["id"])
    api.db.record_browser_launch(g_ok["id"])

    errors: list[str] = []
    try:
        with playwright.sync_playwright() as driver:
            browser = driver.chromium.launch(
                executable_path=exe,
                headless=True,
                args=["--disable-background-networking", "--disable-sync", "--host-resolver-rules=MAP * 127.0.0.1"],
            )
            context = browser.new_context(service_workers="block")
            context.route("**/*", lambda route: route.continue_() if route.request.url.startswith("file:") else route.abort())
            page = context.new_page()
            page.set_default_timeout(5000)
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.expose_function("__apiCall", lambda method, args: getattr(api, method)(*args))
            page.add_init_script("""
                window.pywebview = {api: new Proxy({}, {
                    get: (_, method) => (...args) => window.__apiCall(method, args)
                })};
            """)
            page.goto((Path(__file__).parents[1] / "web" / "index.html").as_uri())
            page.wait_for_function("state.accounts.length === 5")

            # On "All" platform, RT/OAuth and Appeal buttons MUST be hidden
            btn_rt = page.locator("#btn-rt-oauth")
            btn_appeal = page.locator("#btn-appeal")
            playwright.expect(btn_rt).to_be_hidden()
            playwright.expect(btn_appeal).to_be_hidden()

            # Verify open count badge renders on g_ok
            card1 = page.locator(f'article.u-card[data-id="{g_ok["id"]}"]')
            playwright.expect(card1).to_contain_text("2次")

            # Verify warming sort mode: warming_stale puts never-opened first, warming_count puts g_ok first
            page.evaluate('setSortMode("warming_stale")')
            first_id_stale = page.locator("article.u-card").first.get_attribute("data-id")
            assert first_id_stale != str(g_ok["id"])

            page.evaluate('setSortMode("warming_count")')
            first_id_count = page.locator("article.u-card").first.get_attribute("data-id")
            assert first_id_count == str(g_ok["id"])

            # Verify Settings loads and saves the local browser preferences.
            page.evaluate("openSettingsModal()")
            page.locator("#set-preferred-browser").wait_for(state="attached")
            assert page.locator("#set-browser-engine").count() == 0
            assert api._ensure_settings()["browser_engine_mode"] == "pure_native"
            assert page.evaluate("document.getElementById('set-preferred-browser').value") == "auto"
            assert page.evaluate("document.getElementById('set-browser-lang').value") == "match_region"
            assert page.evaluate("document.getElementById('set-default-start-url').value") == "https://myaccount.google.com/"

            page.evaluate("""
                document.getElementById('set-preferred-browser').value = 'edge';
                document.getElementById('set-browser-lang').value = 'en-US';
                document.getElementById('set-default-start-url').value = 'https://mail.google.com/';
                document.getElementById('set-auto-probe-geo').checked = false;
            """)
            page.evaluate("saveGeneralSettings()")
            page.wait_for_function("state.settings.preferred_browser === 'edge'")
            saved = api._ensure_settings()
            assert saved["browser_engine_mode"] == "pure_native"
            assert saved["preferred_browser"] == "edge"
            assert saved["default_browser_lang"] == "en-US"
            assert saved["default_start_url"] == "https://mail.google.com/"
            assert saved["auto_probe_geo_on_launch"] is False

            # Switching to ChatGPT keeps RT/OAuth & Appeal hidden and shows native cards
            page.evaluate('setFilterType("ChatGPT")')
            page.wait_for_function('state.filterType === "ChatGPT"')
            playwright.expect(btn_rt).to_be_hidden()
            playwright.expect(btn_appeal).to_be_hidden()
            playwright.expect(page.locator("#google-workbench-host")).to_be_hidden()

            # Switching to Google embeds the Google Workbench iframe cleanly and hides legacy buttons
            page.evaluate('setFilterType("Google")')
            page.wait_for_function('state.filterType === "Google"')
            playwright.expect(page.locator("#google-workbench-host")).to_be_visible()
            assert "google/index.html?embed=keyvault" in (
                page.locator("#google-workbench-frame").get_attribute("src") or ""
            )
            playwright.expect(btn_rt).to_be_hidden()
            playwright.expect(btn_appeal).to_be_hidden()
            assert saved["google_proxy_enabled"] is False

            # Appeal modal helper still shows ONLY abnormal/unavailable Google accounts
            page.evaluate("openAppealModal()")
            page.locator("#appeal-modal").wait_for(state="visible")
            page.wait_for_function("document.querySelectorAll('#appeal-account-select option').length === 3")
            appeal_wrap = page.locator('.c-select-container[data-for-id="appeal-account-select"]')
            appeal_opts = appeal_wrap.locator(".c-select-option")
            assert appeal_opts.count() == 3
            opt_texts = [appeal_opts.nth(i).inner_text() for i in range(3)]
            joined = "\n".join(opt_texts)
            assert "banned@gmail.com" in joined
            assert "captcha@gmail.com" in joined
            assert "disabled@gmail.com" in joined
            assert "healthy@gmail.com" not in joined
            assert "chatgpt_banned@example.com" not in joined

            appeal_wrap.locator(".c-select-trigger").click()
            playwright.expect(appeal_wrap.locator(".c-select-menu")).to_be_visible()
            appeal_opts.nth(1).click()
            assert page.evaluate("document.getElementById('appeal-account-select').value") == str(g_captcha["id"])
            page.evaluate("closeAppealModal()")

            # RT modal helper still shows ONLY Google accounts (4 Google accounts, not ChatGPT)
            page.evaluate("openRtOAuthModal()")
            page.locator("#rt-oauth-modal").wait_for(state="visible")
            page.wait_for_function("document.querySelectorAll('#rt-modal-account-select option').length === 4")
            rt_wrap = page.locator('.c-select-container[data-for-id="rt-modal-account-select"]')
            rt_opts = rt_wrap.locator(".c-select-option")
            assert rt_opts.count() == 4
            rt_joined = "\n".join(rt_opts.nth(i).inner_text() for i in range(4))
            assert "chatgpt_banned@example.com" not in rt_joined

            assert not errors
            browser.close()
    finally:
        api._shutdown()


def test_frontend_xss_delegation_disabled_select_esc_and_light_theme(tmp_path: Path, monkeypatch):
    playwright = pytest.importorskip("playwright.sync_api")
    exe = find_chromium_executable()
    if not exe:
        pytest.skip("Requires an installed Chromium browser")

    api = AccountApi(tmp_path / "data")
    g_acc = api.save_account({"account_type": "Google", "account": "ui_sec@gmail.com", "password": "pw"})["account"]
    api.db.bind_account_proxy_node(g_acc["id"], "http://127.0.0.1:7890", "US'\"alert(1)//", locked=True)
    monkeypatch.setattr(
        api,
        "get_proxy_nodes",
        lambda _arg="": {
            "client_name": "Stub",
            "controller_online": True,
            "ports": [{"port": 7890, "url": "http://127.0.0.1:7890", "label": "7890"}],
            "nodes": [{"name": "HK'\"\\xss", "region": "HK'Region", "delay": 42}],
            "active_node": "",
        },
    )
    # Inject a custom dict with HTML in icon and color_class to test XSS escaping
    api.save_system_dict({
        "dict_type": "account_type",
        "dict_key": "CustomTest",
        "dict_label": "CustomLabel",
        "color_class": 'x"><img src=x onerror=window.__xss=1>',
        "icon": '<img src=x onerror=window.__xss=1>',
    })

    errors: list[str] = []
    try:
        with playwright.sync_playwright() as driver:
            browser = driver.chromium.launch(
                executable_path=exe,
                headless=True,
                args=["--disable-background-networking", "--disable-sync", "--host-resolver-rules=MAP * 127.0.0.1"],
            )
            context = browser.new_context(service_workers="block")
            context.route("**/*", lambda route: route.continue_() if route.request.url.startswith("file:") else route.abort())
            page = context.new_page()
            page.set_default_timeout(5000)
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.expose_function("__apiCall", lambda method, args: getattr(api, method)(*args))
            page.add_init_script("""
                window.__xss = 0;
                window.pywebview = {api: new Proxy({}, {
                    get: (_, method) => (...args) => window.__apiCall(method, args)
                })};
            """)
            page.goto((Path(__file__).parents[1] / "web" / "index.html").as_uri())
            page.wait_for_function("state.accounts.length === 1")

            # Theme syncs body.light-theme for settings modals
            page.evaluate('applyTheme("light", false)')
            assert page.evaluate("document.body.classList.contains('light-theme')") is True
            page.evaluate('applyTheme("dark", false)')
            assert page.evaluate("document.body.classList.contains('light-theme')") is False

            # ESC closes account-modal cleanly (previously checked nonexistent #modal / closeModal)
            page.evaluate(f"openEditModal({g_acc['id']})")
            page.locator("#account-modal").wait_for(state="visible")
            page.keyboard.press("Escape")
            page.locator("#account-modal").wait_for(state="hidden")

            # Locked node disables custom select dropdown & dangerous node names use data-* delegation
            page.evaluate(f"openNodeModal({g_acc['id']})")
            page.locator("#node-modal-main-content").wait_for(state="visible")
            port_wrap = page.locator('.c-select-container[data-for-id="node-port-select"]')
            assert "is-disabled" in (port_wrap.get_attribute("class") or "")
            port_wrap.locator(".c-select-trigger").click(force=True)
            assert "open" not in (port_wrap.get_attribute("class") or "")
            page.locator("#node-region-tabs .region-tab").nth(1).click()
            assert page.evaluate("state.selectedRegion") == "HK'Region"
            page.evaluate("closeNodeModal()")

            # Google QuickCred hides duplicate #qc-generate-secret while keeping #qc-google-review
            page.evaluate(f"openQuickCredModal({g_acc['id']})")
            page.locator("#quick-cred-modal").wait_for(state="visible")
            assert page.evaluate("document.getElementById('qc-generate-secret').hidden") is True
            page.keyboard.press("Escape")

            # Empty Appeal modal never renders non-Google fingerprint button
            page.evaluate("openAppealModal()")
            page.locator("#appeal-modal").wait_for(state="visible")
            assert page.locator("#appeal-channels-list button", has_text="指纹浏览器打开").count() == 0

            assert page.evaluate("window.__xss") == 0
            assert not errors
            browser.close()
    finally:
        api._shutdown()


def test_custom_antigravity_tier_ultra_renders_and_switches_in_ui(tmp_path: Path):
    app_js = (Path(__file__).parents[1] / "web" / "app.js").read_text(encoding="utf-8")
    index_html = (Path(__file__).parents[1] / "web" / "index.html").read_text(encoding="utf-8")
    assert "renderAntigravityPopoverOptions" in app_js
    assert "getAntigravityDictItems" in app_js
    assert "app.js?v=20261126_1" in index_html
    assert "style.css?v=20261126_1" in index_html

    playwright = pytest.importorskip("playwright.sync_api")
    exe = find_chromium_executable()
    if not exe:
        pytest.skip("Requires an installed Chromium browser")

    api = AccountApi(tmp_path / "data")
    assert api.save_system_dict({
        "dict_type": "antigravity_tier",
        "dict_key": "Ultra",
        "dict_label": "Ultra",
        "sort_order": 5,
    })["ok"] is True
    g_acc = api.save_account({
        "account_type": "Google",
        "account": "ultra_ui@gmail.com",
        "password": "pw",
    })["account"]

    errors: list[str] = []
    try:
        with playwright.sync_playwright() as driver:
            browser = driver.chromium.launch(
                executable_path=exe,
                headless=True,
                args=["--disable-background-networking", "--disable-sync", "--host-resolver-rules=MAP * 127.0.0.1"],
            )
            context = browser.new_context(service_workers="block")
            context.route("**/*", lambda route: route.continue_() if route.request.url.startswith("file:") else route.abort())
            page = context.new_page()
            page.set_default_timeout(5000)
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.expose_function("__apiCall", lambda method, args: getattr(api, method)(*args))
            page.add_init_script("""
                window.pywebview = {api: new Proxy({}, {
                    get: (_, method) => (...args) => window.__apiCall(method, args)
                })};
            """)
            page.goto((Path(__file__).parents[1] / "web" / "index.html").as_uri())
            page.wait_for_function("state.accounts.length === 1")

            # On All platform view, card & table quick-switch popovers support Ultra with icon and persist it
            page.evaluate('setFilterType("All")')
            page.wait_for_function('state.filterType === "All"')
            # Card quick-switch popover includes Ultra with icon and persists it
            card = page.locator(f'article.u-card[data-id="{g_acc["id"]}"]')
            card.locator(".u-ag-btn").click()
            ultra_btn = card.locator('.u-ag-popover button[data-tier="Ultra"]')
            playwright.expect(ultra_btn).to_be_visible()
            playwright.expect(ultra_btn).to_contain_text("⚡")
            playwright.expect(ultra_btn).to_contain_text("Ultra")
            ultra_btn.click()

            page.wait_for_function("state.accounts[0]?.antigravity_tier === 'Ultra'")
            playwright.expect(card.locator(".u-ag-btn")).to_contain_text("⚡")
            playwright.expect(card.locator(".u-ag-btn")).to_contain_text("Ultra")
            assert "ag-ultra" in (card.locator(".u-ag-btn").get_attribute("class") or "")
            assert "ag-card-ultra" in (card.get_attribute("class") or "")
            assert api.db.get_account(g_acc["id"])["antigravity_tier"] == "Ultra"

            # Table view quick-switch popover renders Ultra as active with icon
            page.evaluate('applyViewMode("table", false)')
            row_btn = page.locator("tr.ag-row-ultra .u-ag-btn")
            playwright.expect(row_btn).to_contain_text("⚡")
            playwright.expect(row_btn).to_contain_text("Ultra")
            row_btn.click()
            playwright.expect(page.locator(f'#ag-menu-{g_acc["id"]} button[data-tier="Ultra"].active')).to_be_visible()

            # Edit modal radio checks Ultra cleanly
            page.evaluate(f"openEditModal({g_acc['id']})")
            page.locator("#account-modal").wait_for(state="visible")
            assert page.evaluate("document.querySelector('input[name=\"antigravity_tier\"][value=\"Ultra\"]')?.checked") is True
            page.keyboard.press("Escape")

            # Switching to Google loads embedded React Google Workbench seamlessly
            page.evaluate('setFilterType("Google")')
            page.wait_for_function('state.filterType === "Google"')
            playwright.expect(page.locator("#google-workbench-host")).to_be_visible()

            assert not errors
            browser.close()
    finally:
        api._shutdown()


def test_main_no_cache_http_adapter_and_webview_cache_cleanup(tmp_path: Path):
    import urllib.request
    import webview.http as webview_http
    from main import _clear_webview_http_cache, install_no_cache_http_adapter

    runtime_dir = tmp_path / "runtime"
    default_prof = runtime_dir / "EBWebView" / "Default"
    cache_dir = default_prof / "Cache" / "Cache_Data"
    code_cache_dir = default_prof / "Code Cache" / "js"
    local_storage_dir = default_prof / "Local Storage"
    sidecar_dir = runtime_dir / "mihomo_sidecar"
    for d in (cache_dir, code_cache_dir, local_storage_dir, sidecar_dir):
        d.mkdir(parents=True, exist_ok=True)
    (cache_dir / "f_00006b").write_text("stale-html", encoding="utf-8")
    (code_cache_dir / "stale.bin").write_text("stale-js", encoding="utf-8")
    (local_storage_dir / "keep.txt").write_text("keep", encoding="utf-8")
    (sidecar_dir / "keep.yaml").write_text("keep", encoding="utf-8")

    _clear_webview_http_cache(runtime_dir)
    assert not (default_prof / "Cache").exists()
    assert not (default_prof / "Code Cache").exists()
    assert (local_storage_dir / "keep.txt").read_text(encoding="utf-8") == "keep"
    assert (sidecar_dir / "keep.yaml").read_text(encoding="utf-8") == "keep"

    web_dir = tmp_path / "web"
    web_dir.mkdir(parents=True, exist_ok=True)
    index_file = web_dir / "index.html"
    index_file.write_text("<html><body>v1</body></html>", encoding="utf-8")

    install_no_cache_http_adapter()
    assert getattr(webview_http.ThreadedAdapter, "_kv_no_cache", False) is True
    # Calling twice stays idempotent
    adapter_cls = webview_http.ThreadedAdapter
    install_no_cache_http_adapter()
    assert webview_http.ThreadedAdapter is adapter_cls

    address, _common, _srv = webview_http.BottleServer.start_server([str(index_file)], http_port=None)
    url = f"{address}index.html"

    with urllib.request.urlopen(url, timeout=5) as resp:
        assert resp.status == 200
        headers = {k.lower(): v for k, v in resp.headers.items()}
        assert headers.get("cache-control") == "no-cache, no-store, must-revalidate"
        assert headers.get("pragma") == "no-cache"
        assert headers.get("expires") == "0"
        assert "etag" not in headers
        assert "last-modified" not in headers
        assert "v1" in resp.read().decode("utf-8")

    index_file.write_text("<html><body>v2</body></html>", encoding="utf-8")
    req = urllib.request.Request(
        url,
        headers={
            "If-Modified-Since": "Wed, 01 Jan 2099 00:00:00 GMT",
            "If-None-Match": '"any-etag"',
        },
    )
    with urllib.request.urlopen(req, timeout=5) as resp2:
        assert resp2.status == 200
        assert "v2" in resp2.read().decode("utf-8")


def test_sold_health_status_hides_browser_buttons_in_ui(tmp_path: Path, monkeypatch):
    playwright = pytest.importorskip("playwright.sync_api")
    exe = find_chromium_executable()
    if not exe:
        pytest.skip("Requires an installed Chromium browser")

    api = AccountApi(tmp_path / "data")
    c_active = api.save_account({"account_type": "ChatGPT", "account": "chat_ok@example.com", "password": "pw", "health_status": "可用"})["account"]
    g_sold = api.save_account({"account_type": "Google", "account": "google_sold@gmail.com", "password": "pw", "health_status": "已售出"})["account"]
    g_ok = api.save_account({"account_type": "Google", "account": "google_ok@gmail.com", "password": "pw", "health_status": "可用"})["account"]

    monkeypatch.setattr(
        api,
        "get_proxy_nodes",
        lambda _arg="": {
            "client_name": "Stub",
            "controller_online": True,
            "ports": [{"port": 7890, "url": "http://127.0.0.1:7890", "label": "7890"}],
            "nodes": [{"name": "US-Node-1", "region": "美国", "delay": 45}],
            "active_node": "US-Node-1",
        },
    )

    errors: list[str] = []
    try:
        with playwright.sync_playwright() as driver:
            browser = driver.chromium.launch(
                executable_path=exe,
                headless=True,
                args=["--disable-background-networking", "--disable-sync", "--host-resolver-rules=MAP * 127.0.0.1"],
            )
            context = browser.new_context(service_workers="block")
            context.route("**/*", lambda route: route.continue_() if route.request.url.startswith("file:") else route.abort())
            page = context.new_page()
            page.set_default_timeout(5000)
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.expose_function("__apiCall", lambda method, args: getattr(api, method)(*args))
            page.add_init_script("""
                window.pywebview = {api: new Proxy({}, {
                    get: (_, method) => (...args) => window.__apiCall(method, args)
                })};
            """)
            page.goto((Path(__file__).parents[1] / "web" / "index.html").as_uri())
            page.wait_for_function("state.accounts.length === 3")

            chat_card = page.locator(f'article.u-card[data-id="{c_active["id"]}"]')
            sold_card = page.locator(f'article.u-card[data-id="{g_sold["id"]}"]')
            ok_card = page.locator(f'article.u-card[data-id="{g_ok["id"]}"]')

            # Sold Google card starts without browser button & shows sold badge/border
            assert sold_card.locator(".btn-browser").count() == 0
            assert "health-border-sold" in (sold_card.get_attribute("class") or "")
            assert "health-sold" in (sold_card.locator(".u-health-btn").get_attribute("class") or "")
            playwright.expect(sold_card.locator(".u-health-btn")).to_contain_text("已售出")
            playwright.expect(chat_card.locator(".btn-browser")).to_be_visible()
            playwright.expect(ok_card.locator(".btn-browser")).to_be_visible()

            # Switch ChatGPT account to 已售出 via card health popover -> hides browser button
            chat_card.locator(".u-health-btn").click()
            sold_opt = chat_card.locator(".u-health-popover button.health-opt", has_text="已售出")
            playwright.expect(sold_opt).to_be_visible()
            sold_opt.click()
            page.wait_for_function(f"state.accounts.find(a => a.id === {c_active['id']})?.health_status === '已售出'")
            assert chat_card.locator(".btn-browser").count() == 0
            assert "health-border-sold" in (chat_card.get_attribute("class") or "")

            # Table view hides browser button on sold rows while keeping it on non-sold rows
            page.evaluate('applyViewMode("table", false)')
            rows = page.locator("table.u-table tbody tr")
            assert rows.count() == 3
            assert rows.nth(0).locator(".btn-browser").count() == 0  # c_active (now sold)
            assert rows.nth(1).locator(".btn-browser").count() == 0  # g_sold
            playwright.expect(rows.nth(2).locator(".btn-browser")).to_be_visible()  # g_ok

            # Node modal hides launch button for sold account and shows it for non-sold account
            page.evaluate(f"openNodeModal({c_active['id']})")
            page.locator("#node-modal-main-content").wait_for(state="visible")
            playwright.expect(page.locator("#btn-save-and-launch")).to_be_hidden()
            playwright.expect(page.locator("#btn-save-node-only")).to_be_visible()
            page.evaluate("closeNodeModal()")

            page.evaluate(f"openNodeModal({g_ok['id']})")
            page.locator("#node-modal-main-content").wait_for(state="visible")
            playwright.expect(page.locator("#btn-save-and-launch")).to_be_visible()
            page.evaluate("closeNodeModal()")

            # Edit modal selects 已售出 radio cleanly
            page.evaluate(f"openEditModal({g_sold['id']})")
            page.locator("#account-modal").wait_for(state="visible")
            assert page.evaluate('document.querySelector(\'input[name="health_status"][value="已售出"]\')?.checked') is True
            page.evaluate("closeAccountModal()")

            # QuickCred modal hides Google security page button for sold Google account and has 已售出 review option
            page.evaluate(f"openQuickCredModal({g_sold['id']})")
            page.locator("#quick-cred-modal").wait_for(state="visible")
            playwright.expect(page.locator("#qc-open-google-security")).to_be_hidden()
            assert page.locator('#qc-google-review-select option[value="已售出"]').count() == 1
            page.evaluate("closeQuickCredModal()")

            page.evaluate(f"openQuickCredModal({g_ok['id']})")
            page.locator("#quick-cred-modal").wait_for(state="visible")
            playwright.expect(page.locator("#qc-open-google-security")).to_be_visible()
            page.evaluate("closeQuickCredModal()")

            # RT/OAuth modal hides browser-launching buttons for sold Google account and restores on non-sold switch
            page.evaluate(f"openRtOAuthModal({g_sold['id']})")
            page.locator("#rt-oauth-modal").wait_for(state="visible")
            playwright.expect(page.locator("#btn-rt-start-oauth")).to_be_hidden()
            playwright.expect(page.locator("#btn-rt-probe-live-validation")).to_be_hidden()
            page.evaluate(f"onRtAccountSelectChange('{g_ok['id']}')")
            playwright.expect(page.locator("#btn-rt-start-oauth")).to_be_visible()
            playwright.expect(page.locator("#btn-rt-probe-live-validation")).to_be_visible()
            page.evaluate("closeRtOAuthModal()")

            # Appeal modal excludes sold Google accounts
            page.evaluate("openAppealModal()")
            page.locator("#appeal-modal").wait_for(state="visible")
            appeal_texts = page.locator("#appeal-account-select").inner_text()
            assert "google_sold@gmail.com" not in appeal_texts
            page.evaluate("closeAppealModal()")

            # Login tools bar hides floating browser button for sold account and shows for non-sold
            page.evaluate(f"openLoginTools({g_sold['id']})")
            playwright.expect(page.locator("#login-tools")).to_be_visible()
            playwright.expect(page.locator("#login-tool-floating-btn")).to_be_hidden()
            page.evaluate(f"openLoginTools({g_ok['id']})")
            playwright.expect(page.locator("#login-tool-floating-btn")).to_be_visible()
            page.evaluate("closeLoginTools()")

            # Health filter includes 已售出 and filters properly
            assert page.locator('#filter-health_status option[value="已售出"]').count() == 1
            page.evaluate('setHealthFilter("已售出")')
            page.wait_for_function("state.healthFilter === '已售出' && state.accounts.length === 2")
            page.evaluate('setHealthFilter("All")')
            page.wait_for_function("state.healthFilter === 'All' && state.accounts.length === 3")

            # Switch back to compact card view and restore ChatGPT account to 可用 -> browser button reappears
            page.evaluate('applyViewMode("compact", false)')
            chat_card.locator(".u-health-btn").click()
            chat_card.locator(".u-health-popover button.health-opt", has_text="可用 (正常使用)").click()
            page.wait_for_function(f"state.accounts.find(a => a.id === {c_active['id']})?.health_status === '可用'")
            playwright.expect(chat_card.locator(".btn-browser")).to_be_visible()

            assert not errors
            browser.close()
    finally:
        api._shutdown()


def test_unified_kernel_selector_and_profile_actions_in_ui(tmp_path: Path, monkeypatch):
    import src.google_rpc_router as grr

    playwright = pytest.importorskip("playwright.sync_api")
    exe = find_chromium_executable()
    if not exe:
        pytest.skip("Requires an installed Chromium browser")

    api = AccountApi(tmp_path / "data")
    chat = api.save_account({
        "account_type": "ChatGPT",
        "account": "ui_kernel_chat@example.com",
        "password": "pw",
        "health_status": "人机",
    })["account"]
    claude = api.save_account({
        "account_type": "Claude",
        "account": "ui_kernel_claude@example.com",
        "password": "pw",
    })["account"]
    mailbox = api.save_account({
        "account_type": "域名邮箱",
        "account": "ui_kernel_mail@staff.example",
        "password": "pw",
    })["account"]

    opened_dirs: list[Path] = []
    monkeypatch.setattr(grr, "_open_in_explorer", lambda p: opened_dirs.append(Path(p)))
    monkeypatch.setattr(
        api,
        "get_proxy_nodes",
        lambda _arg="": {
            "client_name": "Stub",
            "controller_online": True,
            "ports": [{"port": 17899, "url": "http://127.0.0.1:17899", "label": "Sidecar"}],
            "nodes": [{"name": "US | TestNode", "region": "美国", "delay": 35}],
            "active_node": "",
        },
    )

    errors: list[str] = []
    try:
        with playwright.sync_playwright() as driver:
            browser = driver.chromium.launch(
                executable_path=exe,
                headless=True,
                args=["--disable-background-networking", "--disable-sync", "--host-resolver-rules=MAP * 127.0.0.1"],
            )
            context = browser.new_context(service_workers="block")
            context.route("**/*", lambda route: route.continue_() if route.request.url.startswith("file:") else route.abort())
            page = context.new_page()
            page.set_default_timeout(5000)
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.expose_function("__apiCall", lambda method, args: getattr(api, method)(*args))
            page.add_init_script("""
                window.confirm = () => true;
                window.pywebview = {api: new Proxy({}, {
                    get: (_, method) => (...args) => window.__apiCall(method, args)
                })};
            """)
            page.goto((Path(__file__).parents[1] / "web" / "index.html").as_uri())
            page.wait_for_function("state.accounts.length === 3")

            # Verify Settings -> Browser pane states unified multi-kernel support for all platforms
            page.evaluate("openSettingsModal(); switchSettingsTab('browser');")
            playwright.expect(page.locator("#pane-browser")).to_contain_text("全平台统一")
            page.evaluate("closeSettingsModal()")

            # Open node/env modal on ChatGPT account and switch its kernel to camoufox
            page.evaluate(f"openNodeModal({chat['id']})")
            page.locator("#node-modal-main-content").wait_for(state="visible")
            playwright.expect(page.locator("#node-kernel-bar")).to_be_visible()
            playwright.expect(page.locator("#btn-node-open-profile")).to_be_visible()
            playwright.expect(page.locator("#btn-node-clear-cache")).to_be_visible()
            assert page.evaluate("document.getElementById('node-kernel-mode').value") == "default"

            # Verify layout stays non-overlapping in both dark & light themes
            for theme in ("dark", "light"):
                page.evaluate(f'applyTheme("{theme}", false)')
                bar_box = page.locator("#node-kernel-bar").bounding_box()
                open_box = page.locator("#btn-node-open-profile").bounding_box()
                clear_box = page.locator("#btn-node-clear-cache").bounding_box()
                assert bar_box and open_box and clear_box
                assert open_box["width"] > 40 and clear_box["width"] > 40
                assert open_box["x"] + open_box["width"] <= clear_box["x"] + 2

            # Switch ChatGPT kernel to camoufox -> persisted without altering health_status ("人机")
            page.evaluate("""
                document.getElementById('node-kernel-mode').value = 'camoufox';
                onNodeKernelModeChange('camoufox');
            """)
            page.wait_for_function(
                f"state.accounts.find(a => a.id === {chat['id']})?.fingerprint?.kernelMode === 'camoufox'"
            )
            persisted = api.db.get_account(chat["id"])
            assert persisted["fingerprint"]["kernelMode"] == "camoufox"
            assert persisted["health_status"] == "人机"

            # Clicking open profile folder opens acc_{id}_camoufox!
            page.locator("#btn-node-open-profile").click()
            page.wait_for_timeout(150)
            assert opened_dirs and opened_dirs[-1] == tmp_path / "data" / "browsers" / f"acc_{chat['id']}_camoufox"

            # Clicking clear profile cache cleans the created camoufox folder cleanly
            assert (tmp_path / "data" / "browsers" / f"acc_{chat['id']}_camoufox").exists()
            page.locator("#btn-node-clear-cache").click()
            page.wait_for_timeout(200)
            assert not (tmp_path / "data" / "browsers" / f"acc_{chat['id']}_camoufox").exists()

            # Claude & 域名邮箱 also show the unified kernel selector cleanly
            page.evaluate(f"openNodeModal({claude['id']})")
            page.locator("#node-modal-main-content").wait_for(state="visible")
            playwright.expect(page.locator("#node-kernel-bar")).to_be_visible()
            page.evaluate(f"openNodeModal({mailbox['id']})")
            page.locator("#node-modal-main-content").wait_for(state="visible")
            playwright.expect(page.locator("#node-kernel-bar")).to_be_visible()

            assert not errors
            browser.close()
    finally:
        api._shutdown()
