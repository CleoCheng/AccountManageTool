"""Multi-kernel detection/deployment (Camoufox, Fingerprint-Chromium, Chrome, Edge) & Google proxy guard."""

from __future__ import annotations

import ctypes
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from typing import Any, Callable
import urllib.parse
import urllib.request
import zipfile

from src.fingerprint_service import parse_seed_uint32
from src.google_qr_sms_extension import EXTENSION_FOLDER_NAME


def is_effective_proxy_enabled_for_account(
    account: dict[str, Any] | None,
    settings: dict[str, Any] | None = None,
) -> bool:
    """Gate proxy activation by platform.

    ChatGPT, Claude, Domain Email and WorkBuddy always use KeyVault's proxy routing.
    Google defaults to proxy OFF unless manually enabled in global settings or per-account opt-in.
    """
    acct = account if isinstance(account, dict) else {}
    acct_type = str(acct.get("account_type") or acct.get("platform") or "").strip().lower()
    if acct_type != "google":
        return True

    fp = acct.get("fp_config")
    if isinstance(fp, dict):
        per_acc = fp.get("google_proxy_enabled")
        if per_acc is True:
            return True
    if acct.get("googleProxyEnabled") is True:
        return True

    cfg = settings if isinstance(settings, dict) else {}
    if cfg.get("google_proxy_enabled") is True or cfg.get("googleProxyEnabled") is True:
        return True
    return False


def _find_kernel_exe_in_dir(root: Path, exe_name: str) -> str:
    """Find ``exe_name`` directly inside ``root`` or in any extracted subdirectory."""
    try:
        direct = root / exe_name
        if direct.is_file():
            return str(direct)
        if not root.is_dir():
            return ""
        want = exe_name.lower()
        for child in sorted(root.rglob(exe_name)):
            if child.name.lower() == want and child.is_file():
                return str(child)
    except OSError:
        return ""
    return ""


def _detect_kernel_executable(
    custom_path: str | None,
    candidate_roots: list[Path],
    exe_name: str,
) -> str:
    if custom_path and str(custom_path).strip():
        p = Path(str(custom_path).strip().strip('"'))
        try:
            if p.is_file():
                return str(p)
            if p.is_dir():
                found = _find_kernel_exe_in_dir(p, exe_name)
                if found:
                    return found
        except OSError:
            pass

    for root in candidate_roots:
        found = _find_kernel_exe_in_dir(root, exe_name)
        if found:
            return found
    return ""


def detect_camoufox_path(
    custom_path: str | None = None, data_directory: str | Path | None = None
) -> str:
    roots: list[Path] = [Path(r"D:\ai\kernels\camoufox")]
    if data_directory:
        roots.append(Path(data_directory).resolve() / "kernels" / "camoufox")
    roots.append(Path(__file__).resolve().parent.parent / "data" / "kernels" / "camoufox")

    local_app = os.environ.get("LOCALAPPDATA", "")
    if local_app:
        roots.append(Path(local_app) / "camoufox" / "camoufox" / "Cache")
        roots.append(Path(local_app) / "camoufox" / "Cache")
    roots.append(Path.home() / ".cache" / "camoufox")

    return _detect_kernel_executable(custom_path, roots, "camoufox.exe")


def detect_fingerprint_chromium_path(
    custom_path: str | None = None, data_directory: str | Path | None = None
) -> str:
    roots: list[Path] = [Path(r"D:\ai\kernels\fp-chromium")]
    if data_directory:
        roots.append(Path(data_directory).resolve() / "kernels" / "fp-chromium")
    roots.append(Path(__file__).resolve().parent.parent / "data" / "kernels" / "fp-chromium")

    return _detect_kernel_executable(custom_path, roots, "chrome.exe")


def try_get_executable_major_version(exe_path: str | None) -> int:
    if not exe_path or not Path(exe_path).is_file():
        return 0
    if sys.platform != "win32":
        return 0
    try:
        from ctypes import wintypes

        version_dll = ctypes.windll.version
        path_str = str(exe_path)
        handle = wintypes.DWORD(0)
        size = version_dll.GetFileVersionInfoSizeW(path_str, ctypes.byref(handle))
        if not size:
            return 0
        buf = ctypes.create_string_buffer(size)
        if not version_dll.GetFileVersionInfoW(path_str, 0, size, buf):
            return 0

        class _VS_FIXEDFILEINFO(ctypes.Structure):
            _fields_ = [
                ("dwSignature", wintypes.DWORD),
                ("dwStrucVersion", wintypes.DWORD),
                ("dwFileVersionMS", wintypes.DWORD),
                ("dwFileVersionLS", wintypes.DWORD),
                ("dwProductVersionMS", wintypes.DWORD),
                ("dwProductVersionLS", wintypes.DWORD),
                ("dwFileFlagsMask", wintypes.DWORD),
                ("dwFileFlags", wintypes.DWORD),
                ("dwFileOS", wintypes.DWORD),
                ("dwFileType", wintypes.DWORD),
                ("dwFileSubtype", wintypes.DWORD),
                ("dwFileDateMS", wintypes.DWORD),
                ("dwFileDateLS", wintypes.DWORD),
            ]

        ptr = ctypes.c_void_p()
        length = wintypes.UINT(0)
        if version_dll.VerQueryValueW(buf, "\\", ctypes.byref(ptr), ctypes.byref(length)) and ptr.value:
            info = ctypes.cast(ptr, ctypes.POINTER(_VS_FIXEDFILEINFO)).contents
            prod_major = (info.dwProductVersionMS >> 16) & 0xFFFF
            file_major = (info.dwFileVersionMS >> 16) & 0xFFFF
            return int(prod_major or file_major or 0)
    except Exception:
        return 0
    return 0


def build_browser_kernel_status(
    detected_paths: dict[str, str] | None,
    custom_browser: str = "",
    camoufox_path: str = "",
) -> dict[str, dict[str, Any]]:
    """Build structured installation/version status metadata for each browser kernel."""
    paths = detected_paths if isinstance(detected_paths, dict) else {}
    raw_custom = str(custom_browser or "").strip().strip('"')
    raw_camo = str(camoufox_path or "").strip().strip('"')

    def _configured_missing(raw: str) -> bool:
        if not raw:
            return False
        try:
            return not Path(raw).exists()
        except OSError:
            return True

    invalid_map = {
        "chrome": False,
        "edge": False,
        "fp_chromium": _configured_missing(raw_custom),
        "camoufox": _configured_missing(raw_camo),
    }

    status: dict[str, dict[str, Any]] = {}
    for key in ("chrome", "edge", "fp_chromium", "camoufox"):
        exe = str(paths.get(key) or "").strip()
        installed = False
        parent_dir = ""
        if exe:
            try:
                exe_path = Path(exe)
                installed = exe_path.is_file()
                if installed:
                    parent_dir = str(exe_path.parent)
                else:
                    exe = ""
            except OSError:
                exe = ""
                installed = False
        status[key] = {
            "installed": installed,
            "path": exe if installed else "",
            "majorVersion": try_get_executable_major_version(exe) if installed else 0,
            "dir": parent_dir,
            "configuredInvalid": bool(invalid_map.get(key, False)),
        }
    return status


def resolve_effective_engine(
    account: dict[str, Any] | None,
    settings: dict[str, Any] | None,
    fp_dto: dict[str, Any] | None,
    force_external_legacy: bool = False,
    *,
    has_chrome: bool = True,
) -> str:
    if force_external_legacy:
        return "chrome" if has_chrome else "edge"
    acc_kernel = str((fp_dto or {}).get("kernelMode") or "default").strip().lower()
    if acc_kernel in ("camoufox", "fp_chromium", "chrome", "edge"):
        return acc_kernel
    cfg = settings if isinstance(settings, dict) else {}
    global_pref = str(
        cfg.get("preferredBrowser") or cfg.get("preferred_browser") or "auto"
    ).strip().lower()
    if not global_pref or global_pref == "builtin_fp":
        return "auto"
    return global_pref


def build_fingerprint_chromium_args(
    fp_dto: dict[str, Any] | None, chromium_major_version: int = 0
) -> list[str]:
    """Build spoofing CLI flags for adryfish/fingerprint-chromium."""
    fp = fp_dto if isinstance(fp_dto, dict) else {}
    seed_val = parse_seed_uint32(fp.get("seed"))
    if chromium_major_version == 148:
        norm = seed_val - (seed_val % 3)
        seed_val = norm or 3

    cores = max(2, min(32, int(fp.get("cpuCores") or 8)))
    if cores > 2 and cores % 2 != 0:
        cores += 1

    os_str = str(fp.get("os") or "")
    platform_ver = str(fp.get("platformVersion") or "").strip() or (
        "10.0.0" if "10" in os_str else "15.0.0"
    )

    args = [
        f"--fingerprint={seed_val}",
        "--fingerprint-platform=windows",
    ]
    if chromium_major_version == 0 or chromium_major_version >= 131:
        args.append(f"--fingerprint-platform-version={platform_ver}")
        args.append("--fingerprint-brand=Chrome")
    args.append(f"--fingerprint-hardware-concurrency={cores}")

    if chromium_major_version == 0 or chromium_major_version >= 150:
        mem_gb = int(fp.get("memoryGb") or 8)
        compliant_mem = 4 if 0 < mem_gb <= 4 else 8
        args.append(f"--fingerprint-memory={compliant_mem}")

    tz = str(fp.get("timezone") or "").strip()
    if tz:
        args.append(f"--timezone={tz}")

    if chromium_major_version == 0 or chromium_major_version >= 144:
        disabled: list[str] = []
        if not fp.get("canvasNoise", True) or chromium_major_version in (148, 150):
            disabled.append("canvas")
        if not fp.get("audioNoise", True):
            disabled.append("audio")
        if not fp.get("webglNoise", True):
            disabled.append("gpu")
        if not fp.get("clientRectsNoise", True):
            disabled.append("clientrects")
        if disabled:
            args.append(f"--disable-spoofing={','.join(disabled)}")

    return args


def get_camoufox_profile_directory(data_dir: str | Path, account_id: int) -> Path:
    return Path(data_dir) / "browsers" / f"acc_{int(account_id)}_camoufox"


def _dir_size_bytes(path: Path) -> int:
    if not path.is_dir():
        return 0
    total = 0
    try:
        for item in path.rglob("*"):
            if item.is_file():
                try:
                    total += item.stat().st_size
                except OSError:
                    pass
    except Exception:
        pass
    return total


def get_profile_stats(
    data_dir: str | Path,
    account_id: int,
    *,
    is_running_fn: Callable[[str | Path, int], bool],
    has_auth_cookie_fn: Callable[[Path], bool] | None = None,
) -> dict[str, Any]:
    acc_id = int(account_id)
    prof_dir = Path(data_dir) / "browsers" / f"acc_{acc_id}"
    cam_dir = get_camoufox_profile_directory(data_dir, acc_id)
    exists = prof_dir.is_dir()
    has_cam = cam_dir.is_dir()
    size_bytes = _dir_size_bytes(prof_dir) + _dir_size_bytes(cam_dir)
    has_legacy_cookies = bool(has_auth_cookie_fn and exists and has_auth_cookie_fn(prof_dir))

    return {
        "accountId": acc_id,
        "profileDir": str(prof_dir),
        "exists": exists or has_cam,
        "isRunning": bool(is_running_fn(data_dir, acc_id)),
        "sizeBytes": size_bytes,
        "hasLegacyChromeCookies": has_legacy_cookies,
        "hasFpWebViewProfile": False,
        "hasCamoufoxProfile": has_cam,
        "camoufoxProfileDir": str(cam_dir),
    }


def clear_profile_cache(
    data_dir: str | Path,
    account_id: int,
    *,
    is_running_fn: Callable[[str | Path, int], bool],
) -> None:
    acc_id = int(account_id)
    if is_running_fn(data_dir, acc_id):
        raise RuntimeError("该账号的独立浏览器当前正在运行中，请先关闭浏览器窗口后再清理缓存目录。")
    for target in (
        Path(data_dir) / "browsers" / f"acc_{acc_id}",
        get_camoufox_profile_directory(data_dir, acc_id),
    ):
        if target.exists():
            shutil.rmtree(target, ignore_errors=False)


def wrap_cloud_console_cold_start_url_for_qr_helper(
    target_url: str | None, enable_qr_sms_helper: bool, is_cold_start: bool
) -> str:
    if not enable_qr_sms_helper or not is_cold_start or not target_url or not target_url.strip():
        return target_url or ""
    trimmed = target_url.strip()
    try:
        parsed = urllib.parse.urlsplit(trimmed)
    except ValueError:
        return trimmed
    if parsed.scheme.lower() != "https" or (parsed.hostname or "").lower() != "console.cloud.google.com":
        return trimmed
    if parsed.path.lower().startswith("/accounts/setosid"):
        return trimmed
    return (
        "https://accounts.google.com/ServiceLogin"
        f"?service=cloudconsole&passive=1209600&continue={urllib.parse.quote(trimmed, safe='')}"
    )


def is_qr_sms_helper_active_in_command_line(command_line: str | None) -> bool:
    if not command_line:
        return False
    low = command_line.lower()
    return "--load-extension" in low and EXTENSION_FOLDER_NAME.lower() in low


def _resolve_kernel_install_dir(data_dir: str | Path | None, kernel_folder: str) -> Path:
    base = Path(data_dir).resolve() if data_dir else (Path(__file__).resolve().parent.parent / "data")
    install_dir = base / "kernels" / kernel_folder
    install_dir.mkdir(parents=True, exist_ok=True)
    return install_dir


def _download_and_extract_kernel_zip(
    download_url: str,
    install_dir: Path,
    target_exe_name: str,
    user_agent: str,
    on_progress: Callable[[str], None] | None = None,
    clean_existing: bool = False,
) -> str:
    if on_progress:
        on_progress(f"正在下载内核压缩包: {download_url}")
    req = urllib.request.Request(download_url, headers={"User-Agent": user_agent})
    with urllib.request.urlopen(req, timeout=600) as resp:
        data = resp.read()

    if on_progress:
        on_progress(f"下载完成 ({len(data) / (1024 * 1024):.1f} MB)，正在解压...")

    with zipfile.ZipFile(io.BytesIO(data), "r") as zf:
        if not zf.namelist():
            raise RuntimeError("下载的内核压缩包为空。")
        if clean_existing and install_dir.exists():
            for child in list(install_dir.iterdir()):
                if child.is_dir():
                    shutil.rmtree(child, ignore_errors=True)
                else:
                    try:
                        child.unlink(missing_ok=True)
                    except OSError:
                        pass
        zf.extractall(install_dir)

    direct = install_dir / target_exe_name
    if direct.is_file():
        return str(direct)
    for found in install_dir.rglob(target_exe_name):
        if found.is_file():
            return str(found)
    raise FileNotFoundError(f"解压完成但未在 {install_dir} 中找到 {target_exe_name}")


def download_and_deploy_fp_chromium(
    data_dir: str | Path | None = None,
    custom_path: str | None = None,
    on_progress: Callable[[str], None] | None = None,
    force: bool = False,
) -> str:
    if not force:
        existing = detect_fingerprint_chromium_path(custom_path, data_dir)
        if existing:
            if on_progress:
                on_progress(f"检测到已存在的 Fingerprint-Chromium 内核: {existing}")
            return existing

    install_dir = _resolve_kernel_install_dir(data_dir, "fp-chromium")
    ua = "AccountManager/1.0 (+https://github.com/adryfish/fingerprint-chromium)"
    try:
        req = urllib.request.Request(
            "https://api.github.com/repos/adryfish/fingerprint-chromium/releases/latest",
            headers={"User-Agent": ua},
        )
        with urllib.request.urlopen(req, timeout=30) as resp:
            rel = json.loads(resp.read().decode("utf-8"))
        download_url = ""
        for asset in rel.get("assets") or []:
            name = str(asset.get("name") or "").lower()
            if name.endswith(".zip") and "win" in name and ("64" in name or "x64" in name):
                download_url = str(asset.get("browser_download_url") or "")
                break
        if not download_url:
            raise RuntimeError("未在 adryfish/fingerprint-chromium 最新 Release 中找到 windows_x64.zip 资源。")
        return _download_and_extract_kernel_zip(
            download_url,
            install_dir,
            "chrome.exe",
            ua,
            on_progress,
            clean_existing=force,
        )
    except Exception as exc:
        raise RuntimeError(
            f"自动下载部署 Fingerprint-Chromium 内核失败：{exc}\n"
            "建议开启代理后重试，或从 https://github.com/adryfish/fingerprint-chromium/releases "
            "手动下载 windows_x64.zip 并解压到 data/kernels/fp-chromium/chrome.exe。"
        ) from exc


def download_and_deploy_camoufox(
    data_dir: str | Path | None = None,
    custom_path: str | None = None,
    on_progress: Callable[[str], None] | None = None,
    force: bool = False,
) -> str:
    if not force:
        existing = detect_camoufox_path(custom_path, data_dir)
        if existing:
            if on_progress:
                on_progress(f"检测到已存在的 Camoufox 内核: {existing}")
            return existing

    install_dir = _resolve_kernel_install_dir(data_dir, "camoufox")
    ua = "AccountManager/1.0 (+https://github.com/daijro/camoufox)"
    github_error = ""
    try:
        req = urllib.request.Request(
            "https://api.github.com/repos/daijro/camoufox/releases?per_page=25",
            headers={"User-Agent": ua},
        )
        with urllib.request.urlopen(req, timeout=30) as resp:
            releases = json.loads(resp.read().decode("utf-8"))
        compact_url = ""
        fallback_url = ""
        compact_max = 650 * 1024 * 1024
        for rel in releases if isinstance(releases, list) else []:
            for asset in rel.get("assets") or []:
                name = str(asset.get("name") or "").lower()
                if not name.endswith(".zip") or "arm64" in name or "aarch64" in name:
                    continue
                if "win" in name and ("x86_64" in name or "x64" in name or "win64" in name):
                    u = str(asset.get("browser_download_url") or "")
                    size = int(asset.get("size") or 0)
                    if u:
                        if not fallback_url:
                            fallback_url = u
                        if 0 < size < compact_max:
                            compact_url = u
                            break
            if compact_url:
                break
        chosen = compact_url or fallback_url
        if chosen:
            return _download_and_extract_kernel_zip(
                chosen,
                install_dir,
                "camoufox.exe",
                ua,
                on_progress,
                clean_existing=force,
            )
        github_error = "未找到匹配的 Windows x64 zip 资源"
    except Exception as exc:
        github_error = str(exc)

    # Python camoufox fetch fallback
    try:
        subprocess.run(
            [sys.executable, "-m", "camoufox", "fetch"],
            check=True,
            capture_output=True,
            timeout=600,
        )
        detected = detect_camoufox_path(custom_path, data_dir)
        if detected:
            return detected
    except Exception as py_exc:
        raise RuntimeError(
            f"自动下载部署 Camoufox 内核失败（GitHub：{github_error}；Python fetch 回退：{py_exc}）。\n"
            "建议开启代理后重试，或从 https://github.com/daijro/camoufox/releases 手动下载解压到 "
            "data/kernels/camoufox/camoufox.exe。"
        ) from py_exc

    raise RuntimeError(f"自动下载部署 Camoufox 内核失败（{github_error}）。")


def get_running_chrome_pids_for_profile(profile_dir: Path, message_pid: int = 0) -> list[int]:
    """Return Windows process IDs whose command line references ``profile_dir``."""
    pids: list[int] = []
    if message_pid > 0:
        pids.append(int(message_pid))
    if sys.platform != "win32":
        return pids
    try:
        needle = str(profile_dir.resolve()).lower().replace("'", "''")
        ps = (
            "Get-CimInstance Win32_Process | Where-Object { "
            "$_.Name -match 'chrome|msedge|camoufox|firefox' -and $_.CommandLine -and "
            f"$_.CommandLine.ToLower().Contains('{needle}') "
            "} | Select-Object -ExpandProperty ProcessId"
        )
        res = subprocess.run(
            ["powershell", "-NoProfile", "-Command", ps],
            capture_output=True,
            text=True,
            timeout=3,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        for line in (res.stdout or "").splitlines():
            line = line.strip()
            if line.isdigit():
                val = int(line)
                if val > 0 and val not in pids:
                    pids.append(val)
    except Exception:
        pass
    return pids


def is_running_profile_using_qr_helper(profile_dir: Path, message_pid: int = 0) -> bool:
    if sys.platform != "win32":
        return False
    try:
        needle = str(profile_dir.resolve()).lower().replace("'", "''")
        ps = (
            "Get-CimInstance Win32_Process | Where-Object { "
            "$_.Name -match 'chrome|msedge' -and $_.CommandLine -and "
            f"$_.CommandLine.ToLower().Contains('{needle}') "
            "} | Select-Object -ExpandProperty CommandLine"
        )
        res = subprocess.run(
            ["powershell", "-NoProfile", "-Command", ps],
            capture_output=True,
            text=True,
            timeout=3,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        for line in (res.stdout or "").splitlines():
            if is_qr_sms_helper_active_in_command_line(line):
                return True
    except Exception:
        pass
    return False


def close_chromium_profile_and_wait(
    profile_dir: Path,
    lock_check_fn: Callable[[Path], bool],
    message_pid: int = 0,
    tracked_pids: list[int] | None = None,
    timeout_sec: float = 4.5,
) -> None:
    """Gracefully close a running Chromium profile, wait for lock release, then force-terminate if needed."""
    import time

    pids = get_running_chrome_pids_for_profile(profile_dir, message_pid=message_pid)
    for p in tracked_pids or []:
        if p and int(p) > 0 and int(p) not in pids:
            pids.append(int(p))

    if sys.platform == "win32" and pids:
        try:
            u32 = ctypes.windll.user32
            wm_close = 0x0010
            target_set = set(pids)
            hwnds: list[int] = []

            @ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)
            def _enum_cb(hwnd, _lp):
                proc_id = ctypes.c_ulong(0)
                u32.GetWindowThreadProcessId(hwnd, ctypes.byref(proc_id))
                if int(proc_id.value) in target_set:
                    hwnds.append(hwnd)
                return True

            u32.EnumWindows(_enum_cb, 0)
            for h in hwnds:
                u32.PostMessageW(h, wm_close, 0, 0)
        except Exception:
            pass

    deadline = time.monotonic() + max(0.5, float(timeout_sec))
    grace_until = min(deadline, time.monotonic() + 2.0)
    while time.monotonic() < grace_until:
        if not lock_check_fn(profile_dir):
            return
        time.sleep(0.1)

    if lock_check_fn(profile_dir) and pids and sys.platform == "win32":
        for pid in pids:
            try:
                subprocess.run(
                    ["taskkill", "/T", "/F", "/PID", str(pid)],
                    capture_output=True,
                    timeout=3,
                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                )
            except Exception:
                pass
        while time.monotonic() < deadline:
            if not lock_check_fn(profile_dir):
                return
            time.sleep(0.1)
