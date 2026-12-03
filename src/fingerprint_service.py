"""Per-account browser fingerprint, GPU/locale presets, region country matching, and Camoufox config generator."""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import re
from typing import Any
import urllib.parse

GPU_CATALOG: list[dict[str, str]] = [
    {
        "vendor": "Google Inc. (NVIDIA)",
        "renderer": "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)",
        "shortLabel": "RTX 3060",
    },
    {
        "vendor": "Google Inc. (NVIDIA)",
        "renderer": "ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Direct3D11 vs_5_0 ps_5_0, D3D11)",
        "shortLabel": "RTX 4060",
    },
    {
        "vendor": "Google Inc. (NVIDIA)",
        "renderer": "ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 Direct3D11 vs_5_0 ps_5_0, D3D11)",
        "shortLabel": "RTX 3070",
    },
    {
        "vendor": "Google Inc. (NVIDIA)",
        "renderer": "ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)",
        "shortLabel": "RTX 4070",
    },
    {
        "vendor": "Google Inc. (NVIDIA)",
        "renderer": "ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 SUPER Direct3D11 vs_5_0 ps_5_0, D3D11)",
        "shortLabel": "GTX 1660S",
    },
    {
        "vendor": "Google Inc. (NVIDIA)",
        "renderer": "ANGLE (NVIDIA, NVIDIA GeForce RTX 2060 Direct3D11 vs_5_0 ps_5_0, D3D11)",
        "shortLabel": "RTX 2060",
    },
    {
        "vendor": "Google Inc. (NVIDIA)",
        "renderer": "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Ti Direct3D11 vs_5_0 ps_5_0, D3D11)",
        "shortLabel": "RTX 3060Ti",
    },
    {
        "vendor": "Google Inc. (Intel)",
        "renderer": "ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)",
        "shortLabel": "Iris Xe",
    },
    {
        "vendor": "Google Inc. (Intel)",
        "renderer": "ANGLE (Intel, Intel(R) UHD Graphics 770 Direct3D11 vs_5_0 ps_5_0, D3D11)",
        "shortLabel": "UHD 770",
    },
    {
        "vendor": "Google Inc. (Intel)",
        "renderer": "ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11 vs_5_0 ps_5_0, D3D11)",
        "shortLabel": "UHD 630",
    },
    {
        "vendor": "Google Inc. (AMD)",
        "renderer": "ANGLE (AMD, AMD Radeon RX 6600 XT Direct3D11 vs_5_0 ps_5_0, D3D11)",
        "shortLabel": "RX 6600XT",
    },
    {
        "vendor": "Google Inc. (AMD)",
        "renderer": "ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11 vs_5_0 ps_5_0, D3D11)",
        "shortLabel": "RX 6700XT",
    },
]

SCREEN_PRESETS: list[tuple[int, int]] = [
    (1920, 1080),
    (1920, 1080),
    (2560, 1440),
    (1536, 864),
    (1600, 900),
    (1680, 1050),
    (1440, 900),
]

HARDWARE_PRESETS: list[tuple[int, int]] = [
    (8, 16),
    (12, 16),
    (16, 32),
    (6, 16),
    (8, 32),
    (8, 8),
    (4, 8),
    (12, 32),
]

_REGION_TZ_LOCALE: dict[str, tuple[str, str]] = {
    "us": ("America/Los_Angeles", "en-US"),
    "usa": ("America/Los_Angeles", "en-US"),
    "united states": ("America/Los_Angeles", "en-US"),
    "美国": ("America/Los_Angeles", "en-US"),
    "uk": ("Europe/London", "en-GB"),
    "gb": ("Europe/London", "en-GB"),
    "united kingdom": ("Europe/London", "en-GB"),
    "britain": ("Europe/London", "en-GB"),
    "英国": ("Europe/London", "en-GB"),
    "jp": ("Asia/Tokyo", "ja-JP"),
    "japan": ("Asia/Tokyo", "ja-JP"),
    "日本": ("Asia/Tokyo", "ja-JP"),
    "kr": ("Asia/Seoul", "ko-KR"),
    "korea": ("Asia/Seoul", "ko-KR"),
    "south korea": ("Asia/Seoul", "ko-KR"),
    "韩国": ("Asia/Seoul", "ko-KR"),
    "hk": ("Asia/Hong_Kong", "zh-HK"),
    "hong kong": ("Asia/Hong_Kong", "zh-HK"),
    "香港": ("Asia/Hong_Kong", "zh-HK"),
    "tw": ("Asia/Taipei", "zh-TW"),
    "taiwan": ("Asia/Taipei", "zh-TW"),
    "台湾": ("Asia/Taipei", "zh-TW"),
    "sg": ("Asia/Singapore", "en-SG"),
    "singapore": ("Asia/Singapore", "en-SG"),
    "新加坡": ("Asia/Singapore", "en-SG"),
    "de": ("Europe/Berlin", "de-DE"),
    "germany": ("Europe/Berlin", "de-DE"),
    "德国": ("Europe/Berlin", "de-DE"),
    "fr": ("Europe/Paris", "fr-FR"),
    "france": ("Europe/Paris", "fr-FR"),
    "法国": ("Europe/Paris", "fr-FR"),
    "nl": ("Europe/Amsterdam", "nl-NL"),
    "netherlands": ("Europe/Amsterdam", "nl-NL"),
    "荷兰": ("Europe/Amsterdam", "nl-NL"),
    "ca": ("America/Toronto", "en-CA"),
    "canada": ("America/Toronto", "en-CA"),
    "加拿大": ("America/Toronto", "en-CA"),
    "au": ("Australia/Sydney", "en-AU"),
    "australia": ("Australia/Sydney", "en-AU"),
    "澳大利亚": ("Australia/Sydney", "en-AU"),
    "澳洲": ("Australia/Sydney", "en-AU"),
    "in": ("Asia/Kolkata", "en-IN"),
    "india": ("Asia/Kolkata", "en-IN"),
    "印度": ("Asia/Kolkata", "en-IN"),
    "br": ("America/Sao_Paulo", "pt-BR"),
    "brazil": ("America/Sao_Paulo", "pt-BR"),
    "巴西": ("America/Sao_Paulo", "pt-BR"),
    "vn": ("Asia/Ho_Chi_Minh", "vi-VN"),
    "vietnam": ("Asia/Ho_Chi_Minh", "vi-VN"),
    "越南": ("Asia/Ho_Chi_Minh", "vi-VN"),
    "th": ("Asia/Bangkok", "th-TH"),
    "thailand": ("Asia/Bangkok", "th-TH"),
    "泰国": ("Asia/Bangkok", "th-TH"),
    "ph": ("Asia/Manila", "en-PH"),
    "philippines": ("Asia/Manila", "en-PH"),
    "菲律宾": ("Asia/Manila", "en-PH"),
    "my": ("Asia/Kuala_Lumpur", "en-MY"),
    "malaysia": ("Asia/Kuala_Lumpur", "en-MY"),
    "马来西亚": ("Asia/Kuala_Lumpur", "en-MY"),
    "id": ("Asia/Jakarta", "id-ID"),
    "indonesia": ("Asia/Jakarta", "id-ID"),
    "印尼": ("Asia/Jakarta", "id-ID"),
    "印度尼西亚": ("Asia/Jakarta", "id-ID"),
    "tr": ("Europe/Istanbul", "tr-TR"),
    "turkey": ("Europe/Istanbul", "tr-TR"),
    "türkiye": ("Europe/Istanbul", "tr-TR"),
    "土耳其": ("Europe/Istanbul", "tr-TR"),
    "ru": ("Europe/Moscow", "ru-RU"),
    "russia": ("Europe/Moscow", "ru-RU"),
    "俄罗斯": ("Europe/Moscow", "ru-RU"),
}

_UNSUPPORTED_ANTIGRAVITY_REGIONS: dict[str, str] = {
    "cn": "China",
    "china": "China",
    "mainland china": "China",
    "people's republic of china": "China",
    "中国": "China",
    "中国大陆": "China",
    "hk": "Hong Kong",
    "hong kong": "Hong Kong",
    "hong kong sar": "Hong Kong",
    "香港": "Hong Kong",
    "中国香港": "Hong Kong",
    "mo": "Macau",
    "macau": "Macau",
    "macao": "Macau",
    "macao sar": "Macau",
    "澳门": "Macau",
    "中国澳门": "Macau",
    "ru": "Russia",
    "russia": "Russia",
    "russian federation": "Russia",
    "俄罗斯": "Russia",
    "俄国": "Russia",
    "by": "Belarus",
    "belarus": "Belarus",
    "白俄罗斯": "Belarus",
    "ir": "Iran",
    "iran": "Iran",
    "iran, islamic republic of": "Iran",
    "伊朗": "Iran",
    "kp": "North Korea",
    "north korea": "North Korea",
    "dprk": "North Korea",
    "朝鲜": "North Korea",
    "cu": "Cuba",
    "cuba": "Cuba",
    "古巴": "Cuba",
    "sy": "Syria",
    "syria": "Syria",
    "syrian arab republic": "Syria",
    "叙利亚": "Syria",
    "af": "Afghanistan",
    "afghanistan": "Afghanistan",
    "阿富汗": "Afghanistan",
    "mm": "Myanmar",
    "myanmar": "Myanmar",
    "burma": "Myanmar",
    "缅甸": "Myanmar",
    "crimea": "Crimea",
    "克里米亚": "Crimea",
}

_COUNTRY_CANONICAL_MAP: dict[str, str] = {
    "us": "united states", "usa": "united states", "united states": "united states",
    "united states of america": "united states", "美国": "united states",
    "uk": "united kingdom", "gb": "united kingdom", "united kingdom": "united kingdom",
    "great britain": "united kingdom", "英国": "united kingdom",
    "cn": "china", "china": "china", "mainland china": "china", "中国": "china", "中国大陆": "china",
    "hk": "hong kong", "hong kong": "hong kong", "香港": "hong kong", "中国香港": "hong kong",
    "mo": "macau", "macau": "macau", "macao": "macau", "澳门": "macau",
    "tw": "taiwan", "taiwan": "taiwan", "台湾": "taiwan",
    "ru": "russia", "russia": "russia", "russian federation": "russia", "俄罗斯": "russia",
    "by": "belarus", "belarus": "belarus", "白俄罗斯": "belarus",
    "jp": "japan", "japan": "japan", "日本": "japan",
    "kr": "south korea", "south korea": "south korea", "korea": "south korea", "韩国": "south korea",
    "sg": "singapore", "singapore": "singapore", "新加坡": "singapore",
    "de": "germany", "germany": "germany", "德国": "germany",
    "fr": "france", "france": "france", "法国": "france",
    "it": "italy", "italy": "italy", "意大利": "italy",
    "nl": "netherlands", "netherlands": "netherlands", "荷兰": "netherlands",
    "ca": "canada", "canada": "canada", "加拿大": "canada",
    "au": "australia", "australia": "australia", "澳大利亚": "australia",
    "in": "india", "india": "india", "印度": "india",
    "id": "indonesia", "indonesia": "indonesia", "印度尼西亚": "indonesia", "印尼": "indonesia",
    "vn": "vietnam", "vietnam": "vietnam", "viet nam": "vietnam", "越南": "vietnam",
    "th": "thailand", "thailand": "thailand", "泰国": "thailand",
    "my": "malaysia", "malaysia": "malaysia", "马来西亚": "malaysia",
    "ph": "philippines", "philippines": "philippines", "菲律宾": "philippines",
    "br": "brazil", "brazil": "brazil", "巴西": "brazil",
    "ar": "argentina", "argentina": "argentina", "阿根廷": "argentina",
    "ua": "ukraine", "ukraine": "ukraine", "乌克兰": "ukraine",
    "cr": "costa rica", "costa rica": "costa rica", "哥斯达黎加": "costa rica",
    "gt": "guatemala", "guatemala": "guatemala", "危地马拉": "guatemala",
    "hn": "honduras", "honduras": "honduras", "洪都拉斯": "honduras",
    "be": "belgium", "belgium": "belgium", "比利时": "belgium",
    "lv": "latvia", "latvia": "latvia", "拉脱维亚": "latvia",
    "lu": "luxembourg", "luxembourg": "luxembourg", "卢森堡": "luxembourg",
}


def get_gpu_presets() -> list[dict[str, str]]:
    return [dict(item) for item in GPU_CATALOG]


def normalize_country_comparable(raw: str | None) -> str:
    if not raw or not str(raw).strip():
        return ""
    clean = re.sub(r"\s+", " ", str(raw).strip()).lower()
    return _COUNTRY_CANONICAL_MAP.get(clean, clean)


def are_same_country_name(a: str | None, b: str | None) -> bool:
    na = normalize_country_comparable(a)
    nb = normalize_country_comparable(b)
    return bool(na and nb and na == nb)


def is_unsupported_antigravity_region(region: str | None) -> tuple[bool, str]:
    if not region or not str(region).strip():
        return False, ""
    trimmed = re.sub(r"\s+", " ", str(region).strip()).lower()
    if trimmed in _UNSUPPORTED_ANTIGRAVITY_REGIONS:
        return True, _UNSUPPORTED_ANTIGRAVITY_REGIONS[trimmed]
    head = (re.split(r"[/\\(,|]", trimmed)[0] or "").strip()
    if head and head in _UNSUPPORTED_ANTIGRAVITY_REGIONS:
        return True, _UNSUPPORTED_ANTIGRAVITY_REGIONS[head]
    return False, ""


def infer_gpu_short_label(renderer: str | None) -> str:
    if not renderer or not str(renderer).strip():
        return "GPU"
    low = str(renderer).lower()
    for preset in GPU_CATALOG:
        if preset["shortLabel"].lower() in low or preset["renderer"].lower() == low:
            return preset["shortLabel"]
    for kw, label in (
        ("rtx 4090", "RTX 4090"),
        ("rtx 4080", "RTX 4080"),
        ("rtx 3080", "RTX 3080"),
        ("iris", "Iris Xe"),
        ("radeon", "Radeon"),
        ("geforce", "GeForce"),
    ):
        if kw in low:
            return label
    return "Custom GPU"


def resolve_timezone_and_locale_by_region(
    region: str | None, browser_lang: str | None = ""
) -> tuple[str, str]:
    r = (region or "").strip().lower()
    tz, loc = _REGION_TZ_LOCALE.get(r, ("America/Los_Angeles", "en-US"))
    bl = (browser_lang or "").strip()
    if bl and bl.lower() not in ("default", "match_region"):
        loc = bl
    return tz, loc


def ensure_or_generate_fingerprint(
    acc: dict[str, Any], force_regenerate: bool = False
) -> dict[str, Any]:
    """Return existing camelCase BrowserFingerprintDto or deterministically generate one."""
    preserved_kernel_mode = "default"
    raw_fp_json = str(acc.get("fingerprintJson") or acc.get("fingerprint_json") or "").strip()
    existing_fp = acc.get("fingerprint") if isinstance(acc.get("fingerprint"), dict) else None
    parsed: dict[str, Any] | None = dict(existing_fp) if existing_fp else None

    if parsed is None and raw_fp_json:
        try:
            loaded = json.loads(raw_fp_json)
            if isinstance(loaded, dict):
                parsed = loaded
        except Exception:
            parsed = None

    if parsed:
        km = str(parsed.get("kernelMode") or "").strip()
        if km:
            preserved_kernel_mode = km
        if not force_regenerate and str(parsed.get("seed") or "").strip():
            parsed.setdefault("enabled", True)
            if not str(parsed.get("gpuShortLabel") or "").strip():
                parsed["gpuShortLabel"] = infer_gpu_short_label(parsed.get("webglRenderer"))
            if int(parsed.get("screenWidth") or 0) < 800:
                parsed["screenWidth"] = 1920
            if int(parsed.get("screenHeight") or 0) < 600:
                parsed["screenHeight"] = 1080
            if int(parsed.get("cpuCores") or 0) <= 0:
                parsed["cpuCores"] = 8
            if int(parsed.get("memoryGb") or 0) <= 0:
                parsed["memoryGb"] = 16
            if not str(parsed.get("kernelMode") or "").strip():
                parsed["kernelMode"] = "default"
            return parsed

    if force_regenerate:
        entropy = os.urandom(32)
    else:
        acc_id = int(acc.get("id") or 0)
        email = str(acc.get("email") or acc.get("account") or "").strip().lower()
        entropy = hashlib.sha256(f"AGFP_V1|{acc_id}|{email}".encode("utf-8")).digest()

    h0 = int.from_bytes(entropy[0:4], "little")
    h1 = int.from_bytes(entropy[4:8], "little")
    h2 = int.from_bytes(entropy[8:12], "little")
    h3 = int.from_bytes(entropy[12:16], "little")
    h4 = int.from_bytes(entropy[16:20], "little")

    gpu = GPU_CATALOG[h1 % len(GPU_CATALOG)]
    screen_w, screen_h = SCREEN_PRESETS[h2 % len(SCREEN_PRESETS)]
    cpu_cores, mem_gb = HARDWARE_PRESETS[h3 % len(HARDWARE_PRESETS)]
    is_win11 = (h4 % 10) < 7
    patch_build = 7800 + (h1 % 450)
    patch_sub = 40 + (h2 % 140)

    tz, locale = resolve_timezone_and_locale_by_region(
        acc.get("region") or acc.get("reg_region"),
        acc.get("browserLang") or acc.get("browser_lang"),
    )

    return {
        "enabled": True,
        "seed": f"{h0:08X}",
        "os": "Windows 11" if is_win11 else "Windows 10",
        "platformVersion": "15.0.0" if is_win11 else "10.0.0",
        "uaBuildPatch": f"{patch_build}.{patch_sub}",
        "webglVendor": gpu["vendor"],
        "webglRenderer": gpu["renderer"],
        "gpuShortLabel": gpu["shortLabel"],
        "cpuCores": cpu_cores,
        "memoryGb": mem_gb,
        "screenWidth": screen_w,
        "screenHeight": screen_h,
        "timezoneMode": "auto_proxy",
        "timezone": tz,
        "locale": locale,
        "canvasNoise": True,
        "webglNoise": True,
        "audioNoise": True,
        "clientRectsNoise": True,
        "webrtcPolicy": "proxy_only",
        "lastExitIp": "",
        "kernelMode": preserved_kernel_mode,
    }


def serialize_fingerprint(fp: dict[str, Any]) -> str:
    data = dict(fp)
    if not str(data.get("gpuShortLabel") or "").strip():
        data["gpuShortLabel"] = infer_gpu_short_label(data.get("webglRenderer"))
    return json.dumps(data, ensure_ascii=False)


def extract_major_version(raw_browser_version: str | None) -> str:
    if raw_browser_version and str(raw_browser_version).strip():
        first = str(raw_browser_version).strip().split(".", 1)[0]
        if first.isdigit() and 100 <= int(first) <= 250:
            return first
    return "136"


def build_accept_language_header(locale: str | None) -> str:
    loc = (locale or "en-US").strip() or "en-US"
    if "-" in loc:
        base_lang = loc.split("-", 1)[0]
        if base_lang.lower() != "en":
            return f"{loc},{base_lang};q=0.9,en-US;q=0.8,en;q=0.7"
        return f"{loc},{base_lang};q=0.9"
    return f"{loc},en-US;q=0.8,en;q=0.7"


def parse_seed_uint32(seed_hex: str | None) -> int:
    try:
        val = int((seed_hex or "").strip(), 16)
        if 0 < val <= 0xFFFFFFFF:
            return val
    except ValueError:
        pass
    return 0x8F3A91C4


def build_camoufox_config_chunks(
    fp: dict[str, Any], acc: dict[str, Any], effective_lang: str | None = None
) -> list[str]:
    screen_w = int(fp.get("screenWidth") or 1920)
    screen_h = int(fp.get("screenHeight") or 1080)
    if screen_w < 800:
        screen_w = 1920
    if screen_h < 600:
        screen_h = 1080
    avail_w = screen_w
    avail_h = max(520, screen_h - 40)
    outer_w = min(avail_w, 1360)
    outer_h = min(avail_h, 880)

    resolved_lang = (
        (effective_lang or "").strip()
        or str(fp.get("locale") or "").strip()
        or resolve_timezone_and_locale_by_region(
            acc.get("region") or acc.get("reg_region"),
            acc.get("browserLang") or acc.get("browser_lang"),
        )[1]
    )
    if "-" in resolved_lang:
        lang_part, reg_part = resolved_lang.split("-", 1)
        locale_lang = lang_part.lower() or "en"
        locale_reg = reg_part.upper() or "US"
    else:
        locale_lang = resolved_lang.lower() or "en"
        locale_reg = "US"

    tz = str(fp.get("timezone") or "").strip() or resolve_timezone_and_locale_by_region(
        acc.get("region") or acc.get("reg_region"),
        acc.get("browserLang") or acc.get("browser_lang"),
    )[0]

    seed_uint = parse_seed_uint32(fp.get("seed"))
    aa_choices = (-4, -3, -2, -1, 1, 2, 3, 4)
    canvas_offset = aa_choices[seed_uint % len(aa_choices)] if fp.get("canvasNoise", True) else 0
    audio_seed = (seed_uint % 2_000_000_000) + 1 if fp.get("audioNoise", True) else 0

    cfg = {
        "screen.width": screen_w,
        "screen.height": screen_h,
        "screen.availWidth": avail_w,
        "screen.availHeight": avail_h,
        "window.outerWidth": outer_w,
        "window.outerHeight": outer_h,
        "navigator.hardwareConcurrency": max(2, min(64, int(fp.get("cpuCores") or 8))),
        "navigator.platform": "Win32",
        "navigator.oscpu": "Windows NT 10.0; Win64; x64",
        "webgl:vendor": str(fp.get("webglVendor") or "Google Inc. (NVIDIA)"),
        "webgl:renderer": str(fp.get("webglRenderer") or GPU_CATALOG[0]["renderer"]),
        "timezone": tz,
        "locale:language": locale_lang,
        "locale:region": locale_reg,
        "headers.Accept-Language": build_accept_language_header(resolved_lang),
        "canvas:aaOffset": canvas_offset,
        "audio:seed": audio_seed,
    }
    raw_json = json.dumps(cfg, ensure_ascii=False)
    chunk_size = 2000
    return [raw_json[i : i + chunk_size] for i in range(0, len(raw_json), chunk_size)]


def prepare_camoufox_profile_metadata(
    profile_dir: str | Path,
    acc: dict[str, Any],
    fp: dict[str, Any],
    resolved_proxy_arg: str | None,
    effective_lang: str | None = None,
) -> None:
    """Write user.js with locale, WebRTC, and proxy/loopback prefs into Camoufox profile dir."""
    target = Path(profile_dir)
    target.mkdir(parents=True, exist_ok=True)

    resolved_lang = (
        (effective_lang or "").strip()
        or str(fp.get("locale") or "").strip()
        or resolve_timezone_and_locale_by_region(
            acc.get("region") or acc.get("reg_region"),
            acc.get("browserLang") or acc.get("browser_lang"),
        )[1]
    )
    base_lang = resolved_lang.split("-", 1)[0] if "-" in resolved_lang else resolved_lang
    lang_tags: list[str] = [resolved_lang]
    if "-" in resolved_lang and base_lang.lower() not in [t.lower() for t in lang_tags]:
        lang_tags.append(base_lang)
    if base_lang.lower() != "en":
        lang_tags.extend(["en-US", "en"])
    accept_lang_pref = ", ".join(lang_tags)

    lines: list[str] = []

    def add_pref(name: str, val: Any) -> None:
        if isinstance(val, bool):
            formatted = "true" if val else "false"
        elif isinstance(val, int):
            formatted = str(val)
        else:
            formatted = json.dumps(str(val or ""))
        lines.append(f"user_pref({json.dumps(name)}, {formatted});")

    add_pref("browser.startup.homepage_override.mstone", "ignore")
    add_pref("startup.homepage_welcome_url", "")
    add_pref("startup.homepage_override_url", "")
    add_pref("browser.shell.checkDefaultBrowser", False)
    add_pref("browser.aboutConfig.showWarning", False)
    add_pref("datareporting.policy.dataSubmissionEnabled", False)
    add_pref("toolkit.telemetry.reportingpolicy.firstRun", False)
    add_pref("intl.accept_languages", accept_lang_pref)

    webrtc = str(fp.get("webrtcPolicy") or "proxy_only").strip().lower()
    if webrtc == "default":
        add_pref("media.peerconnection.enabled", True)
        add_pref("media.peerconnection.ice.proxy_only_if_behind_proxy", False)
        add_pref("media.peerconnection.ice.default_address_only", False)
        add_pref("media.peerconnection.ice.no_host", False)
    elif webrtc == "disable":
        add_pref("media.peerconnection.enabled", False)
        add_pref("media.peerconnection.ice.proxy_only_if_behind_proxy", True)
        add_pref("media.peerconnection.ice.default_address_only", True)
        add_pref("media.peerconnection.ice.no_host", True)
    else:
        add_pref("media.peerconnection.enabled", True)
        add_pref("media.peerconnection.ice.proxy_only_if_behind_proxy", True)
        add_pref("media.peerconnection.ice.default_address_only", True)
        add_pref("media.peerconnection.ice.no_host", True)

    add_pref("network.proxy.no_proxies_on", "localhost, 127.0.0.1, ::1")
    add_pref("network.proxy.allow_hijacking_localhost", False)

    proxy_configured = False
    if resolved_proxy_arg and str(resolved_proxy_arg).strip():
        raw = str(resolved_proxy_arg).strip()
        if "://" not in raw:
            raw = "http://" + raw
        try:
            parsed = urllib.parse.urlparse(raw)
            parsed_host = parsed.hostname
            parsed_port = parsed.port
        except ValueError:
            parsed = None
            parsed_host = None
            parsed_port = None
        if parsed and parsed_host and parsed_port and 1 <= parsed_port <= 65535:
            proxy_configured = True
            add_pref("network.proxy.type", 1)
            scheme = (parsed.scheme or "http").lower()
            if scheme in ("socks", "socks5", "socks4", "socks4a"):
                add_pref("network.proxy.http", "")
                add_pref("network.proxy.http_port", 0)
                add_pref("network.proxy.ssl", "")
                add_pref("network.proxy.ssl_port", 0)
                add_pref("network.proxy.share_proxy_settings", False)
                add_pref("network.proxy.socks", parsed_host)
                add_pref("network.proxy.socks_port", parsed_port)
                add_pref("network.proxy.socks_version", 4 if scheme in ("socks4", "socks4a") else 5)
                add_pref("network.proxy.socks_remote_dns", True)
            else:
                add_pref("network.proxy.http", parsed_host)
                add_pref("network.proxy.http_port", parsed_port)
                add_pref("network.proxy.ssl", parsed_host)
                add_pref("network.proxy.ssl_port", parsed_port)
                add_pref("network.proxy.share_proxy_settings", True)
                add_pref("network.proxy.socks", "")
                add_pref("network.proxy.socks_port", 0)

    if not proxy_configured:
        add_pref("network.proxy.type", 5)
        add_pref("network.proxy.http", "")
        add_pref("network.proxy.http_port", 0)
        add_pref("network.proxy.ssl", "")
        add_pref("network.proxy.ssl_port", 0)
        add_pref("network.proxy.socks", "")
        add_pref("network.proxy.socks_port", 0)

    (target / "user.js").write_text("\n".join(lines) + "\n", encoding="utf-8")
