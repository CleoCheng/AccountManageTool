"""Native Windows UI Automation 3 (System.Windows.Automation) inspector, human SendInput actor,
and automated Google account hardening/maintenance runners.

Ports ``ChromeUiaAutomationService`` and the 7 UIA automation runners from
``FingerprintBrowserForm.cs``.
"""

from __future__ import annotations

from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import ctypes
from ctypes import wintypes
import hashlib
import random
import sys
import threading
import time
from typing import Any, Callable, Sequence
import urllib.request

from src.backup_codes_service import BackupCodesService
from src.browser_window import (
    INPUT_KEYBOARD,
    KEYEVENTF_KEYUP,
    _INPUT,
    _KEYBDINPUT,
    _MOUSEINPUT,
)
from src.google_reauth_planner import (
    CONTROL_TYPE_BUTTON,
    CONTROL_TYPE_CHECKBOX,
    CONTROL_TYPE_EDIT,
    CONTROL_TYPE_HYPERLINK,
    CONTROL_TYPE_TEXT,
    BrowserUiaPageSnapshot,
    GoogleReauthHistory,
    GoogleReauthPlanner,
    UiaNodeInfo,
    UiaTextNode,
)
from src.google_uia_planners import (
    BackupCodeAutoHistory,
    BackupCodeAutomationPlanner,
    DeviceKickAutomationPlanner,
    DeviceKickHistory,
    HumanInputMotionPlanner,
    PhoneChangeAutomationPlanner,
    PhoneChangeHistory,
    RecoveryEmailChangeAutomationPlanner,
    RecoveryEmailHistory,
    TwoFaRotateAutomationPlanner,
    TwoFaRotateHistory,
    TwoSvPhoneHistory,
    TwoSvPhoneReplaceAutomationPlanner,
)
from src.totp_service import get_current_and_next_code, normalize_secret

# Win32 constants
CONTROL_TYPE_COMBOBOX = 50003
CONTROL_TYPE_IMAGE = 50006
CONTROL_TYPE_LISTITEM = 50007
CONTROL_TYPE_LIST = 50008
CONTROL_TYPE_MENU = 50009
CONTROL_TYPE_MENUITEM = 50011
CONTROL_TYPE_SCROLLBAR = 50014
CONTROL_TYPE_CUSTOM = 50025
CONTROL_TYPE_GROUP = 50026
CONTROL_TYPE_DATAITEM = 50029
CONTROL_TYPE_DOCUMENT = 50030
CONTROL_TYPE_SEPARATOR = 50038

MAX_WALK_DEPTH = 40
MAX_WALK_NODES = 2200
MAX_WALK_SECONDS = 1.8

INPUT_MOUSE = 0
MOUSEEVENTF_LEFTDOWN = 0x0002
MOUSEEVENTF_LEFTUP = 0x0004
MOUSEEVENTF_WHEEL = 0x0800

VK_BACK = 0x08
VK_RETURN = 0x0D
VK_SHIFT = 0x10
VK_CONTROL = 0x11
VK_MENU = 0x12
VK_ESCAPE = 0x1B
VK_NEXT = 0x22  # Page Down
VK_HOME = 0x24
VK_LEFT = 0x25
VK_A = 0x41
VK_C = 0x43
VK_L = 0x4C
VK_V = 0x56

_SHORT_ACTION_BUTTON_NAMES = frozenset(
    x.lower()
    for x in (
        "Next", "Save", "Cancel", "Verify", "Done", "Confirm", "Get code", "Send", "Send code",
        "Continue", "Allow", "Not now", "Skip", "I understand",
        "下一步", "保存", "儲存", "取消", "验证", "驗證", "完成", "确认", "确定", "確定",
        "获取验证码", "发送验证码", "继续", "允许", "允許", "許可", "허용",
        "暂时不用", "暫時不用", "跳过", "跳過", "我了解",
    )
)

_PRUNE_LIST_NAME_HINTS = ("country", "select a country", "国家", "地区", "國家", "地區")

_uia_init_lock = threading.Lock()
_uia_ready: bool | None = None
_uia_mod: dict[str, Any] = {}


def _ensure_uia_loaded() -> bool:
    global _uia_ready
    if _uia_ready is not None:
        return _uia_ready
    with _uia_init_lock:
        if _uia_ready is not None:
            return _uia_ready
        if sys.platform != "win32":
            _uia_ready = False
            return False
        try:
            import clr

            clr.AddReference(
                r"C:\Windows\Microsoft.NET\Framework64\v4.0.30319\WPF\UIAutomationTypes.dll"
            )
            clr.AddReference(
                r"C:\Windows\Microsoft.NET\Framework64\v4.0.30319\WPF\UIAutomationClient.dll"
            )
            from System import IntPtr
            from System.Threading import ApartmentState, Thread as NetThread, ThreadStart
            from System.Windows.Automation import (
                AutomationElement,
                ControlType,
                InvokePattern,
                TogglePattern,
                ToggleState,
                TreeWalker,
                ValuePattern,
            )

            _uia_mod.update(
                {
                    "IntPtr": IntPtr,
                    "ApartmentState": ApartmentState,
                    "NetThread": NetThread,
                    "ThreadStart": ThreadStart,
                    "AutomationElement": AutomationElement,
                    "ControlType": ControlType,
                    "InvokePattern": InvokePattern,
                    "TogglePattern": TogglePattern,
                    "ToggleState": ToggleState,
                    "TreeWalker": TreeWalker,
                    "ValuePattern": ValuePattern,
                }
            )
            _uia_ready = True
        except Exception:
            _uia_ready = False
        return bool(_uia_ready)


def _run_on_mta(fn: Callable[[], Any]) -> Any:
    if not _ensure_uia_loaded():
        return None
    ApartmentState = _uia_mod["ApartmentState"]
    NetThread = _uia_mod["NetThread"]
    ThreadStart = _uia_mod["ThreadStart"]

    try:
        if NetThread.CurrentThread.GetApartmentState() == ApartmentState.MTA:
            return fn()
    except Exception:
        pass

    result_box: dict[str, Any] = {"val": None, "err": None}

    def _entry() -> None:
        try:
            result_box["val"] = fn()
        except Exception as exc:
            result_box["err"] = exc

    t = NetThread(ThreadStart(_entry))
    t.IsBackground = True
    t.SetApartmentState(ApartmentState.MTA)
    t.Start()
    t.Join()
    if result_box["err"] is not None:
        raise result_box["err"]
    return result_box["val"]


# ---------------------------------------------------------------------------
# Pure helpers (cross-platform testable)
# ---------------------------------------------------------------------------


def should_prune_subtree_node(
    control_type_id: int, is_offscreen: bool, name: str | None
) -> bool:
    if control_type_id in (
        CONTROL_TYPE_COMBOBOX,
        CONTROL_TYPE_MENU,
        CONTROL_TYPE_MENUITEM,
        CONTROL_TYPE_SCROLLBAR,
        CONTROL_TYPE_IMAGE,
        CONTROL_TYPE_SEPARATOR,
    ):
        return True
    if control_type_id == CONTROL_TYPE_LIST:
        if is_offscreen:
            return True
        low = (name or "").lower()
        return any(k in low for k in _PRUNE_LIST_NAME_HINTS)
    if control_type_id == CONTROL_TYPE_LISTITEM:
        return bool(is_offscreen)
    return False


def _is_short_action_button_name(name: str | None) -> bool:
    if not name or len(name) > 32:
        return False
    return name.strip().lower() in _SHORT_ACTION_BUTTON_NAMES


def _normalize_ws(text: str | None) -> str:
    if not text or not text.strip():
        return ""
    return " ".join(text.replace("\r\n", " ").replace("\r", " ").replace("\n", " ").split())


def _looks_like_url(val: str | None) -> bool:
    if not val or not val.strip():
        return False
    s = val.strip().lower()
    return (
        s.startswith(("http://", "https://"))
        or "myaccount.google.com" in s
        or "accounts.google.com" in s
        or ("." in s and "/" in s and " " not in s)
    )


# ---------------------------------------------------------------------------
# Win32 window & input primitives
# ---------------------------------------------------------------------------


def _get_user32():
    if sys.platform != "win32":
        return None
    u32 = ctypes.WinDLL("user32", use_last_error=False)
    return u32


def read_window_title(hwnd: int) -> str:
    if sys.platform != "win32" or not hwnd:
        return ""
    try:
        u32 = _get_user32()
        length = u32.GetWindowTextLengthW(int(hwnd))
        if length <= 0:
            return ""
        buf = ctypes.create_unicode_buffer(length + 2)
        read = u32.GetWindowTextW(int(hwnd), buf, length + 2)
        return buf.value if read > 0 else ""
    except Exception:
        return ""


def get_window_rect(hwnd: int) -> tuple[int, int, int, int] | None:
    if sys.platform != "win32" or not hwnd:
        return None
    try:
        rect = wintypes.RECT()
        if _get_user32().GetWindowRect(int(hwnd), ctypes.byref(rect)):
            return (rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top)
    except Exception:
        pass
    return None


def get_foreground_hwnd() -> int:
    if sys.platform != "win32":
        return 0
    try:
        return int(_get_user32().GetForegroundWindow() or 0)
    except Exception:
        return 0


def set_foreground_hwnd(hwnd: int) -> bool:
    if sys.platform != "win32" or not hwnd:
        return False
    try:
        u32 = _get_user32()
        if u32.IsIconic(int(hwnd)):
            u32.ShowWindow(int(hwnd), 9)
        return bool(u32.SetForegroundWindow(int(hwnd)))
    except Exception:
        return False


def is_chromium_hwnd(hwnd: int) -> bool:
    if sys.platform != "win32" or not hwnd:
        return False
    try:
        buf = ctypes.create_unicode_buffer(64)
        n = _get_user32().GetClassNameW(int(hwnd), buf, 64)
        return n > 0 and buf.value.startswith(("Chrome_WidgetWin_", "MozillaWindowClass"))
    except Exception:
        return False


def get_cursor_pos() -> tuple[int, int]:
    if sys.platform != "win32":
        return (0, 0)
    pt = wintypes.POINT()
    if _get_user32().GetCursorPos(ctypes.byref(pt)):
        return (int(pt.x), int(pt.y))
    return (0, 0)


def set_cursor_pos(x: int, y: int) -> None:
    if sys.platform == "win32":
        _get_user32().SetCursorPos(int(x), int(y))


def _send_inputs(inputs: list[_INPUT]) -> None:
    if sys.platform != "win32" or not inputs:
        return
    u32 = _get_user32()
    arr = (_INPUT * len(inputs))(*inputs)
    u32.SendInput(len(inputs), arr, ctypes.sizeof(_INPUT))


def send_single_vk(vk: int) -> None:
    if sys.platform != "win32":
        return
    u32 = _get_user32()
    scan = u32.MapVirtualKeyW(vk, 0)
    down = _INPUT(type=INPUT_KEYBOARD)
    down.U.ki = _KEYBDINPUT(wVk=vk, wScan=scan, dwFlags=0, time=0, dwExtraInfo=0)
    up = _INPUT(type=INPUT_KEYBOARD)
    up.U.ki = _KEYBDINPUT(wVk=vk, wScan=scan, dwFlags=KEYEVENTF_KEYUP, time=0, dwExtraInfo=0)
    _send_inputs([down])
    time.sleep(0.025)
    _send_inputs([up])


def send_modifier_combo(mod_vk: int, key_vk: int) -> None:
    if sys.platform != "win32":
        return
    u32 = _get_user32()
    mod_scan = u32.MapVirtualKeyW(mod_vk, 0)
    key_scan = u32.MapVirtualKeyW(key_vk, 0)
    d0 = _INPUT(type=INPUT_KEYBOARD)
    d0.U.ki = _KEYBDINPUT(wVk=mod_vk, wScan=mod_scan, dwFlags=0, time=0, dwExtraInfo=0)
    d1 = _INPUT(type=INPUT_KEYBOARD)
    d1.U.ki = _KEYBDINPUT(wVk=key_vk, wScan=key_scan, dwFlags=0, time=0, dwExtraInfo=0)
    _send_inputs([d0, d1])
    time.sleep(0.025)
    u0 = _INPUT(type=INPUT_KEYBOARD)
    u0.U.ki = _KEYBDINPUT(wVk=key_vk, wScan=key_scan, dwFlags=KEYEVENTF_KEYUP, time=0, dwExtraInfo=0)
    u1 = _INPUT(type=INPUT_KEYBOARD)
    u1.U.ki = _KEYBDINPUT(wVk=mod_vk, wScan=mod_scan, dwFlags=KEYEVENTF_KEYUP, time=0, dwExtraInfo=0)
    _send_inputs([u0, u1])


def _get_clipboard_text() -> tuple[bool, str]:
    try:
        from System.Windows.Forms import Clipboard

        if Clipboard.ContainsText():
            return (True, Clipboard.GetText() or "")
    except Exception:
        pass
    return (False, "")


def _set_clipboard_text(text: str) -> bool:
    try:
        from System.Windows.Forms import Clipboard

        if not text:
            Clipboard.Clear()
            return True
        Clipboard.SetDataObject(text, True, 4, 50)
        return True
    except Exception:
        return False


# ---------------------------------------------------------------------------
# UIA Element Readers & Tree Walker
# ---------------------------------------------------------------------------


def _read_rect(el) -> tuple[int, int, int, int]:
    try:
        r = el.Current.BoundingRectangle
        if not r.IsEmpty and r.Width > 0 and r.Height > 0:
            return (int(round(r.Left)), int(round(r.Top)), int(round(r.Width)), int(round(r.Height)))
    except Exception:
        pass
    return (0, 0, 0, 0)


def _read_value(el) -> str:
    try:
        ValuePattern = _uia_mod["ValuePattern"]
        ok, pat = el.TryGetCurrentPattern(ValuePattern.Pattern, None)
        if ok and pat is not None:
            return pat.Current.Value or ""
    except Exception:
        pass
    return ""


def _read_toggle_state(el) -> bool | None:
    try:
        TogglePattern = _uia_mod["TogglePattern"]
        ToggleState = _uia_mod["ToggleState"]
        ok, pat = el.TryGetCurrentPattern(TogglePattern.Pattern, None)
        if ok and pat is not None:
            return pat.Current.ToggleState == ToggleState.On
    except Exception:
        pass
    return None


def _has_child_element(el, walker) -> bool:
    try:
        return walker.GetFirstChild(el) is not None
    except Exception:
        return False


def _build_accessible_name(root_el, walker) -> str:
    parts: list[str] = []
    start_t = time.monotonic()
    visited = 0

    def _collect(el, depth: int) -> None:
        nonlocal visited
        if depth > 6 or len(parts) >= 12 or visited >= 64 or (time.monotonic() - start_t) >= 0.06:
            return
        try:
            child = walker.GetFirstChild(el)
        except Exception:
            return
        while child is not None:
            if len(parts) >= 12 or visited >= 64 or (time.monotonic() - start_t) >= 0.06:
                break
            visited += 1
            try:
                cur = child.Current
                if not cur.IsOffscreen:
                    n = _normalize_ws(cur.Name)
                    if n and n not in (">", "\u203a"):
                        if not parts or parts[-1] != n:
                            parts.append(n)
                    else:
                        _collect(child, depth + 1)
                child = walker.GetNextSibling(child)
            except Exception:
                break

    _collect(root_el, 0)
    return " ".join(parts)


def _walk_subtree(
    root_el,
    walker,
    start_depth: int,
    start_t: float,
    visited_box: list[int],
    visitor: Callable[[Any, int, int], bool],
    *,
    max_nodes: int = MAX_WALK_NODES,
    max_secs: float = MAX_WALK_SECONDS,
    parent_is_list: bool = False,
) -> None:
    if start_depth > MAX_WALK_DEPTH or visited_box[0] >= max_nodes or (time.monotonic() - start_t) >= max_secs:
        return
    try:
        child = walker.GetFirstChild(root_el)
    except Exception:
        return
    sibling_idx = 0
    while child is not None:
        if (parent_is_list and sibling_idx >= 36) or visited_box[0] >= max_nodes or (time.monotonic() - start_t) >= max_secs:
            break
        sibling_idx += 1
        visited_box[0] += 1
        try:
            descend = bool(visitor(child, start_depth + 1, visited_box[0]))
        except Exception:
            descend = False

        if descend and start_depth + 1 < MAX_WALK_DEPTH and visited_box[0] < max_nodes and (time.monotonic() - start_t) < max_secs:
            try:
                child_is_list = child.Current.ControlType.Id == CONTROL_TYPE_LIST
            except Exception:
                child_is_list = False
            _walk_subtree(
                child,
                walker,
                start_depth + 1,
                start_t,
                visited_box,
                visitor,
                max_nodes=max_nodes,
                max_secs=max_secs,
                parent_is_list=child_is_list,
            )
        try:
            child = walker.GetNextSibling(child)
        except Exception:
            break


def _run_tail_portal_rescue(scope_root, walker, visitor, visited_box: list[int]) -> None:
    try:
        last1 = walker.GetLastChild(scope_root)
        if last1 is None:
            return
        rescue_start = time.monotonic()
        _walk_subtree(
            last1, walker, 1, rescue_start, visited_box, visitor,
            max_nodes=visited_box[0] + 600, max_secs=0.6,
        )
        last2 = walker.GetLastChild(last1)
        if last2 is not None:
            _walk_subtree(
                last2, walker, 2, rescue_start, visited_box, visitor,
                max_nodes=visited_box[0] + 300, max_secs=0.6,
            )
    except Exception:
        pass


def _find_search_scope_root(root_el, walker, include_whole_window_fallback: bool) -> tuple[Any, str]:
    best_doc = None
    best_area = -1
    found_url = ""
    start_t = time.monotonic()
    visited = [0]

    def _visit(el, depth: int, _order: int) -> bool:
        nonlocal best_doc, best_area, found_url
        if depth > 8:
            return False
        cur = el.Current
        ct = cur.ControlType.Id
        if ct == CONTROL_TYPE_DOCUMENT:
            if not cur.IsOffscreen:
                rx, ry, rw, rh = _read_rect(el)
                if rw >= 150 and rh >= 100:
                    area = rw * rh
                    if area > best_area:
                        best_doc = el
                        best_area = area
            return False
        if ct == CONTROL_TYPE_EDIT and not found_url and not cur.IsPassword:
            name = cur.Name or ""
            val = _read_value(el)
            looks_addr = bool(name) and any(
                k in name.lower() for k in ("address and search", "地址栏", "地址和搜索")
            )
            if (looks_addr and val.strip()) or _looks_like_url(val):
                found_url = val.strip()
        return True

    _walk_subtree(root_el, walker, 0, start_t, visited, _visit)
    if best_doc is not None:
        return (best_doc, found_url)
    return (root_el if include_whole_window_fallback else None, found_url)


def _find_best_matching_live_element(scope_root, walker, target: UiaNodeInfo):
    best = None
    best_tier = 999
    best_dist = 1e18
    has_name = bool(target.name)
    has_auto_id = bool(target.automation_id)
    tx = target.rect[0] + target.rect[2] / 2.0
    ty = target.rect[1] + target.rect[3] / 2.0
    has_rect = target.rect[2] > 0 and target.rect[3] > 0

    def _visit(el, _depth: int, _order: int) -> bool:
        nonlocal best, best_tier, best_dist
        cur = el.Current
        ct = cur.ControlType.Id
        is_off = bool(cur.IsOffscreen)
        is_en = bool(cur.IsEnabled)
        name = _normalize_ws(cur.Name)
        if should_prune_subtree_node(ct, is_off, name):
            return False
        if ct != target.control_type_id or not is_en or is_off:
            return True
        live_aid = cur.AutomationId or ""
        aid_ok = has_auto_id and live_aid == target.automation_id
        name_ok = has_name and name.lower() == target.name.lower()
        if not name_ok and has_name and (not name or name in (">", "\u203a")):
            if _build_accessible_name(el, walker).lower() == target.name.lower():
                name_ok = True
        rect = _read_rect(el)
        cx = rect[0] + rect[2] / 2.0
        cy = rect[1] + rect[3] / 2.0
        dist = ((cx - tx) ** 2 + (cy - ty) ** 2) ** 0.5 if has_rect else 0.0
        rect_ok = has_rect and dist <= 28.0
        if not name_ok and not aid_ok and not rect_ok:
            return True
        tier = 0 if (name_ok or aid_ok) else 1
        if best is None or tier < best_tier or (tier == best_tier and dist < best_dist):
            best = el
            best_tier = tier
            best_dist = dist
        return True

    visited = [0]
    start_t = time.monotonic()
    _walk_subtree(scope_root, walker, 0, start_t, visited, _visit)
    if best is None or visited[0] >= MAX_WALK_NODES or (time.monotonic() - start_t) >= MAX_WALK_SECONDS:
        _run_tail_portal_rescue(scope_root, walker, _visit, visited)
    return best


def inspect_browser_page(
    browser_hwnd: int, include_whole_window_fallback: bool = False
) -> BrowserUiaPageSnapshot:
    window_title = read_window_title(browser_hwnd)
    if not browser_hwnd or sys.platform != "win32":
        return BrowserUiaPageSnapshot(window_title=window_title)

    def _work() -> BrowserUiaPageSnapshot:
        AutomationElement = _uia_mod["AutomationElement"]
        TreeWalker = _uia_mod["TreeWalker"]
        IntPtr = _uia_mod["IntPtr"]
        try:
            root = AutomationElement.FromHandle(IntPtr(int(browser_hwnd)))
        except Exception:
            return BrowserUiaPageSnapshot(window_title=window_title)
        if root is None:
            return BrowserUiaPageSnapshot(window_title=window_title)
        walker = TreeWalker.ControlViewWalker
        scope_root, address_url = _find_search_scope_root(root, walker, include_whole_window_fallback)
        has_doc_tree = scope_root is not None
        if scope_root is None:
            return BrowserUiaPageSnapshot(
                window_title=window_title,
                address_bar_url=address_url,
                has_document_tree=False,
            )

        text_lines: list[str] = []
        text_nodes: list[UiaTextNode] = []
        buttons: list[UiaNodeInfo] = []
        inputs: list[UiaNodeInfo] = []
        seen_btn_keys: set[str] = set()
        seen_inp_keys: set[str] = set()
        last_line = ""

        def _visit(el, depth: int, order: int) -> bool:
            nonlocal last_line
            cur = el.Current
            ct = cur.ControlType.Id
            is_off = bool(cur.IsOffscreen)
            is_en = bool(cur.IsEnabled)
            name = _normalize_ws(cur.Name)
            if should_prune_subtree_node(ct, is_off, name):
                return False

            if not is_off and name and ct != CONTROL_TYPE_EDIT:
                if ct in (CONTROL_TYPE_TEXT, CONTROL_TYPE_BUTTON, CONTROL_TYPE_HYPERLINK, CONTROL_TYPE_LISTITEM, CONTROL_TYPE_DATAITEM):
                    if not _has_child_element(el, walker):
                        if name != last_line:
                            text_lines.append(name)
                            text_nodes.append(UiaTextNode(name, order))
                            last_line = name

            std_click = (
                ct in (CONTROL_TYPE_BUTTON, CONTROL_TYPE_HYPERLINK, CONTROL_TYPE_CHECKBOX)
                or (ct == CONTROL_TYPE_LISTITEM and bool(cur.IsKeyboardFocusable))
            )
            custom_click = False
            if not std_click and ct in (CONTROL_TYPE_GROUP, CONTROL_TYPE_CUSTOM) and is_en and not is_off:
                if bool(cur.IsKeyboardFocusable):
                    if not name:
                        name = _build_accessible_name(el, walker)
                    custom_click = _is_short_action_button_name(name)

            if (std_click or custom_click) and is_en and not is_off:
                if not name or name in (">", "\u203a"):
                    synth = _build_accessible_name(el, walker)
                    if synth:
                        name = synth
                if name:
                    is_checked = _read_toggle_state(el) if ct == CONTROL_TYPE_CHECKBOX else None
                    rect = _read_rect(el)
                    dkey = f"{ct}|{name}|{is_checked}|{rect}"
                    if dkey not in seen_btn_keys:
                        seen_btn_keys.add(dkey)
                        buttons.append(
                            UiaNodeInfo(
                                control_type_id=ct,
                                name=name,
                                automation_id=cur.AutomationId or "",
                                value="",
                                is_password=False,
                                is_enabled=is_en,
                                is_offscreen=is_off,
                                has_keyboard_focus=False,
                                rect=rect,
                                order_index=order,
                                is_checked=is_checked,
                            )
                        )
            elif ct == CONTROL_TYPE_EDIT and is_en and not is_off:
                rect = _read_rect(el)
                aid = cur.AutomationId or ""
                dkey = f"{name}|{aid}|{rect}"
                if dkey not in seen_inp_keys:
                    seen_inp_keys.add(dkey)
                    is_pwd = bool(cur.IsPassword)
                    inputs.append(
                        UiaNodeInfo(
                            control_type_id=ct,
                            name=name,
                            automation_id=aid,
                            value="" if is_pwd else _read_value(el),
                            is_password=is_pwd,
                            is_enabled=is_en,
                            is_offscreen=is_off,
                            has_keyboard_focus=bool(cur.HasKeyboardFocus),
                            rect=rect,
                            order_index=order,
                        )
                    )
            return True

        visited = [0]
        start_t = time.monotonic()
        _walk_subtree(scope_root, walker, 0, start_t, visited, _visit)
        elapsed_ms = int((time.monotonic() - start_t) * 1000)
        truncated = visited[0] >= MAX_WALK_NODES or (time.monotonic() - start_t) >= MAX_WALK_SECONDS
        if truncated:
            _run_tail_portal_rescue(scope_root, walker, _visit, visited)

        return BrowserUiaPageSnapshot(
            window_title=window_title,
            address_bar_url=address_url,
            has_document_tree=has_doc_tree,
            combined_document_text="\n".join(text_lines),
            buttons=buttons,
            inputs=inputs,
            text_nodes=text_nodes,
            walked_node_count=visited[0],
            walk_elapsed_ms=elapsed_ms,
            walk_truncated=truncated,
        )

    try:
        res = _run_on_mta(_work)
        return res if isinstance(res, BrowserUiaPageSnapshot) else BrowserUiaPageSnapshot(window_title=window_title)
    except Exception:
        return BrowserUiaPageSnapshot(window_title=window_title)


def try_read_active_browser_url_and_title(browser_hwnd: int) -> tuple[str, str]:
    """Read active Chrome/Edge address bar URL + window title quickly via UIA without stealing focus."""
    title = read_window_title(browser_hwnd)
    if not browser_hwnd or sys.platform != "win32":
        return ("", title)

    def _work() -> str:
        AutomationElement = _uia_mod["AutomationElement"]
        TreeWalker = _uia_mod["TreeWalker"]
        IntPtr = _uia_mod["IntPtr"]
        try:
            root = AutomationElement.FromHandle(IntPtr(int(browser_hwnd)))
        except Exception:
            return ""
        if root is None:
            return ""
        _, url = _find_search_scope_root(root, TreeWalker.ControlViewWalker, False)
        return url

    try:
        url = _run_on_mta(_work) or ""
        return (str(url), title)
    except Exception:
        return ("", title)


def try_invoke_node(
    browser_hwnd: int, target: UiaNodeInfo, include_whole_window_fallback: bool = False
) -> bool:
    if not browser_hwnd or target is None or sys.platform != "win32":
        return False

    def _work() -> bool:
        AutomationElement = _uia_mod["AutomationElement"]
        TreeWalker = _uia_mod["TreeWalker"]
        InvokePattern = _uia_mod["InvokePattern"]
        IntPtr = _uia_mod["IntPtr"]
        root = AutomationElement.FromHandle(IntPtr(int(browser_hwnd)))
        if root is None:
            return False
        walker = TreeWalker.ControlViewWalker
        scope_root, _ = _find_search_scope_root(root, walker, include_whole_window_fallback)
        if scope_root is None:
            return False
        match = _find_best_matching_live_element(scope_root, walker, target)
        if match is None:
            return False
        ok, pat = match.TryGetCurrentPattern(InvokePattern.Pattern, None)
        if ok and pat is not None:
            pat.Invoke()
            return True
        return False

    try:
        return bool(_run_on_mta(_work))
    except Exception:
        return False


def try_focus_input_node(
    browser_hwnd: int, target: UiaNodeInfo, include_whole_window_fallback: bool = False
) -> tuple[bool, tuple[int, int, int, int]]:
    if not browser_hwnd or target is None or sys.platform != "win32":
        return (False, (0, 0, 0, 0))

    def _work():
        AutomationElement = _uia_mod["AutomationElement"]
        TreeWalker = _uia_mod["TreeWalker"]
        IntPtr = _uia_mod["IntPtr"]
        root = AutomationElement.FromHandle(IntPtr(int(browser_hwnd)))
        if root is None:
            return (False, target.rect)
        walker = TreeWalker.ControlViewWalker
        scope_root, _ = _find_search_scope_root(root, walker, include_whole_window_fallback)
        if scope_root is None:
            return (False, target.rect)
        match = _find_best_matching_live_element(scope_root, walker, target)
        if match is None:
            return (False, target.rect)
        rect = _read_rect(match)
        if rect[2] <= 0 or rect[3] <= 0:
            rect = target.rect
        match.SetFocus()
        return (True, rect)

    try:
        return _run_on_mta(_work) or (False, target.rect)
    except Exception:
        return (False, target.rect)


def try_get_live_node_rect(
    browser_hwnd: int, target: UiaNodeInfo, include_whole_window_fallback: bool = False
) -> tuple[int, int, int, int]:
    if not browser_hwnd or target is None or sys.platform != "win32":
        return (0, 0, 0, 0)

    def _work():
        AutomationElement = _uia_mod["AutomationElement"]
        TreeWalker = _uia_mod["TreeWalker"]
        IntPtr = _uia_mod["IntPtr"]
        root = AutomationElement.FromHandle(IntPtr(int(browser_hwnd)))
        if root is None:
            return target.rect
        walker = TreeWalker.ControlViewWalker
        scope_root, _ = _find_search_scope_root(root, walker, include_whole_window_fallback)
        if scope_root is None:
            return target.rect
        match = _find_best_matching_live_element(scope_root, walker, target)
        if match is None:
            return target.rect
        rect = _read_rect(match)
        return rect if (rect[2] > 0 and rect[3] > 0) else target.rect

    try:
        return _run_on_mta(_work) or target.rect
    except Exception:
        return target.rect


def try_read_input_node_value(
    browser_hwnd: int, target: UiaNodeInfo, include_whole_window_fallback: bool = False
) -> tuple[bool, str, tuple[int, int, int, int]]:
    if not browser_hwnd or target is None or sys.platform != "win32":
        return (False, "", (0, 0, 0, 0))

    def _work():
        AutomationElement = _uia_mod["AutomationElement"]
        TreeWalker = _uia_mod["TreeWalker"]
        IntPtr = _uia_mod["IntPtr"]
        root = AutomationElement.FromHandle(IntPtr(int(browser_hwnd)))
        if root is None:
            return (False, "", target.rect)
        walker = TreeWalker.ControlViewWalker
        scope_root, _ = _find_search_scope_root(root, walker, include_whole_window_fallback)
        if scope_root is None:
            return (False, "", target.rect)
        match = _find_best_matching_live_element(scope_root, walker, target)
        if match is None:
            return (False, "", target.rect)
        rect = _read_rect(match)
        if rect[2] <= 0 or rect[3] <= 0:
            rect = target.rect
        return (True, _read_value(match), rect)

    try:
        return _run_on_mta(_work) or (False, "", target.rect)
    except Exception:
        return (False, "", target.rect)


# ---------------------------------------------------------------------------
# Human Motion & Automation Executor
# ---------------------------------------------------------------------------


def _sleep_cancelable(seconds: float, cancel_event: threading.Event | None) -> bool:
    if seconds <= 0:
        return not (cancel_event and cancel_event.is_set())
    if cancel_event is not None:
        return not cancel_event.wait(seconds)
    time.sleep(seconds)
    return True


def _human_pause(min_ms: int, max_ms: int, cancel_event: threading.Event | None) -> bool:
    return _sleep_cancelable(random.randint(min_ms, max_ms) / 1000.0, cancel_event)


class ChromeAutomationRunner:
    """Thread-safe controller executing Chrome/Edge UIA automation flows for an account."""

    def __init__(
        self,
        db,
        account_id: int,
        find_hwnd_fn: Callable[[], int],
        open_url_fn: Callable[[str], None],
        *,
        on_progress: Callable[[str, str, bool], None] | None = None,
        on_account_updated: Callable[[dict], None] | None = None,
        on_task_state_changed: Callable[[str], None] | None = None,
    ) -> None:
        self._db = db
        self._account_id = int(account_id)
        self._find_hwnd = find_hwnd_fn
        self._open_url = open_url_fn
        self._on_progress = on_progress
        self._on_account_updated = on_account_updated
        self._on_task_state_changed = on_task_state_changed
        self._lock = threading.Lock()
        self._active_task = ""
        self._cancel_event: threading.Event | None = None

    @property
    def active_task(self) -> str:
        with self._lock:
            return self._active_task

    def cancel(self) -> None:
        with self._lock:
            ev = self._cancel_event
        if ev is not None:
            ev.set()

    def _begin_task(self, kind: str) -> threading.Event | None:
        with self._lock:
            if self._active_task:
                return None
            ev = threading.Event()
            self._active_task = kind
            self._cancel_event = ev
        if self._on_task_state_changed:
            try:
                self._on_task_state_changed(kind)
            except Exception:
                pass
        return ev

    def _end_task(self) -> None:
        with self._lock:
            self._active_task = ""
            self._cancel_event = None
        if self._on_task_state_changed:
            try:
                self._on_task_state_changed("")
            except Exception:
                pass

    def _report(self, task_kind: str, msg: str, warn: bool = False) -> None:
        if self._on_progress:
            try:
                self._on_progress(task_kind, msg, warn)
            except Exception:
                pass

    def _click_point_safely(
        self, hwnd: int, rect: tuple[int, int, int, int], ct: threading.Event
    ) -> bool:
        wrect = get_window_rect(hwnd)
        if not hwnd or not wrect or rect[2] <= 0 or rect[3] <= 0:
            return False
        pt = HumanInputMotionPlanner.pick_natural_target_point(rect)
        wx, wy, ww, wh = wrect
        if pt[0] <= wx or pt[0] >= wx + ww or pt[1] <= wy or pt[1] >= wy + wh:
            return False
        if not is_chromium_hwnd(get_foreground_hwnd()):
            set_foreground_hwnd(hwnd)
            if not _human_pause(75, 130, ct):
                return False
        else:
            if not _human_pause(25, 55, ct):
                return False
        if not is_chromium_hwnd(get_foreground_hwnd()):
            return False

        start_pt = get_cursor_pos()
        for px, py in HumanInputMotionPlanner.build_bezier_mouse_path(start_pt, pt):
            if ct.is_set() or not is_chromium_hwnd(get_foreground_hwnd()):
                return False
            set_cursor_pos(px, py)
            if not _sleep_cancelable(random.randint(6, 12) / 1000.0, ct):
                return False

        if not _human_pause(40, 85, ct):
            return False
        down = _INPUT(type=INPUT_MOUSE)
        down.U.mi = _MOUSEINPUT(dx=0, dy=0, mouseData=0, dwFlags=MOUSEEVENTF_LEFTDOWN, time=0, dwExtraInfo=0)
        _send_inputs([down])
        _human_pause(32, 68, ct)
        up = _INPUT(type=INPUT_MOUSE)
        up.U.mi = _MOUSEINPUT(dx=0, dy=0, mouseData=0, dwFlags=MOUSEEVENTF_LEFTUP, time=0, dwExtraInfo=0)
        _send_inputs([up])
        _human_pause(45, 90, ct)
        return True

    def _invoke_or_click(
        self, hwnd: int, target: UiaNodeInfo, ct: threading.Event, prefer_invoke: bool = False
    ) -> bool:
        if not _human_pause(90, 180, ct):
            return False
        if prefer_invoke and try_invoke_node(hwnd, target):
            _human_pause(120, 220, ct)
            return True
        live_rect = try_get_live_node_rect(hwnd, target)
        if live_rect[2] <= 0 or live_rect[3] <= 0:
            live_rect = target.rect
        if live_rect[2] > 0 and live_rect[3] > 0 and self._click_point_safely(hwnd, live_rect, ct):
            return True
        return try_invoke_node(hwnd, target)

    def _paste_preserving_clipboard(
        self, value: str, is_secret: bool, ct: threading.Event
    ) -> None:
        had_prev, prev_text = _get_clipboard_text()
        if _set_clipboard_text(value):
            _sleep_cancelable(0.035, ct)
            send_modifier_combo(VK_CONTROL, VK_V)
            _sleep_cancelable(0.075, ct)
        if is_secret:
            if had_prev and prev_text:
                _set_clipboard_text(prev_text)
            else:
                _set_clipboard_text("")
        elif had_prev and prev_text:
            _set_clipboard_text(prev_text)

    def _focus_type_and_submit(
        self,
        hwnd: int,
        input_node: UiaNodeInfo,
        value: str,
        *,
        is_secret: bool,
        press_enter: bool,
        ct: threading.Event,
        is_phone: bool = False,
    ) -> bool:
        if not value or ct.is_set():
            return False
        if not _human_pause(140, 240, ct):
            return False
        if not is_chromium_hwnd(get_foreground_hwnd()):
            set_foreground_hwnd(hwnd)
            if not _human_pause(75, 130, ct):
                return False

        if not is_secret:
            found, pre_val, _ = try_read_input_node_value(hwnd, input_node)
            if found and HumanInputMotionPlanner.does_input_value_match_expected(pre_val, value, is_phone=is_phone):
                if press_enter and is_chromium_hwnd(get_foreground_hwnd()):
                    _human_pause(180, 300, ct)
                    send_single_vk(VK_RETURN)
                return True

        live_rect = try_get_live_node_rect(hwnd, input_node)
        if live_rect[2] <= 0 or live_rect[3] <= 0:
            live_rect = input_node.rect
        clicked = (live_rect[2] > 0 and live_rect[3] > 0) and self._click_point_safely(hwnd, live_rect, ct)
        if not clicked:
            focused, fb_rect = try_focus_input_node(hwnd, input_node)
            if not focused and fb_rect[2] > 0:
                self._click_point_safely(hwnd, fb_rect, ct)

        if not is_chromium_hwnd(get_foreground_hwnd()):
            return False
        if not _human_pause(90, 170, ct):
            return False
        send_modifier_combo(VK_CONTROL, VK_A)
        _human_pause(40, 80, ct)
        send_single_vk(VK_BACK)
        _human_pause(65, 120, ct)
        self._paste_preserving_clipboard(value, is_secret, ct)

        verified = True
        if not is_secret:
            _human_pause(200, 340, ct)
            found, read_val, _ = try_read_input_node_value(hwnd, input_node)
            if found and not HumanInputMotionPlanner.does_input_value_match_expected(read_val, value, is_phone=is_phone):
                focused, fb_rect = try_focus_input_node(hwnd, input_node)
                if not focused and fb_rect[2] > 0:
                    self._click_point_safely(hwnd, fb_rect, ct)
                send_modifier_combo(VK_CONTROL, VK_A)
                _human_pause(45, 85, ct)
                send_single_vk(VK_BACK)
                _human_pause(80, 130, ct)
                self._paste_preserving_clipboard(value, is_secret, ct)
                _human_pause(220, 360, ct)
                f2, v2, _ = try_read_input_node_value(hwnd, input_node)
                if f2 and v2.strip() and not HumanInputMotionPlanner.does_input_value_match_expected(v2, value, is_phone=is_phone):
                    verified = False

        if verified and press_enter and is_chromium_hwnd(get_foreground_hwnd()):
            _human_pause(220, 380, ct)
            send_single_vk(VK_RETURN)
        return verified

    def _scroll_down(self, hwnd: int, ct: threading.Event) -> None:
        if not is_chromium_hwnd(get_foreground_hwnd()):
            set_foreground_hwnd(hwnd)
            _human_pause(75, 130, ct)
        if not is_chromium_hwnd(get_foreground_hwnd()):
            return
        wrect = get_window_rect(hwnd)
        if not wrect or wrect[2] < 240 or wrect[3] < 240:
            send_single_vk(VK_NEXT)
            return
        wx, wy, ww, wh = wrect
        set_cursor_pos(wx + int(ww * 0.96), wy + int(wh * 0.52))
        _human_pause(35, 65, ct)
        for _ in range(5):
            if ct.is_set() or not is_chromium_hwnd(get_foreground_hwnd()):
                break
            wheel = _INPUT(type=INPUT_MOUSE)
            wheel.U.mi = _MOUSEINPUT(
                dx=0, dy=0, mouseData=(-120) & 0xFFFFFFFF, dwFlags=MOUSEEVENTF_WHEEL, time=0, dwExtraInfo=0
            )
            _send_inputs([wheel])
            _sleep_cancelable(random.randint(32, 59) / 1000.0, ct)

    def _scroll_to_top(self, hwnd: int, ct: threading.Event) -> None:
        wrect = get_window_rect(hwnd)
        if not is_chromium_hwnd(get_foreground_hwnd()):
            set_foreground_hwnd(hwnd)
            _human_pause(75, 130, ct)
        if wrect and wrect[2] >= 240:
            self._click_point_safely(
                hwnd,
                (wrect[0] + int(wrect[2] * 0.96), wrect[1] + int(wrect[3] * 0.45), 4, 4),
                ct,
            )
        if is_chromium_hwnd(get_foreground_hwnd()):
            send_modifier_combo(VK_CONTROL, VK_HOME)
            _human_pause(35, 65, ct)
            send_single_vk(VK_HOME)

    def _navigate_back(self, hwnd: int, back_node: UiaNodeInfo | None, ct: threading.Event) -> None:
        if back_node is not None and self._invoke_or_click(hwnd, back_node, ct):
            return
        set_foreground_hwnd(hwnd)
        _sleep_cancelable(0.07, ct)
        if is_chromium_hwnd(get_foreground_hwnd()):
            send_modifier_combo(VK_MENU, VK_LEFT)

    def _sync_totp_clock_from_google(self) -> int:
        try:
            req = urllib.request.Request("https://accounts.google.com/", method="HEAD")
            with urllib.request.urlopen(req, timeout=6) as resp:
                date_hdr = resp.headers.get("Date")
                if date_hdr:
                    srv = parsedate_to_datetime(date_hdr)
                    if srv.tzinfo is None:
                        srv = srv.replace(tzinfo=timezone.utc)
                    delta = int(round((srv - datetime.now(timezone.utc)).total_seconds()))
                    settings = self._db.get_app_settings_dto()
                    self._db.save_preferences_dto(
                        delta,
                        settings.get("defaultExportTemplate") or "{email}----{password}----{twoFaSecret}",
                        bool(settings.get("smartTotpCopy", True)),
                        bool(settings.get("maskSensitiveFields", True)),
                        bool(settings.get("maskEmailAccount", False)),
                    )
                    return delta
        except Exception:
            pass
        return 0

    def _execute_reauth_step(
        self,
        hwnd: int,
        task_kind: str,
        action: str,
        target: UiaNodeInfo | None,
        submit: UiaNodeInfo | None,
        acc: dict,
        reauth: GoogleReauthHistory,
        ct: threading.Event,
    ) -> GoogleReauthHistory:
        now = datetime.now(timezone.utc)
        if action == "ClickChallengeOption" and target is not None:
            if self._invoke_or_click(hwnd, target, ct):
                reauth.challenge_option_clicks += 1
                reauth.last_challenge_option_click_utc = now
        elif action == "FillPassword" and target is not None:
            if self._focus_type_and_submit(hwnd, target, acc.get("password") or "", is_secret=True, press_enter=True, ct=ct):
                reauth.password_attempts += 1
                reauth.last_password_attempt_utc = now
        elif action in ("FillEmail", "FillAccountEmail") and target is not None:
            if self._focus_type_and_submit(hwnd, target, acc.get("email") or acc.get("account") or "", is_secret=False, press_enter=True, ct=ct):
                reauth.email_attempts += 1
                reauth.last_email_attempt_utc = now
        elif action in ("FillTotp", "FillOldTotp") and target is not None:
            secret = normalize_secret(acc.get("twoFaSecret") or acc.get("secret_key") or "")
            offset = int((self._db.get_app_settings_dto() or {}).get("totpOffsetSeconds") or 0)
            cur, nxt, rem, _ = get_current_and_next_code(secret, offset)
            if cur:
                code = cur
                if rem <= 3 and nxt:
                    self._report(task_kind, "⏳ 2FA即将刷新，等待下一周期自动填入...", False)
                    _sleep_cancelable(rem + random.uniform(0.32, 0.62), ct)
                    offset = int((self._db.get_app_settings_dto() or {}).get("totpOffsetSeconds") or 0)
                    fresh_cur, _, _, _ = get_current_and_next_code(secret, offset)
                    code = fresh_cur if (fresh_cur and fresh_cur != cur) else nxt
                if self._focus_type_and_submit(hwnd, target, code, is_secret=False, press_enter=True, ct=ct):
                    reauth.totp_attempts += 1
                    reauth.last_totp_attempt_utc = now
        elif action == "FillRecoveryEmail" and target is not None:
            rec = acc.get("recoveryEmail") or acc.get("recovery_email") or ""
            if rec and self._focus_type_and_submit(hwnd, target, rec, is_secret=False, press_enter=True, ct=ct):
                reauth.recovery_email_attempts += 1
                reauth.last_recovery_email_attempt_utc = now
        return reauth

    def _save_and_notify(self, payload: dict) -> dict | None:
        updated = self._db.quick_update_credentials_dto(payload)
        if isinstance(updated, dict) and self._on_account_updated:
            try:
                self._on_account_updated(updated)
            except Exception:
                pass
        return updated

    def _update_security_flags(
        self,
        *,
        status: str | None = None,
        sec_pwd: bool | None = None,
        sec_recovery: bool | None = None,
        sec_2fa: bool | None = None,
        sec_devices: bool | None = None,
    ) -> dict | None:
        acc = self._db.get_account_dto(self._account_id) or {}
        eff_pwd = bool(acc.get("secPwdChanged")) if sec_pwd is None else bool(sec_pwd)
        eff_rec = bool(acc.get("secRecoveryChanged")) if sec_recovery is None else bool(sec_recovery)
        eff_2fa = bool(acc.get("sec2faReset")) if sec_2fa is None else bool(sec_2fa)
        eff_dev = bool(acc.get("secDevicesCleared")) if sec_devices is None else bool(sec_devices)
        eff_status = status or (
            "secured"
            if (eff_pwd and eff_rec and eff_2fa and eff_dev)
            else ("partial" if (eff_pwd or eff_rec or eff_2fa or eff_dev) else str(acc.get("securityStatus") or "partial"))
        )
        updated = self._db.quick_update_security_dto(
            self._account_id, eff_status, eff_pwd, eff_rec, eff_2fa, eff_dev
        )
        if isinstance(updated, dict) and self._on_account_updated:
            try:
                self._on_account_updated(updated)
            except Exception:
                pass
        return updated

    # ------------------------------------------------------------------
    # Concrete Task Core Loops
    # ------------------------------------------------------------------

    def _run_backup_codes_core(self, ct: threading.Event, task_kind: str = "BackupCodes") -> tuple[bool, int, bool, str]:
        hwnd = self._find_hwnd()
        if not hwnd:
            return (False, 0, False, "未检测到已打开的浏览器窗口")
        target_url = GoogleReauthPlanner.with_english_locale(BackupCodesService.GOOGLE_BACKUP_CODES_PAGE_URL)
        snap0 = inspect_browser_page(hwnd)
        if not GoogleReauthPlanner.is_my_account_path(snap0.address_bar_url, "backup-codes"):
            self._report(task_kind, "🤖 正在打开 Google 安全码页面...", False)
            self._open_url(target_url)
            _human_pause(1400, 1900, ct)

        history = BackupCodeAutoHistory()
        last_msg = ""
        deadline = time.monotonic() + 180.0
        while not ct.is_set() and time.monotonic() < deadline:
            hwnd = self._find_hwnd()
            if not hwnd:
                if not _sleep_cancelable(0.6, ct):
                    break
                continue
            acc = self._db.get_account_dto(self._account_id) or {}
            snap = inspect_browser_page(hwnd)
            now = datetime.now(timezone.utc)
            dec = BackupCodeAutomationPlanner.decide_next_action(
                snap,
                bool(acc.get("email")),
                bool(acc.get("password")),
                bool(normalize_secret(acc.get("twoFaSecret") or "")),
                history,
                now,
                target_email=acc.get("email"),
            )
            if dec.action == "WaitingForPage" and BackupCodeAutomationPlanner.looks_like_needs_2fa_setup(snap.address_bar_url, snap.combined_document_text):
                history.consecutive_needs_2fa_setup_polls += 1
                dec = BackupCodeAutomationPlanner.decide_next_action(
                    snap, bool(acc.get("email")), bool(acc.get("password")), bool(normalize_secret(acc.get("twoFaSecret") or "")), history, now, target_email=acc.get("email")
                )
            else:
                history.consecutive_needs_2fa_setup_polls = 0

            if dec.status_message and dec.status_message != last_msg:
                last_msg = dec.status_message
                self._report(task_kind, dec.status_message, dec.action in ("NeedsManualVerification", "Needs2FaSetup"))

            if dec.action == "SaveVisibleCodes":
                parsed = dec.parsed_codes
                self._save_and_notify(
                    {
                        "id": self._account_id,
                        "backupCodes": parsed.formatted,
                        "changeNote": f"全自动UI抓取安全码({len(parsed.codes)}组)",
                        "googleConfirmed": True,
                    }
                )
                return (True, len(parsed.codes), False, f"✓ 已全自动获取并保存 {len(parsed.codes)} 组 8 位安全码！")
            if dec.action == "Needs2FaSetup":
                return (False, 0, False, dec.status_message)
            if dec.action == "ClickGetBackupCodes" and dec.target_node:
                if self._invoke_or_click(hwnd, dec.target_node, ct):
                    history.get_codes_clicks += 1
                    history.last_get_codes_click_utc = datetime.now(timezone.utc)
                _human_pause(950, 1450, ct)
                continue
            if dec.action in ("ClickChallengeOption", "FillPassword", "FillTotp", "FillEmail"):
                self._execute_reauth_step(hwnd, task_kind, dec.action, dec.target_node, dec.submit_button, acc, history.reauth, ct)
                _human_pause(1400, 2100, ct)
                continue
            _human_pause(420, 620, ct)

        if ct.is_set():
            return (False, 0, True, "已停止自动获取安全码")
        return (False, 0, False, "⚠ 获取安全码超时，请检查浏览器页面状态")

    def _run_kick_devices_core(self, ct: threading.Event, *, force_nav: bool = False, task_kind: str = "KickDevices") -> tuple[bool, int, bool, str]:
        hwnd = self._find_hwnd()
        if not hwnd:
            return (False, 0, False, "未检测到已打开的浏览器窗口")
        target_url = GoogleReauthPlanner.with_english_locale(DeviceKickAutomationPlanner.GOOGLE_DEVICE_ACTIVITY_URL)
        snap0 = inspect_browser_page(hwnd)
        if force_nav or not DeviceKickAutomationPlanner.is_on_real_device_activity_overview(snap0):
            self._report(task_kind, "🤖 正在打开 Google 登录设备管理页...", False)
            self._open_url(target_url)
            _human_pause(1400, 1900, ct)

        history = DeviceKickHistory()
        last_msg = ""
        deadline = time.monotonic() + 240.0
        while not ct.is_set() and time.monotonic() < deadline:
            hwnd = self._find_hwnd()
            if not hwnd:
                if not _sleep_cancelable(0.6, ct):
                    break
                continue
            acc = self._db.get_account_dto(self._account_id) or {}
            snap = inspect_browser_page(hwnd)
            now = datetime.now(timezone.utc)
            dec = DeviceKickAutomationPlanner.decide_next_action(
                snap, bool(acc.get("email")), bool(acc.get("password")), bool(normalize_secret(acc.get("twoFaSecret") or "")), history, now, target_email=acc.get("email")
            )
            if dec.is_clean_overview_check:
                history.consecutive_clean_overview_polls += 1
            elif dec.action != "WaitingForPage":
                history.consecutive_clean_overview_polls = 0

            if dec.status_message and dec.status_message != last_msg:
                last_msg = dec.status_message
                self._report(task_kind, dec.status_message, dec.action == "NeedsManualVerification")

            if dec.action == "Completed":
                self._update_security_flags(sec_devices=True)
                return (True, history.signed_out_count, False, dec.status_message)

            if dec.action in ("ClickChallengeOption", "FillPassword", "FillTotp", "FillEmail"):
                self._execute_reauth_step(hwnd, task_kind, dec.action, dec.target_node, None, acc, history.reauth, ct)
                history.last_action_utc = datetime.now(timezone.utc)
                _human_pause(1200, 1800, ct)
                continue

            if dec.action == "ClickManageDevices" and dec.target_node:
                self._invoke_or_click(hwnd, dec.target_node, ct)
                history.last_action_utc = datetime.now(timezone.utc)
                _human_pause(1100, 1600, ct)
            elif dec.action == "ClickDeviceCard" and dec.target_node:
                self._invoke_or_click(hwnd, dec.target_node, ct)
                history.last_clicked_card_key = dec.card_visit_key or ""
                history.last_card_click_utc = datetime.now(timezone.utc)
                history.last_action_utc = history.last_card_click_utc
                history.detail_clicks_on_current_page = 0
                history.confirm_sign_out_clicked_on_current_page = False
                history.confirm_modal_ok_clicked_on_current_page = False
                _human_pause(900, 1300, ct)
            elif dec.action == "ClickExpandMore" and dec.target_node:
                self._invoke_or_click(hwnd, dec.target_node, ct)
                if dec.card_visit_key:
                    history.visited_card_keys.add(dec.card_visit_key)
                history.last_action_utc = datetime.now(timezone.utc)
                _human_pause(800, 1200, ct)
            elif dec.action == "ClickSignOut" and dec.target_node:
                self._invoke_or_click(hwnd, dec.target_node, ct, prefer_invoke=True)
                history.detail_clicks_on_current_page += 1
                history.last_action_utc = datetime.now(timezone.utc)
                _human_pause(700, 1100, ct)
            elif dec.action == "ConfirmSignOut" and dec.target_node:
                if self._invoke_or_click(hwnd, dec.target_node, ct, prefer_invoke=True):
                    history.signed_out_count += 1
                    history.confirm_sign_out_clicked_on_current_page = True
                history.last_action_utc = datetime.now(timezone.utc)
                _human_pause(900, 1400, ct)
            elif dec.action == "ConfirmModalOk" and dec.target_node:
                self._invoke_or_click(hwnd, dec.target_node, ct, prefer_invoke=True)
                history.confirm_modal_ok_clicked_on_current_page = True
                history.last_action_utc = datetime.now(timezone.utc)
                _human_pause(700, 1000, ct)
            elif dec.action == "NavigateBack":
                if history.last_clicked_card_key:
                    history.visited_card_keys.add(history.last_clicked_card_key)
                self._navigate_back(hwnd, dec.target_node, ct)
                history.detail_clicks_on_current_page = 0
                history.confirm_sign_out_clicked_on_current_page = False
                history.confirm_modal_ok_clicked_on_current_page = False
                history.last_action_utc = datetime.now(timezone.utc)
                _human_pause(900, 1300, ct)
            elif dec.action == "ScrollDown":
                sig = DeviceKickAutomationPlanner.build_viewport_signature(snap)
                if sig == history.last_scroll_viewport_signature:
                    history.unchanged_scroll_count += 1
                else:
                    history.unchanged_scroll_count = 0
                history.last_scroll_viewport_signature = sig
                self._scroll_down(hwnd, ct)
                history.scroll_attempts += 1
                history.total_scroll_count += 1
                history.security_scroll_count += 1
                history.last_action_utc = datetime.now(timezone.utc)
                _human_pause(550, 850, ct)
            elif dec.action == "ScrollToTop":
                self._scroll_to_top(hwnd, ct)
                history.verified_top_to_bottom_after_kick = True
                history.top_rescan_count += 1
                history.unchanged_scroll_count = 0
                history.last_action_utc = datetime.now(timezone.utc)
                _human_pause(650, 950, ct)
            else:
                _human_pause(420, 620, ct)

        return (False, history.signed_out_count, bool(ct.is_set()), "已停止自动踢设备" if ct.is_set() else "⚠ 踢除设备超时")

    def _run_change_phone_core(self, target_phone: str, ct: threading.Event, *, force_nav: bool = False, task_kind: str = "ChangePhone") -> tuple[bool, bool, str]:
        hwnd = self._find_hwnd()
        if not hwnd:
            return (False, False, "未检测到已打开的浏览器窗口")
        target_url = GoogleReauthPlanner.with_english_locale(PhoneChangeAutomationPlanner.GOOGLE_RECOVERY_PHONE_URL)
        snap0 = inspect_browser_page(hwnd)
        if force_nav or not GoogleReauthPlanner.is_my_account_path(snap0.address_bar_url, "signinoptions/rescuephone"):
            self._report(task_kind, "🤖 正在打开 Google 辅助手机设置页...", False)
            self._open_url(target_url)
            _human_pause(1400, 1900, ct)

        history = PhoneChangeHistory()
        last_msg = ""
        deadline = time.monotonic() + 300.0
        while not ct.is_set() and time.monotonic() < deadline:
            hwnd = self._find_hwnd()
            if not hwnd:
                if not _sleep_cancelable(0.6, ct):
                    break
                continue
            acc = self._db.get_account_dto(self._account_id) or {}
            snap = inspect_browser_page(hwnd)
            now = datetime.now(timezone.utc)
            dec = PhoneChangeAutomationPlanner.decide_next_action(
                snap, target_phone, bool(acc.get("email")), bool(acc.get("password")), bool(normalize_secret(acc.get("twoFaSecret") or "")), history, now, target_email=acc.get("email")
            )
            if dec.status_message and dec.status_message != last_msg:
                last_msg = dec.status_message
                self._report(task_kind, dec.status_message, dec.action in ("NeedsManualVerification", "PhoneRejectedError", "WaitForSmsVerification"))

            if dec.action == "SaveBoundPhone":
                self._save_and_notify({"id": self._account_id, "phoneNumber": target_phone, "changeNote": "全自动换绑辅助手机", "googleConfirmed": True})
                return (True, False, dec.status_message)
            if dec.action == "PhoneRejectedError":
                return (False, False, dec.status_message)
            if dec.action in ("ClickChallengeOption", "FillPassword", "FillTotp", "FillEmail"):
                self._execute_reauth_step(hwnd, task_kind, dec.action, dec.target_node, dec.submit_button, acc, history.reauth, ct)
                _human_pause(1300, 1900, ct)
                continue
            if dec.action == "WaitForSmsVerification" and dec.target_node and not history.sms_box_already_focused:
                try_focus_input_node(hwnd, dec.target_node)
                history.sms_box_already_focused = True
            elif dec.action == "FillPhoneNumber" and dec.target_node and dec.normalized_phone_to_type:
                if self._focus_type_and_submit(hwnd, dec.target_node, dec.normalized_phone_to_type, is_secret=False, press_enter=False, ct=ct, is_phone=True):
                    history.phone_fill_attempts += 1
                    history.last_phone_fill_utc = datetime.now(timezone.utc)
                    if dec.submit_button:
                        self._invoke_or_click(hwnd, dec.submit_button, ct)
                        history.submit_clicks += 1
                        history.last_submit_click_utc = datetime.now(timezone.utc)
            elif dec.action == "ClickActionButton" and dec.target_node:
                self._invoke_or_click(hwnd, dec.target_node, ct)
                now2 = datetime.now(timezone.utc)
                if dec.is_submit_click:
                    history.submit_clicks += 1
                    history.last_submit_click_utc = now2
                else:
                    history.edit_or_add_clicks += 1
                    history.last_edit_or_add_click_utc = now2
                _human_pause(900, 1400, ct)
                continue
            _human_pause(480, 720, ct)
        return (False, bool(ct.is_set()), "已停止自动换绑手机" if ct.is_set() else "⚠ 换绑辅助手机超时")

    def _run_replace_2sv_phone_core(self, target_phone: str, ct: threading.Event, *, force_nav: bool = False, task_kind: str = "Replace2SvPhone") -> tuple[bool, bool, str]:
        hwnd = self._find_hwnd()
        if not hwnd:
            return (False, False, "未检测到已打开的浏览器窗口")
        target_url = GoogleReauthPlanner.with_english_locale(TwoSvPhoneReplaceAutomationPlanner.GOOGLE_TWO_SV_PHONES_URL)
        snap0 = inspect_browser_page(hwnd)
        if force_nav or not GoogleReauthPlanner.is_my_account_path(snap0.address_bar_url, "two-step-verification/phone"):
            self._report(task_kind, "🤖 正在打开 Google 2FA 手机管理页...", False)
            self._open_url(target_url)
            _human_pause(1400, 1900, ct)

        history = TwoSvPhoneHistory()
        last_msg = ""
        deadline = time.monotonic() + 300.0
        while not ct.is_set() and time.monotonic() < deadline:
            hwnd = self._find_hwnd()
            if not hwnd:
                if not _sleep_cancelable(0.6, ct):
                    break
                continue
            acc = self._db.get_account_dto(self._account_id) or {}
            snap = inspect_browser_page(hwnd)
            now = datetime.now(timezone.utc)
            dec = TwoSvPhoneReplaceAutomationPlanner.decide_next_action(
                snap, target_phone, bool(acc.get("email")), bool(acc.get("password")), bool(normalize_secret(acc.get("twoFaSecret") or "")), history, now, target_email=acc.get("email")
            )
            if dec.status_message and dec.status_message != last_msg:
                last_msg = dec.status_message
                self._report(task_kind, dec.status_message, dec.action in ("NeedsManualVerification", "RejectedError", "WaitForSmsVerification"))

            if dec.action == "Completed":
                self._save_and_notify({"id": self._account_id, "phoneNumber": target_phone, "changeNote": "全自动换绑2FA手机", "googleConfirmed": True})
                return (True, False, dec.status_message)
            if dec.action == "RejectedError":
                return (False, False, dec.status_message)
            if dec.action in ("ClickChallengeOption", "FillPassword", "FillTotp", "FillEmail"):
                self._execute_reauth_step(hwnd, task_kind, dec.action, dec.target_node, dec.submit_button, acc, history.reauth, ct)
                _human_pause(1300, 1900, ct)
                continue
            if dec.action == "WaitForSmsVerification" and dec.target_node and not history.sms_box_already_focused:
                try_focus_input_node(hwnd, dec.target_node)
                history.sms_box_already_focused = True
            elif dec.action == "FillPhoneNumber" and dec.target_node and dec.normalized_phone_to_type:
                if self._focus_type_and_submit(hwnd, dec.target_node, dec.normalized_phone_to_type, is_secret=False, press_enter=False, ct=ct, is_phone=True):
                    history.phone_fill_attempts += 1
                    history.last_phone_fill_utc = datetime.now(timezone.utc)
                    if dec.submit_button:
                        self._invoke_or_click(hwnd, dec.submit_button, ct)
                        history.submit_clicks += 1
                        history.last_submit_click_utc = datetime.now(timezone.utc)
            elif dec.action == "ClickActionButton" and dec.target_node:
                self._invoke_or_click(hwnd, dec.target_node, ct)
                now2 = datetime.now(timezone.utc)
                if dec.is_turn_off_warning_cancel:
                    history.cancel_turn_off_triggered = True
                elif dec.is_remove_click:
                    history.remove_clicks += 1
                    history.last_remove_click_utc = now2
                elif dec.is_confirm_remove_click:
                    history.confirm_remove_clicks += 1
                    history.last_confirm_remove_click_utc = now2
                elif dec.is_get_code_click:
                    history.get_code_clicks += 1
                    history.last_get_code_click_utc = now2
                elif dec.is_submit_click:
                    history.submit_clicks += 1
                    history.last_submit_click_utc = now2
                else:
                    history.add_or_change_clicks += 1
                    history.last_add_or_change_click_utc = now2
                _human_pause(900, 1400, ct)
                continue
            _human_pause(480, 720, ct)
        return (False, bool(ct.is_set()), "已停止自动换绑 2FA 手机" if ct.is_set() else "⚠ 换绑 2FA 手机超时")

    def _run_change_recovery_email_core(self, target_recovery: str, ct: threading.Event, *, force_nav: bool = False, task_kind: str = "ChangeRecoveryEmail") -> tuple[bool, bool, str]:
        hwnd = self._find_hwnd()
        if not hwnd:
            return (False, False, "未检测到已打开的浏览器窗口")
        target_url = GoogleReauthPlanner.with_english_locale(RecoveryEmailChangeAutomationPlanner.GOOGLE_RECOVERY_EMAIL_URL)
        snap0 = inspect_browser_page(hwnd)
        if force_nav or not GoogleReauthPlanner.is_my_account_path(snap0.address_bar_url, "recovery/email"):
            self._report(task_kind, "🤖 正在打开 Google 辅助邮箱设置页...", False)
            self._open_url(target_url)
            _human_pause(1400, 1900, ct)

        history = RecoveryEmailHistory()
        last_msg = ""
        deadline = time.monotonic() + 300.0
        while not ct.is_set() and time.monotonic() < deadline:
            hwnd = self._find_hwnd()
            if not hwnd:
                if not _sleep_cancelable(0.6, ct):
                    break
                continue
            acc = self._db.get_account_dto(self._account_id) or {}
            snap = inspect_browser_page(hwnd)
            now = datetime.now(timezone.utc)
            dec = RecoveryEmailChangeAutomationPlanner.decide_next_action(
                snap, target_recovery, bool(acc.get("email")), bool(acc.get("password")), bool(normalize_secret(acc.get("twoFaSecret") or "")), history, now, target_email=acc.get("email")
            )
            if dec.status_message and dec.status_message != last_msg:
                last_msg = dec.status_message
                self._report(task_kind, dec.status_message, dec.action in ("NeedsManualVerification", "RejectedError", "WaitForEmailCodeVerification"))

            if dec.action == "SaveRecoveryEmail":
                self._save_and_notify({"id": self._account_id, "recoveryEmail": target_recovery, "changeNote": "全自动换绑辅助邮箱", "googleConfirmed": True})
                return (True, False, dec.status_message)
            if dec.action == "RejectedError":
                return (False, False, dec.status_message)
            if dec.action in ("ClickChallengeOption", "FillPassword", "FillTotp", "FillAccountEmail"):
                self._execute_reauth_step(hwnd, task_kind, dec.action, dec.target_node, dec.submit_button, acc, history.reauth, ct)
                _human_pause(1300, 1900, ct)
                continue
            if dec.action == "WaitForEmailCodeVerification" and dec.target_node and not history.email_code_box_already_focused:
                try_focus_input_node(hwnd, dec.target_node)
                history.email_code_box_already_focused = True
            elif dec.action == "FillRecoveryEmail" and dec.target_node:
                if self._focus_type_and_submit(hwnd, dec.target_node, target_recovery, is_secret=False, press_enter=False, ct=ct):
                    history.email_fill_attempts += 1
                    history.last_email_fill_utc = datetime.now(timezone.utc)
                    if dec.submit_button:
                        self._invoke_or_click(hwnd, dec.submit_button, ct)
                        history.submit_clicks += 1
                        history.last_submit_click_utc = datetime.now(timezone.utc)
            elif dec.action == "ClickActionButton" and dec.target_node:
                self._invoke_or_click(hwnd, dec.target_node, ct)
                now2 = datetime.now(timezone.utc)
                if dec.is_submit_click:
                    history.submit_clicks += 1
                    history.last_submit_click_utc = now2
                else:
                    history.edit_or_add_clicks += 1
                    history.last_edit_or_add_click_utc = now2
                _human_pause(900, 1400, ct)
                continue
            _human_pause(480, 720, ct)
        return (False, bool(ct.is_set()), "已停止自动换绑辅助邮箱" if ct.is_set() else "⚠ 换绑辅助邮箱超时")

    def _run_rotate_2fa_core(self, ct: threading.Event, task_kind: str = "RotateTwoFa") -> tuple[bool, bool, str]:
        hwnd = self._find_hwnd()
        if not hwnd:
            return (False, False, "未检测到已打开的浏览器窗口")
        target_url = GoogleReauthPlanner.with_english_locale(TwoFaRotateAutomationPlanner.GOOGLE_AUTHENTICATOR_URL)
        snap0 = inspect_browser_page(hwnd)
        if not GoogleReauthPlanner.is_my_account_path(snap0.address_bar_url, "two-step-verification/authenticator"):
            self._report(task_kind, "🤖 正在打开 Google 身份验证器管理页...", False)
            self._open_url(target_url)
            _human_pause(1400, 1900, ct)

        history = TwoFaRotateHistory()
        last_msg = ""
        deadline = time.monotonic() + 240.0
        while not ct.is_set() and time.monotonic() < deadline:
            hwnd = self._find_hwnd()
            if not hwnd:
                if not _sleep_cancelable(0.6, ct):
                    break
                continue
            acc = self._db.get_account_dto(self._account_id) or {}
            old_secret = normalize_secret(acc.get("twoFaSecret") or "")
            snap = inspect_browser_page(hwnd)
            now = datetime.now(timezone.utc)
            dec = TwoFaRotateAutomationPlanner.decide_next_action(
                snap, old_secret, bool(acc.get("email")), bool(acc.get("password")), bool(old_secret), history, now, target_email=acc.get("email")
            )
            if dec.action == "WaitingForPage" and BackupCodeAutomationPlanner.looks_like_needs_2fa_setup(snap.address_bar_url, snap.combined_document_text):
                history.consecutive_needs_2fa_setup_polls += 1
                dec = TwoFaRotateAutomationPlanner.decide_next_action(
                    snap, old_secret, bool(acc.get("email")), bool(acc.get("password")), bool(old_secret), history, now, target_email=acc.get("email")
                )
            else:
                history.consecutive_needs_2fa_setup_polls = 0

            if history.verify_code_submitted and "二次确认新 2FA" in dec.status_message:
                history.consecutive_post_verify_success_polls += 1

            if dec.status_message and dec.status_message != last_msg:
                last_msg = dec.status_message
                self._report(task_kind, dec.status_message, dec.action in ("NeedsManualVerification", "FailedError", "RetryWithClockSync"))

            if dec.action == "FailedError":
                return (False, False, dec.status_message)
            if dec.action == "SaveNewTwoFaAndFinish":
                if dec.target_node:
                    self._invoke_or_click(hwnd, dec.target_node, ct)
                new_sec = dec.extracted_secret or history.pending_new_secret
                if new_sec:
                    self._save_and_notify({"id": self._account_id, "twoFaSecret": new_sec, "changeNote": "全自动换绑并保存2FA", "googleConfirmed": True})
                    return (True, False, f"✓ 新 2FA 已换绑生效并保存（旧密钥已自动归档）：{new_sec}")
                return (False, False, "⚠ 未检测到有效的新 2FA 密钥")
            if dec.action in ("ClickChallengeOption", "FillPassword", "FillOldTotp", "FillEmail"):
                self._execute_reauth_step(hwnd, task_kind, dec.action, dec.target_node, dec.submit_button, acc, history.reauth, ct)
                _human_pause(1300, 1900, ct)
                continue
            if dec.action == "RetryWithClockSync":
                self._sync_totp_clock_from_google()
                history.clock_synced_on_error = True
                history.last_verify_submit_utc = datetime.min.replace(tzinfo=timezone.utc)
                _human_pause(450, 750, ct)
                continue
            if dec.action == "ClickStartChangeOrSetup" and dec.target_node:
                self._invoke_or_click(hwnd, dec.target_node, ct)
                history.start_button_clicks += 1
                history.last_start_button_click_utc = datetime.now(timezone.utc)
            elif dec.action == "ClickCantScan" and dec.target_node:
                self._invoke_or_click(hwnd, dec.target_node, ct)
                history.cant_scan_clicks += 1
                history.last_cant_scan_click_utc = datetime.now(timezone.utc)
            elif dec.action == "CaptureKeyAndClickNext" and dec.target_node and dec.extracted_secret:
                history.pending_new_secret = dec.extracted_secret
                self._invoke_or_click(hwnd, dec.target_node, ct)
                history.next_after_key_clicks += 1
                history.last_next_after_key_click_utc = datetime.now(timezone.utc)
            elif dec.action == "ClickBackToReadKey" and dec.target_node:
                self._invoke_or_click(hwnd, dec.target_node, ct)
            elif dec.action == "FillNewTotpAndVerify" and dec.target_node:
                sec = history.pending_new_secret or dec.extracted_secret or ""
                offset = int((self._db.get_app_settings_dto() or {}).get("totpOffsetSeconds") or 0)
                cur, nxt, rem, _ = get_current_and_next_code(sec, offset)
                code = cur
                if rem <= 3 and nxt:
                    self._report(task_kind, "⏳ 新 2FA 即将刷新，等待下一周期填入...", False)
                    _sleep_cancelable(rem + random.uniform(0.32, 0.62), ct)
                    offset = int((self._db.get_app_settings_dto() or {}).get("totpOffsetSeconds") or 0)
                    fresh_cur, _, _, _ = get_current_and_next_code(sec, offset)
                    code = fresh_cur if (fresh_cur and fresh_cur != cur) else nxt
                if code and self._focus_type_and_submit(hwnd, dec.target_node, code, is_secret=False, press_enter=True, ct=ct):
                    history.verify_code_submitted = True
                    history.verify_submit_attempts += 1
                    history.last_verify_submit_utc = datetime.now(timezone.utc)
            _human_pause(480, 720, ct)
        return (False, bool(ct.is_set()), "已停止自动换绑 2FA" if ct.is_set() else "⚠ 换绑 2FA 超时")

    # ------------------------------------------------------------------
    # Public Entrypoints
    # ------------------------------------------------------------------

    def run_auto_backup_codes(self) -> tuple[bool, int, bool, str]:
        ct = self._begin_task("BackupCodes")
        if ct is None:
            return (False, 0, False, "已有自动化任务在执行")
        try:
            res = self._run_backup_codes_core(ct)
            self._report("BackupCodes", res[3], not res[0])
            return res
        finally:
            self._end_task()

    def run_auto_kick_devices(self) -> tuple[bool, int, bool, str]:
        ct = self._begin_task("KickDevices")
        if ct is None:
            return (False, 0, False, "已有自动化任务在执行")
        try:
            res = self._run_kick_devices_core(ct)
            self._report("KickDevices", res[3], not res[0])
            return res
        finally:
            self._end_task()

    def run_auto_phone_change(self, target_phone: str) -> tuple[bool, bool, str]:
        ct = self._begin_task("ChangePhone")
        if ct is None:
            return (False, False, "已有自动化任务在执行")
        try:
            res = self._run_change_phone_core(target_phone, ct)
            self._report("ChangePhone", res[2], not res[0])
            return res
        finally:
            self._end_task()

    def run_auto_2sv_phone_replace(self, target_phone: str) -> tuple[bool, bool, str]:
        ct = self._begin_task("Replace2SvPhone")
        if ct is None:
            return (False, False, "已有自动化任务在执行")
        try:
            res = self._run_replace_2sv_phone_core(target_phone, ct)
            self._report("Replace2SvPhone", res[2], not res[0])
            return res
        finally:
            self._end_task()

    def run_auto_recovery_email_change(self, target_recovery: str) -> tuple[bool, bool, str]:
        ct = self._begin_task("ChangeRecoveryEmail")
        if ct is None:
            return (False, False, "已有自动化任务在执行")
        try:
            res = self._run_change_recovery_email_core(target_recovery, ct)
            self._report("ChangeRecoveryEmail", res[2], not res[0])
            return res
        finally:
            self._end_task()

    def run_auto_2fa_rotate(self) -> tuple[bool, bool, str]:
        ct = self._begin_task("RotateTwoFa")
        if ct is None:
            return (False, False, "已有自动化任务在执行")
        try:
            res = self._run_rotate_2fa_core(ct)
            self._report("RotateTwoFa", res[2], not res[0])
            return res
        finally:
            self._end_task()

    def run_auto_combined_harden(
        self, target_phone: str, target_recovery: str
    ) -> tuple[bool, bool, str]:
        ct = self._begin_task("CombinedHarden")
        if ct is None:
            return (False, False, "已有自动化任务在执行")
        try:
            eff_phone = (target_phone or "").strip() or (self._db.get_top_own_phones(1) or [""])[0]
            eff_email = (target_recovery or "").strip() or (self._db.get_top_own_recovery_emails(1) or [""])[0]
            if not eff_phone or not eff_email:
                msg = "⚠ 请先在预设或快速面板填入目标手机号与目标辅助邮箱"
                self._report("CombinedHarden", msg, True)
                return (False, False, msg)

            self._report("CombinedHarden", "[1/4 踢设备] 正在清理其他登录设备...", False)
            r1 = self._run_kick_devices_core(ct, force_nav=True, task_kind="CombinedHarden")
            if r1[2] or ct.is_set():
                return (False, True, "已在一键换绑 [1/4 踢设备] 阶段停止")
            if not r1[0]:
                return (False, False, f"[1/4 踢设备] 失败: {r1[3]}")
            _human_pause(2600, 4000, ct)

            self._report("CombinedHarden", "[2/4 辅助手机] 正在换绑辅助手机号...", False)
            r2 = self._run_change_phone_core(eff_phone, ct, force_nav=True, task_kind="CombinedHarden")
            if r2[1] or ct.is_set():
                return (False, True, "已在一键换绑 [2/4 辅助手机] 阶段停止")
            if not r2[0]:
                return (False, False, f"[2/4 辅助手机] 失败: {r2[2]}")
            _human_pause(2600, 4000, ct)

            self._report("CombinedHarden", "[3/4 2FA手机] 正在替换 2FA 手机号...", False)
            r3 = self._run_replace_2sv_phone_core(eff_phone, ct, force_nav=True, task_kind="CombinedHarden")
            if r3[1] or ct.is_set():
                return (False, True, "已在一键换绑 [3/4 2FA手机] 阶段停止")
            if not r3[0]:
                return (False, False, f"[3/4 2FA手机] 失败: {r3[2]}")
            _human_pause(2600, 4000, ct)

            self._report("CombinedHarden", "[4/4 辅助邮箱] 正在换绑辅助邮箱...", False)
            r4 = self._run_change_recovery_email_core(eff_email, ct, force_nav=True, task_kind="CombinedHarden")
            if r4[1] or ct.is_set():
                return (False, True, "已在一键换绑 [4/4 辅助邮箱] 阶段停止")
            if not r4[0]:
                return (False, False, f"[4/4 辅助邮箱] 失败: {r4[2]}")

            self._update_security_flags(status="secured", sec_recovery=True, sec_devices=True)
            msg = f"🎉 一键换绑 4 步全完成！设备已清退 · 手机→{eff_phone} · 辅邮→{eff_email}"
            self._report("CombinedHarden", msg, False)
            return (True, False, msg)
        finally:
            self._end_task()


__all__ = [
    "should_prune_subtree_node",
    "read_window_title",
    "inspect_browser_page",
    "try_read_active_browser_url_and_title",
    "try_invoke_node",
    "try_focus_input_node",
    "try_get_live_node_rect",
    "try_read_input_node_value",
    "ChromeAutomationRunner",
]
