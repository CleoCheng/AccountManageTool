from datetime import datetime, timezone
import json
from pathlib import Path

from src.fingerprint_service import (
    build_camoufox_config_chunks,
    ensure_or_generate_fingerprint,
    prepare_camoufox_profile_metadata,
)
from src.google_browser_kernels import (
    build_fingerprint_chromium_args,
    is_effective_proxy_enabled_for_account,
    is_qr_sms_helper_active_in_command_line,
)
from src.google_qr_sms_extension import EXTENSION_VERSION, ensure_extracted
from src.google_reauth_planner import (
    CONTROL_TYPE_BUTTON,
    BrowserUiaPageSnapshot,
    UiaNodeInfo,
)
from src.google_uia_planners import (
    BackupCodeAutoHistory,
    BackupCodeAutomationPlanner,
    HumanInputMotionPlanner,
)
from src.hud_phone_qr import (
    classify_verification_url,
    is_camera_verification_window_title,
    normalize_handoff_url,
    render_qr_png_bytes,
)


def test_google_proxy_guard_defaults_off_while_other_platforms_stay_enabled():
    google_default = {
        "account_type": "Google",
        "fp_config": {"proxy": "http://127.0.0.1:7890", "node_locked": True},
    }
    assert is_effective_proxy_enabled_for_account(google_default, {}) is False
    assert is_effective_proxy_enabled_for_account(google_default, {"google_proxy_enabled": False}) is False

    # Manual global opt-in
    assert is_effective_proxy_enabled_for_account(google_default, {"google_proxy_enabled": True}) is True

    # Manual per-account opt-in
    google_per_acc = {
        "account_type": "Google",
        "googleProxyEnabled": True,
        "fp_config": {"google_proxy_enabled": True, "proxy": "http://127.0.0.1:7890"},
    }
    assert is_effective_proxy_enabled_for_account(google_per_acc, {"google_proxy_enabled": False}) is True

    # Non-Google platforms preserve strict proxy isolation regardless of google_proxy_enabled
    for plat in ("ChatGPT", "Claude", "域名邮箱", "WorkBuddy"):
        assert (
            is_effective_proxy_enabled_for_account(
                {"account_type": plat}, {"google_proxy_enabled": False}
            )
            is True
        )


def test_multi_kernel_args_camoufox_and_qr_extension(tmp_path: Path):
    fp = ensure_or_generate_fingerprint({"email": "acc01@gmail.com", "region": "US", "browserLang": "en-US"})
    args_150 = build_fingerprint_chromium_args(fp, chromium_major_version=150)
    assert any(a.startswith("--fingerprint=") for a in args_150)
    assert "--fingerprint-brand=Chrome" in args_150
    assert any(a in ("--fingerprint-memory=4", "--fingerprint-memory=8") for a in args_150)
    assert any(a.startswith("--timezone=") for a in args_150)
    assert any("--disable-spoofing=" in a and "canvas" in a for a in args_150)

    chunks = build_camoufox_config_chunks(fp, {"region": "US", "browserLang": "en-US"})
    assert len(chunks) >= 1
    parsed_cfg = json.loads("".join(chunks))
    assert parsed_cfg["navigator.platform"] == "Win32"
    assert "webgl:renderer" in parsed_cfg

    camo_profile = tmp_path / "acc_1_camoufox"
    prepare_camoufox_profile_metadata(camo_profile, {"region": "US"}, fp, "http://127.0.0.1:7890")
    user_js = (camo_profile / "user.js").read_text(encoding="utf-8")
    assert "media.peerconnection.enabled" in user_js
    assert "network.proxy.no_proxies_on" in user_js

    ext_dir = ensure_extracted(tmp_path / "data")
    assert EXTENSION_VERSION in ext_dir
    manifest = json.loads((Path(ext_dir) / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["manifest_version"] == 3
    assert is_qr_sms_helper_active_in_command_line(f'chrome.exe --load-extension="{ext_dir}"') is True
    assert is_qr_sms_helper_active_in_command_line("chrome.exe --no-first-run") is False


def test_qr_handoff_and_uia_planners():
    assert normalize_handoff_url("chrome://settings") is None
    assert normalize_handoff_url("accounts.google.com/v3/signin") == "https://accounts.google.com/v3/signin"
    guide = classify_verification_url("https://verify.privateid.com/age")
    assert "verify" in guide.kind.lower() or "age" in guide.kind.lower()
    assert is_camera_verification_window_title("PrivateID Face Scan - Google Chrome") is True
    assert is_camera_verification_window_title("Inbox - Gmail - Google Chrome") is False

    png_bytes = render_qr_png_bytes("https://accounts.google.com/v3/signin/challenge")
    assert png_bytes.startswith(b"\x89PNG\r\n\x1a\n")

    path = HumanInputMotionPlanner.build_bezier_mouse_path((10, 10), (220, 140))
    assert len(path) >= 8
    assert path[-1] == (220, 140)

    snapshot = BrowserUiaPageSnapshot(
        window_title="Backup codes - Google Account",
        address_bar_url="https://myaccount.google.com/two-step-verification/backup-codes",
        has_document_tree=True,
        combined_document_text="Backup codes\n1. 1234 5678\n2. 8765 4321",
        buttons=[
            UiaNodeInfo(
                control_type_id=CONTROL_TYPE_BUTTON,
                name="Get backup codes",
                rect=(100, 100, 140, 36),
            )
        ],
    )
    decision = BackupCodeAutomationPlanner.decide_next_action(
        snapshot,
        has_email=True,
        has_password=True,
        has_two_fa=True,
        history=BackupCodeAutoHistory(),
        utc_now=datetime.now(timezone.utc),
        target_email="acc01@gmail.com",
    )
    assert decision.action in ("SaveVisibleCodes", "ClickGetBackupCodes")
