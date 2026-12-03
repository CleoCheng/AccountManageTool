"""Offline phone-handoff QR code utilities & WinForms floating dialog.

Ports ``PhoneQrCodeService`` and ``HudPhoneQrForm`` for desktop environments
without a webcam (e.g., PrivateID / Google age verification face scan).
"""

from __future__ import annotations

from dataclasses import dataclass
from io import BytesIO
import re
from typing import Callable
from urllib.parse import urlparse


@dataclass(frozen=True)
class HandoffGuide:
    kind: str
    badge_text: str
    instruction_text: str


_BLOCKED_SCHEMES = (
    "chrome://",
    "about:",
    "edge://",
    "file://",
    "javascript:",
    "data:",
)


def normalize_handoff_url(raw: str | None) -> str | None:
    """Normalize a raw browser address-bar / clipboard URL into a scannable HTTP(S) URL."""
    if not raw or not raw.strip():
        return None
    candidate = raw.strip().strip("\"'<>").strip()
    if not candidate:
        return None
    low = candidate.lower()
    if any(low.startswith(prefix) for prefix in _BLOCKED_SCHEMES):
        return None
    if "://" not in candidate:
        if any(ch.isspace() for ch in candidate):
            return None
        host_part = candidate.split("/", 1)[0]
        if "." not in host_part or host_part.startswith(".") or host_part.endswith("."):
            return None
        candidate = "https://" + candidate
    try:
        parsed = urlparse(candidate)
    except Exception:
        return None
    if parsed.scheme.lower() not in ("http", "https") or not parsed.netloc:
        return None
    return candidate


def classify_verification_url(url: str | None) -> HandoffGuide:
    u = (url or "").lower()
    if "privateid.com" in u or "age-estimate" in u:
        return HandoffGuide(
            "privateid_age",
            "📷 检测到 PrivateID 人脸年龄验证（电脑无摄像头 → 已切换手机处理）",
            "1. 用手机自带相机扫描下方二维码，并在 Safari / Chrome 中打开（勿用微信内置浏览器）\n"
            "2. 在手机上允许摄像头权限完成人脸扫描（无需在手机登录此谷歌账号）\n"
            "3. 手机提示通过后，点下方「回到谷歌年龄验证页」刷新即可生效",
        )
    if "myaccount.google.com/age-verification" in u:
        return HandoffGuide(
            "google_age",
            "🎂 Google 年龄验证页（请先点进自拍验证，或直接扫码在手机处理）",
            "提示：若在电脑端点击「自拍验证」后跳转到了无法打开摄像头的 PrivateID 页面，"
            "点下方「🔄 重新抓取当前页」即可生成免登录手机自拍二维码。",
        )
    return HandoffGuide(
        "generic",
        "📱 手机扫码接力处理当前页面",
        "1. 使用手机相机扫描下方二维码，在 Safari / Chrome 中打开当前链接\n"
        "2. 也可在下方输入框粘贴任意验证链接，二维码会实时更新",
    )


def is_camera_verification_window_title(window_title: str | None) -> bool:
    if not window_title or not window_title.strip():
        return False
    low = window_title.lower()
    return "privateid" in low or "face scan" in low


def render_qr_png_bytes(
    content: str, pixels_per_module: int = 6, border_modules: int = 4
) -> bytes:
    """Render an offline QR code image as PNG bytes using qrcode + Pillow."""
    text = (content or "").strip()
    if not text:
        raise ValueError("QR code content cannot be empty.")
    module_px = max(2, min(16, int(pixels_per_module)))
    border = max(2, min(8, int(border_modules)))

    import qrcode

    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=module_px,
        border=border,
    )
    qr.add_data(text)
    qr.make(fit=True)
    img = qr.make_image(fill_color="black", back_color="white").convert("RGB")
    buf = BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


class HudPhoneQrForm:
    """Floating WinForms card rendering an offline phone-handoff QR code."""

    GOOGLE_AGE_URL = "https://myaccount.google.com/age-verification"

    def __init__(
        self,
        email: str,
        anchor_point: tuple[int, int],
        initial_url: str | None,
        recapture_url_fn: Callable[[], str | None],
        open_url_fn: Callable[[str], None] | None = None,
        on_closed_fn: Callable[[], None] | None = None,
    ) -> None:
        from System.Drawing import (
            Color,
            ContentAlignment,
            Font,
            FontStyle,
            Graphics,
            GraphicsUnit,
            Point,
            Size,
        )
        from System.Windows.Forms import (
            BorderStyle,
            Button,
            Clipboard,
            Cursors,
            DockStyle,
            FlatStyle,
            FlowDirection,
            FlowLayoutPanel,
            Form,
            FormBorderStyle,
            FormStartPosition,
            Label,
            Padding,
            Panel,
            PictureBox,
            PictureBoxSizeMode,
            Screen,
            TextBox,
            Timer,
        )

        from src.login_tools_strip import (
            _bind_rounded_shape,
            _sanitize_gdi_text,
            _win32_drag_window,
        )

        self._recapture_url_fn = recapture_url_fn
        self._open_url_fn = open_url_fn
        self._on_closed_fn = on_closed_fn
        self._updating_text = False
        self._closed = False
        self._qr_image = None

        form = Form()
        form.FormBorderStyle = getattr(FormBorderStyle, "None")
        form.StartPosition = FormStartPosition.Manual
        form.TopMost = True
        form.ShowInTaskbar = False
        form.BackColor = Color.FromArgb(15, 23, 42)
        form.ForeColor = Color.FromArgb(241, 245, 249)
        form.Font = Font("Microsoft YaHei UI", 8.75, FontStyle.Regular)
        self.form = form

        dpi_scale = max(1.0, float(form.DeviceDpi or 96) / 96.0)
        form_w = round(436 * dpi_scale)
        form_h = round(592 * dpi_scale)
        form.Size = Size(form_w, form_h)

        # Position cleanly below anchor within working area
        wa = Screen.FromPoint(Point(int(anchor_point[0]), int(anchor_point[1]))).WorkingArea
        px = max(wa.Left + 8, min(int(anchor_point[0]), wa.Right - form_w - 8))
        py = max(wa.Top + 8, min(int(anchor_point[1]), wa.Bottom - form_h - 8))
        form.Location = Point(px, py)

        root = Panel()
        root.Dock = DockStyle.Fill
        root.BackColor = Color.FromArgb(15, 23, 42)
        root.Padding = Padding(round(14 * dpi_scale), round(10 * dpi_scale), round(14 * dpi_scale), round(12 * dpi_scale))
        _bind_rounded_shape(root, round(14 * dpi_scale), Color.FromArgb(99, 102, 241))

        def enable_drag(ctrl):
            def _down(_s, me):
                from System.Windows.Forms import MouseButtons

                if me.Button == MouseButtons.Left:
                    _win32_drag_window(int(form.Handle))

            ctrl.MouseDown += _down

        enable_drag(root)

        # 1. Header
        header = Panel()
        header.Dock = DockStyle.Top
        header.Height = round(48 * dpi_scale)
        header.BackColor = Color.Transparent
        enable_drag(header)

        lbl_title = Label()
        lbl_title.AutoSize = True
        lbl_title.Location = Point(0, 0)
        lbl_title.Text = _sanitize_gdi_text("📱 手机扫码接力处理")
        lbl_title.Font = Font("Microsoft YaHei UI", 9.75, FontStyle.Bold)
        lbl_title.ForeColor = Color.FromArgb(224, 231, 255)
        enable_drag(lbl_title)

        lbl_email = Label()
        lbl_email.AutoSize = True
        lbl_email.Location = Point(0, round(24 * dpi_scale))
        lbl_email.Text = _sanitize_gdi_text(email or "")
        lbl_email.Font = Font("Consolas", 8.5, FontStyle.Regular)
        lbl_email.ForeColor = Color.FromArgb(148, 163, 184)
        enable_drag(lbl_email)

        btn_close = Button()
        btn_close.Text = "×"
        btn_close.Size = Size(round(28 * dpi_scale), round(26 * dpi_scale))
        btn_close.Location = Point(form_w - round(56 * dpi_scale), 0)
        btn_close.FlatStyle = FlatStyle.Flat
        btn_close.FlatAppearance.BorderSize = 1
        btn_close.FlatAppearance.BorderColor = Color.FromArgb(127, 29, 29)
        btn_close.BackColor = Color.FromArgb(69, 10, 10)
        btn_close.ForeColor = Color.FromArgb(252, 165, 165)
        btn_close.Cursor = Cursors.Hand
        btn_close.Click += lambda _s, _e: form.Close()

        header.Controls.Add(lbl_title)
        header.Controls.Add(lbl_email)
        header.Controls.Add(btn_close)

        # 2. Contextual Guide Card
        guide_card = Panel()
        guide_card.Dock = DockStyle.Top
        guide_card.Height = round(108 * dpi_scale)
        guide_card.BackColor = Color.FromArgb(30, 41, 59)
        guide_card.Padding = Padding(round(10 * dpi_scale), round(8 * dpi_scale), round(10 * dpi_scale), round(8 * dpi_scale))
        _bind_rounded_shape(guide_card, round(10 * dpi_scale), Color.FromArgb(71, 85, 105))

        lbl_badge = Label()
        lbl_badge.Dock = DockStyle.Top
        lbl_badge.Height = round(20 * dpi_scale)
        lbl_badge.Font = Font("Microsoft YaHei UI", 8.25, FontStyle.Bold)
        lbl_badge.ForeColor = Color.FromArgb(254, 243, 199)
        lbl_badge.AutoEllipsis = True
        self._lbl_badge = lbl_badge

        lbl_steps = Label()
        lbl_steps.Dock = DockStyle.Fill
        lbl_steps.Font = Font("Microsoft YaHei UI", 7.8, FontStyle.Regular)
        lbl_steps.ForeColor = Color.FromArgb(203, 213, 225)
        lbl_steps.Padding = Padding(0, round(4 * dpi_scale), 0, 0)
        self._lbl_steps = lbl_steps

        guide_card.Controls.Add(lbl_steps)
        guide_card.Controls.Add(lbl_badge)

        # 3. Centered White QR Card
        qr_side = round(256 * dpi_scale)
        qr_host = Panel()
        qr_host.Dock = DockStyle.Top
        qr_host.Height = qr_side + round(16 * dpi_scale)
        qr_host.BackColor = Color.Transparent

        qr_card = Panel()
        qr_card.Size = Size(qr_side, qr_side)
        qr_card.Location = Point(max(0, (form_w - round(28 * dpi_scale) - qr_side) // 2), round(8 * dpi_scale))
        qr_card.BackColor = Color.White
        qr_card.Padding = Padding(round(8 * dpi_scale))
        _bind_rounded_shape(qr_card, round(12 * dpi_scale), Color.FromArgb(226, 232, 240))

        pic_qr = PictureBox()
        pic_qr.Dock = DockStyle.Fill
        pic_qr.SizeMode = PictureBoxSizeMode.Zoom
        pic_qr.BackColor = Color.White
        self._pic_qr = pic_qr

        lbl_no_qr = Label()
        lbl_no_qr.Dock = DockStyle.Fill
        lbl_no_qr.TextAlign = ContentAlignment.MiddleCenter
        lbl_no_qr.ForeColor = Color.FromArgb(100, 116, 139)
        lbl_no_qr.Text = "暂无有效网址，请点「重新抓取」或粘贴链接"
        self._lbl_no_qr = lbl_no_qr

        qr_card.Controls.Add(pic_qr)
        qr_card.Controls.Add(lbl_no_qr)
        qr_host.Controls.Add(qr_card)

        # 4. Editable URL Input
        url_panel = Panel()
        url_panel.Dock = DockStyle.Top
        url_panel.Height = round(50 * dpi_scale)
        url_panel.BackColor = Color.Transparent

        lbl_url_hint = Label()
        lbl_url_hint.Dock = DockStyle.Top
        lbl_url_hint.Height = round(18 * dpi_scale)
        lbl_url_hint.Text = "当前接力链接（支持粘贴替换实时生成二维码）:"
        lbl_url_hint.Font = Font("Microsoft YaHei UI", 7.6, FontStyle.Regular)
        lbl_url_hint.ForeColor = Color.FromArgb(148, 163, 184)

        txt_url = TextBox()
        txt_url.Dock = DockStyle.Top
        txt_url.BorderStyle = BorderStyle.FixedSingle
        txt_url.BackColor = Color.FromArgb(30, 41, 59)
        txt_url.ForeColor = Color.FromArgb(241, 245, 249)
        txt_url.Font = Font("Consolas", 8.5, FontStyle.Regular)
        self._txt_url = txt_url

        url_panel.Controls.Add(txt_url)
        url_panel.Controls.Add(lbl_url_hint)

        # 5. Action Buttons Row
        action_flow = FlowLayoutPanel()
        action_flow.Dock = DockStyle.Top
        action_flow.Height = round(38 * dpi_scale)
        action_flow.FlowDirection = FlowDirection.LeftToRight
        action_flow.WrapContents = False
        action_flow.BackColor = Color.Transparent

        def make_action_btn(text: str, bg, fg, width: int):
            b = Button()
            b.Text = _sanitize_gdi_text(text)
            b.Size = Size(round(width * dpi_scale), round(30 * dpi_scale))
            b.Margin = Padding(0, round(4 * dpi_scale), round(6 * dpi_scale), 0)
            b.FlatStyle = FlatStyle.Flat
            b.FlatAppearance.BorderSize = 1
            b.FlatAppearance.BorderColor = Color.FromArgb(71, 85, 105)
            b.BackColor = bg
            b.ForeColor = fg
            b.Font = Font("Microsoft YaHei UI", 8.0, FontStyle.Bold)
            b.Cursor = Cursors.Hand
            return b

        btn_recapture = make_action_btn(
            "🔄 重新抓取当前页", Color.FromArgb(30, 64, 175), Color.White, 134
        )
        btn_copy_url = make_action_btn(
            "📋 复制链接", Color.FromArgb(51, 65, 85), Color.FromArgb(241, 245, 249), 98
        )
        btn_back_age = make_action_btn(
            "🎂 回到谷歌年龄验证", Color.FromArgb(6, 95, 70), Color.FromArgb(209, 250, 229), 152
        )

        def on_recapture(_s, _e):
            self._set_feedback("正在抓取当前浏览器页面链接...")
            try:
                url = self._recapture_url_fn()
            except Exception as ex:
                self._set_feedback(f"抓取失败: {ex}", warning=True)
                return
            if url:
                self.set_url(url, "✓ 已刷新当前页二维码，请用手机扫码")
            else:
                self._set_feedback("未能读取网址，请手动复制粘贴到上方框内", warning=True)

        def on_copy(_s, _e):
            val = normalize_handoff_url(txt_url.Text)
            if not val:
                self._set_feedback("⚠ 当前没有可复制的有效链接", warning=True)
                return
            try:
                Clipboard.SetDataObject(val, True, 4, 50)
                self._set_feedback("✓ 已复制接力链接到剪贴板")
            except Exception:
                self._set_feedback("⚠ 剪贴板写入失败", warning=True)

        def on_back_age(_s, _e):
            if callable(self._open_url_fn):
                self._open_url_fn(self.GOOGLE_AGE_URL)
                self._set_feedback("✓ 已在当前浏览器打开谷歌年龄验证页")

        btn_recapture.Click += on_recapture
        btn_copy_url.Click += on_copy
        btn_back_age.Click += on_back_age

        action_flow.Controls.Add(btn_recapture)
        action_flow.Controls.Add(btn_copy_url)
        action_flow.Controls.Add(btn_back_age)

        # 6. Feedback Status
        lbl_feedback = Label()
        lbl_feedback.Dock = DockStyle.Fill
        lbl_feedback.TextAlign = ContentAlignment.MiddleLeft
        lbl_feedback.Font = Font("Microsoft YaHei UI", 8.0, FontStyle.Regular)
        lbl_feedback.ForeColor = Color.FromArgb(110, 231, 183)
        lbl_feedback.AutoEllipsis = True
        self._lbl_feedback = lbl_feedback

        # Reverse DockStyle.Top order for clean visual stack
        root.Controls.Add(lbl_feedback)
        root.Controls.Add(action_flow)
        root.Controls.Add(url_panel)
        root.Controls.Add(qr_host)
        root.Controls.Add(guide_card)
        root.Controls.Add(header)
        form.Controls.Add(root)

        # Debounce timer when manually pasting/typing URL
        debounce_timer = Timer()
        debounce_timer.Interval = 220

        def on_debounce(_s, _e):
            debounce_timer.Stop()
            if self._closed or form.IsDisposed:
                return
            self._apply_url_text(txt_url.Text, update_textbox=False, feedback_message=None)

        debounce_timer.Tick += on_debounce

        def on_txt_changed(_s, _e):
            if self._updating_text:
                return
            debounce_timer.Stop()
            debounce_timer.Start()

        txt_url.TextChanged += on_txt_changed

        def on_closed(_s, _e):
            self._closed = True
            try:
                debounce_timer.Stop()
                debounce_timer.Dispose()
            except Exception:
                pass
            self._dispose_qr_image()
            if callable(self._on_closed_fn):
                try:
                    self._on_closed_fn()
                except Exception:
                    pass

        form.FormClosed += on_closed
        self.set_url(initial_url)

    def _dispose_qr_image(self) -> None:
        if self._qr_image is not None:
            try:
                self._pic_qr.Image = None
                self._qr_image.Dispose()
            except Exception:
                pass
            self._qr_image = None

    def _set_feedback(self, text: str, *, warning: bool = False) -> None:
        from System.Drawing import Color

        from src.login_tools_strip import _sanitize_gdi_text

        self._lbl_feedback.ForeColor = (
            Color.FromArgb(251, 191, 36) if warning else Color.FromArgb(110, 231, 183)
        )
        self._lbl_feedback.Text = _sanitize_gdi_text(text)

    def set_url(self, raw_url: str | None, feedback_message: str | None = None) -> None:
        self._apply_url_text(raw_url, update_textbox=True, feedback_message=feedback_message)

    def _apply_url_text(
        self, raw_url: str | None, *, update_textbox: bool, feedback_message: str | None
    ) -> None:
        from System.Drawing import Image
        from System.IO import MemoryStream

        from src.login_tools_strip import _sanitize_gdi_text

        normalized = normalize_handoff_url(raw_url)
        if update_textbox:
            self._updating_text = True
            try:
                self._txt_url.Text = normalized or (raw_url or "").strip()
            finally:
                self._updating_text = False

        guide = classify_verification_url(normalized or raw_url)
        self._lbl_badge.Text = _sanitize_gdi_text(guide.badge_text)
        self._lbl_steps.Text = _sanitize_gdi_text(guide.instruction_text)

        self._dispose_qr_image()
        if normalized:
            try:
                png_bytes = render_qr_png_bytes(normalized, pixels_per_module=6, border_modules=3)
                ms = MemoryStream(bytes(png_bytes))
                try:
                    img = Image.FromStream(ms)
                    # Clone via Bitmap so MemoryStream can be closed cleanly
                    from System.Drawing import Bitmap

                    bmp = Bitmap(img)
                    img.Dispose()
                finally:
                    ms.Dispose()
                self._qr_image = bmp
                self._pic_qr.Image = bmp
                self._pic_qr.Visible = True
                self._lbl_no_qr.Visible = False
                self._set_feedback(feedback_message or "✓ 二维码已就绪，请用手机相机扫码", warning=False)
                return
            except Exception as ex:
                self._set_feedback(f"⚠ 生成二维码失败: {ex}", warning=True)

        self._pic_qr.Visible = False
        self._lbl_no_qr.Visible = True
        self._set_feedback(
            feedback_message or "未识别到有效 http/https 链接，请在上方粘贴网址",
            warning=True,
        )


__all__ = [
    "HandoffGuide",
    "normalize_handoff_url",
    "classify_verification_url",
    "is_camera_verification_window_title",
    "render_qr_png_bytes",
    "HudPhoneQrForm",
]
