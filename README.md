# 🔐 AccountManageTool · 全平台账号与凭据管家

仓库地址：[https://github.com/CleoCheng/AccountManageTool](https://github.com/CleoCheng/AccountManageTool)

一款轻量、100% 本地离线存储、支持 **ChatGPT、Google、Claude、域名邮箱、WorkBuddy、Qcoder** 及自定义平台的多账号凭据管理与多内核隔离浏览器工具。

> [!WARNING]
> **使用前请阅读文末「⚠️ 免责声明」。** 本项目仅供学习研究及管理您本人合法拥有的账号。

---

## ✨ 核心特性

- 📦 **智能导入与多格式解析**
  - 支持快递地址式粘贴识别：`----` 或 `|` 分隔格式（如 `账号----密码----2FA秘钥`）、6 段式 Google、带购买/停用日期与 `新2FA` 的多行块，自动修复跨行断行文本，支持单条拆解与一键批量导入。
  - 支持导入 Excel `.xlsx` / `.csv` 表格及压缩包归档批量解析（`parser.py`、`archive_import_service.py`）。
- 🔑 **原生 TOTP (2FA) 与备用码管理**
  - 内置离线 RFC 6238 TOTP 引擎，输入或粘贴 2FA 秘钥时**自动去除空格/连字符并转大写**；仅在 30 秒整点边界计算验证码，后台静置低 CPU 占用。
  - 支持 Google 一次性备用码解析、管理与使用追踪（`totp_service.py`、`backup_codes_service.py`）。
- 🛡️ **安全状态标记、订阅分级与「已售出」防护**
  - 独立标记 **「密码已改 / 初始密码」**、**「2FA已改 / 初始2FA」** 并保留初始 2FA 秘钥备份；支持动态自定义属性与平台绑定、自定义订阅等级（如 `蓝色Pro` / `金色Pro` / `Ultra`）及生命周期天数统计。
  - 新增 **`已售出` 状态防护**：标记为「已售出」的账号自动隐藏并阻断浏览器启动、OAuth 授权、外链分发与 HUD 入口，防止误触已交割账号。
- 🌐 **统一多内核紫盾纯原生浏览器（Zero-CDP / 零旧扩展注入）**
  - 全平台账号（ChatGPT、Google、Claude、域名邮箱、WorkBuddy、Qcoder 及自定义平台）统一采用紫盾纯原生多内核架构，彻底消除旧版 `fp_ext` 扩展注入与默认 CDP 调试端口暴露，账号档案关闭后自动清理历史扩展残留。
  - 支持 **Google Chrome、Microsoft Edge、🧬 Fingerprint-Chromium（`adryfish/fingerprint-chromium`）、🦊 Camoufox（`daijro/camoufox`，Firefox 底层 C++ 指纹伪装）及自定义内核**。
  - 设置页内置 **一键自动下载并部署** `Fingerprint-Chromium` 与 `Camoufox` 内核至 `data/kernels/`，支持全局默认引擎与 **单账号级独立内核切换**。
  - 每个账号拥有物理隔离的持久化配置目录（`data/browsers/acc_<id>` 与 `acc_<id>_camoufox`），杜绝跨号串 Cookie / 存储。
- 🧭 **外部紫盾领航栏（HUD）与 Google 账号养护工作台**
  - Windows 下启动账号浏览器后，WinForms 外部紫盾领航栏会自动停靠于前台浏览器内部顶部：支持全屏自适应、可拖拽迷你胶囊、极速改密/2FA 浮窗、HUD 内核切换、**离线手机扫码接力验证浮窗**（`hud_phone_qr.py`）与可选 **Google 扫码降级短信助手**（`src/extensions/google-qr-sms-helper/`）。
  - 内置 **Google 账号养护工作台**（源码位于 `frontend_google/`，构建产物内嵌于 `web/google/`，并附带 Capacitor Android 工程配置）：集成 RT 4 步探测、Antigravity 客户端注入、本地 Loopback OAuth 2.0 + PKCE（含无头 OAuth）、GCP 申诉与养号检测、Windows UIA 原生辅助交互（`chrome_uia_service.py` / `google_uia_planners.py`）以及 Windows Named Pipe 外链接管（仅拦截认证/验证链接，普通网页透传回原生浏览器）。
- 🔀 **严格出口节点护栏与独立 Sidecar Mihomo 16 槽位隔离**
  - **Clash / Mihomo 生态**：自动探测 Clash Verge Rev、Clash Verge、Mihomo Party、Clash Nyanpasu、FlClash、Clash for Windows、Mihomo / Clash Meta（支持从订阅 YAML 与 `proxy_provider` 读取节点），独立拉起 Sidecar Mihomo 内核并分配 `kv-slot-0..15` 隔离端口，**零修改本机代理客户端运行态**。
  - **其他客户端**：支持 v2rayN、Sing-box、NekoRay、Shadowsocks 本地端口及系统代理探测，也支持手动填写 `http://` / `socks5://` / `host:port:user:pass`。
  - **严格锁定出口护栏**：强制执行槽位回读校验、订阅来源标签筛选、活跃槽位保护，阻断静默端口回退与运行中代理错配，并在启动前校验出口 IP 归属地与时区同步。
- 🔐 **本地加密存储与 `AGBAK1` 便携加密备份**
  - 支持 Windows DPAPI 本机保护或用户主密码加密（PBKDF2-HMAC-SHA256 120,000 次迭代 + AES-256-GCM），支持 `AGBAK1` 加密备份导出与跨机安全恢复（`crypto_service.py`）。
- ✉️ **域名邮箱按需收码与 WorkBuddy 员工开户**
  - 域名邮箱支持在账号卡片直接读取并复制最新 IMAP SSL 邮件验证码，后台静默刷新默认关闭（提供开关按需启停，支持单卡点击或批量并发查信），并支持每 2 个邮箱收到验证码自动切换下一节点与一键重置绑定。
  - 保留 WorkBuddy 双浏览器并发开户队列与 WorkBuddy2API 登录凭据 JSON 导出。

---

## 💻 平台支持

| 平台 | 状态 |
|---|---|
| **Windows 10 / 11** | ✅ 主要开发与完整功能平台（含 `AccountManageTool.exe` 无黑框启动器、WinForms 紫盾 HUD、UIA 辅助、DPAPI 与 Named Pipe 外链接管） |
| macOS / Linux | ⚠️ 未充分测试。基础账号管理可用，Windows 专属能力（WinForms HUD、UIA、DPAPI、Named Pipe 外链接管）不可用 |
| Android（工作台前端） | 🧪 `frontend_google/` 内含 Capacitor Android 工程配置，可按需独立构建 |

---

## 🚀 快速开始

### 1. 环境要求
- **Python** `3.10+`
- **浏览器**：Google Chrome、Microsoft Edge、Brave 或 Chromium 任一（亦可在应用「设置 → 独立浏览器」中一键自动部署 `Fingerprint-Chromium` / `Camoufox`）
- **Node.js**（可选，仅运行 JS TOTP 测试或二次构建 `frontend_google/` 时需要）

### 2. 克隆仓库并安装依赖
```bash
git clone https://github.com/CleoCheng/AccountManageTool.git
cd AccountManageTool

python -m venv .venv
.venv\Scripts\activate          # macOS / Linux: source .venv/bin/activate
pip install -r requirements.txt

# 如需运行自动化测试或 Playwright UI 测试：
pip install -r requirements-dev.txt
```

### 3. 启动
- **命令行**：`python main.py`（支持 `--verify-init` 无界面自检，内置 WebView2 无缓存本地静态适配器）
- **Windows 无黑框快捷启动**：双击根目录的 [`AccountManageTool.exe`](AccountManageTool.exe)。启动器会按以下顺序自动寻找 Python：项目内 `.venv` / `venv` → `PATH` 中的 `pythonw.exe`（自动跳过微软商店占位）→ 注册表 `PythonCore` → 常见安装目录（按版本号数字降序）→ `pyw.exe`。

### 4. 多内核指纹浏览器一键部署
1. 启动 `AccountManageTool` 后进入 **设置 → 独立浏览器**（或在 Google 工作台「设置与备份」面板）。
2. 点击 **一键部署 `Fingerprint-Chromium`** 或 **一键部署 `Camoufox`**，程序会自动从官方 GitHub Release 下载并解压到 `data/kernels/fp-chromium/` 与 `data/kernels/camoufox/`，同时完成路径绑定。
3. 可根据场景保持全局默认 `auto`（官方 Chrome 纯净物理隔离，适合老号），或将全局 / 单个账号切换为 `Camoufox` 或 `Fingerprint-Chromium`。

### 5. 域名邮箱与 WorkBuddy 员工开户
1. 切换到 **域名邮箱**，点击添加并粘贴 `账号----密码`（每行一个，也支持导入 `accountData/` 下的 `.xlsx` / `.csv`），密码中的分隔符与首尾空格完整保留；网页登录地址为 `https://mail.ggb6.com`。
2. 在卡片的「邮件码」区域点击即可按需查信并自动复制验证码；工具栏提供「静默刷新: 关/开」开关（默认关闭）以及「刷新收件箱验证码」「重置代理节点绑定」按钮。
3. 勾选邮箱后可点击 **批量注册WorkBuddy**：队列采用 **双浏览器并发 + 每节点 2 账号配额**，支持人机验证自动暂停与进度持久化，完成后可导出 WorkBuddy2API 登录凭据 JSON。

### 6. 前端 Google 工作台二次开发（可选）
`web/google/` 已内置预构建产物，正常使用无需安装 Node.js。如需修改 Google 养护工作台前端：
```bash
cd frontend_google
npm install
npm run build
```

### 7. 可选环境变量（保留兼容前缀）

| 变量 | 作用 |
|---|---|
| `KEYVAULT_BROWSER_PATH` | 指定浏览器可执行文件路径（自动探测失败时使用） |
| `KEYVAULT_CLASH_CONFIG` | 指定 Clash / Mihomo 配置文件路径（优先于自动探测） |
| `KEYVAULT_MIHOMO_PATH` | 指定独立 Sidecar Mihomo 内核可执行文件路径 |

---

## 🔨 关于 `AccountManageTool.exe`

`AccountManageTool.exe` 是一个极简 Windows 启动器（约 187 行 C#，`v2.0.0.0`），唯一作用是用 `pythonw.exe` 无黑框启动同目录的 `main.py`，**不包含任何业务逻辑**。完整源码见 [`tools/launcher/AccountManageToolLauncher.cs`](tools/launcher/AccountManageToolLauncher.cs)。

如不信任仓库内的二进制文件，可以删除后自行编译（使用 Windows 自带的 .NET Framework 编译器，无需安装 Visual Studio）：

```powershell
powershell -ExecutionPolicy Bypass -File tools\launcher\build.ps1
```

> 未签名的小型启动器偶尔会被杀毒软件误报，自行编译或直接使用 `python main.py` 均可。

---

## 📂 目录结构

```text
.
├── data/                         # [本地私有 · 已被 .gitignore 排除] 首次运行自动创建
│   ├── accounts.db               # SQLite 数据库 (WAL 模式)
│   ├── settings.json             # 界面与内核配置
│   ├── runtime/                  # WebView2 与 Sidecar 运行缓存
│   ├── kernels/                  # 自动部署的指纹浏览器内核 (fp-chromium / camoufox)
│   └── browsers/                 # 各账号独立的浏览器沙箱目录 (acc_1, acc_1_camoufox ...)
├── src/
│   ├── api.py                    # pywebview 前后端桥接 API
│   ├── archive_import_service.py # 压缩包 / 多格式归档导入解析
│   ├── backup_codes_service.py   # Google 一次性备用码解析与管理
│   ├── browser_service.py        # 统一多内核紫盾纯原生浏览器启动与档案隔离
│   ├── browser_window.py         # Win32 浏览器窗口绑定、DPI 与屏幕越界救援
│   ├── chrome_uia_service.py     # Windows UI Automation 原生辅助交互引擎
│   ├── crash_logger.py           # pythonw 与 WinForms/CLR 异常日志轮转
│   ├── crypto_service.py         # DPAPI / 主密码 AES-256-GCM 加密与 AGBAK1 备份
│   ├── db_service.py             # SQLite WAL 存储、历史归档与 Rolling 备份
│   ├── fingerprint_service.py    # 硬件指纹种子、分辨率/时区/语言配置生成
│   ├── github_mail.py            # IMAP SSL 验证码读取（支持纯文本/HTML）
│   ├── google_browser_kernels.py # 多内核探测、一键下载部署与 Google 代理守卫
│   ├── google_db_mixin.py        # Google 养护工作台数据表与 DTO 扩展
│   ├── google_gcp_service.py     # GCP 申诉与养号状态协调器
│   ├── google_oauth_headless.py  # Google 无头 OAuth 与凭据交换
│   ├── google_qr_sms_extension.py# Google 扫码降级短信助手扩展解压管理
│   ├── google_reauth_planner.py  # Google 重新认证流程编排
│   ├── google_rpc_router.py      # Google 工作台统一 RPC 路由分发
│   ├── google_uia_planners.py    # Google 登录/养护 UIA 步骤规划器
│   ├── hud_phone_qr.py           # 离线手机扫码接力验证 WinForms 浮窗
│   ├── login_tools_panel.py      # 浏览器前台会话与 HUD 领航栏调度器
│   ├── login_tools_strip.py      # WinForms 紫盾领航栏、极速改密/2FA 与内核切换
│   ├── maintenance_service.py    # RT 诊断、OAuth PKCE 监听、本地代理中继与 GeoIP
│   ├── parser.py                 # 智能粘贴与分栏解析器
│   ├── proxy_service.py          # 代理配置探测与节点区域分类
│   ├── sidecar_proxy.py          # 独立 Mihomo 内核、16 槽位端口隔离与严格出口校验
│   ├── totp_service.py           # 2FA 秘钥清洗、脱敏与 TOTP 计算
│   ├── url_dispatcher.py         # Windows 外链接管与 Named Pipe 单例分发
│   ├── window_state.py           # 主窗口位置与最大化状态持久化
│   ├── workbuddy.py              # WorkBuddy 双浏览器并发队列与配额调度
│   ├── workbuddy_browser.py      # WorkBuddy CDP 无侵入浏览器控制器
│   └── extensions/
│       └── google-qr-sms-helper/ # 可选 Google 扫码降级短信助手扩展源码
├── web/                          # 纯本地前端资源（无外部 CDN）
│   └── google/                   # 预构建的 Google 账号养护工作台静态资源
├── frontend_google/              # Google 工作台前端源码 (React + Vite + Capacitor)
├── tools/launcher/               # AccountManageTool.exe 源码与 .NET 编译脚本
├── tests/                        # Pytest 自动化测试套件
├── main.py                       # 应用入口（含 WebView2 无缓存适配器与单实例监听）
├── AccountManageTool.exe         # Windows 无黑框快捷启动器
├── requirements.txt              # 运行时核心依赖
└── requirements-dev.txt          # 测试与 Playwright UI 验证依赖
```

> **🔒 隐私与数据安全**：所有账号数据、2FA 秘钥、加密凭据及浏览器 Cookie 仅保存在本地 `data/` 目录，应用不包含任何统计上报或云端上传逻辑。支持 Windows DPAPI 本机保护或用户主密码加密及 `AGBAK1` 加密备份导出，迁移或备份时请妥善保管 `data/` 目录、主密码与备份文件。

---

## 🧪 运行测试

```bash
python -m pytest -v
```

---

## ⚠️ 免责声明

- 本项目仅供**学习研究**以及**管理您本人合法拥有的账号**使用。
- Google、OpenAI、Anthropic 等平台的服务条款可能限制自动化登录、多账号操作或规避风控检测的行为。**使用者须自行了解并遵守相关平台条款及所在地法律法规**，因使用本项目导致的账号封禁、数据丢失或其他任何损失，由使用者自行承担。
- 严禁将本项目用于盗用他人账号、批量注册、账号倒卖、欺诈等任何违法违规用途。
- 本项目按「现状」提供，不提供任何明示或暗示的担保，详见 [LICENSE](LICENSE)。

---

## 📄 开源协议

本项目基于 [Apache License 2.0](LICENSE) 开源。
