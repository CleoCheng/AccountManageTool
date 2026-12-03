import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Globe,
  KeyRound,
  ClipboardPaste,
  ExternalLink,
  FolderOpen,
  Trash2,
  ShieldCheck,
  Sparkles,
  CheckCircle2,
  RefreshCw,
  Cpu,
} from 'lucide-react';
import {
  AccountDto,
  AppSettingsDto,
  BrowserFingerprintDto,
  BrowserLaunchResult,
  BrowserProfileStatsDto,
  BuiltInOAuthResult,
  GPU_PRESETS,
} from '../types';
import { callRpc } from '../rpc';

interface BrowserOAuthModalProps {
  isOpen: boolean;
  account: AccountDto | null;
  settings: AppSettingsDto;
  initialTab?: 'external_oauth' | 'builtin_oauth' | 'env_config';
  onClose: () => void;
  onAccountUpdated: (acc: AccountDto) => void;
  onSettingsUpdated: (s: AppSettingsDto) => void;
  onBrowserLaunched: (acc: AccountDto) => void;
  showToast: (msg: string, type?: 'success' | 'error' | 'warning') => void;
}

const DEFAULT_FP: BrowserFingerprintDto = {
  enabled: true,
  seed: 'A1B2C3D4',
  os: 'Windows 11',
  platformVersion: '15.0.0',
  uaBuildPatch: '7920.85',
  webglVendor: GPU_PRESETS[0].vendor,
  webglRenderer: GPU_PRESETS[0].renderer,
  gpuShortLabel: GPU_PRESETS[0].shortLabel,
  cpuCores: 8,
  memoryGb: 16,
  screenWidth: 1920,
  screenHeight: 1080,
  timezoneMode: 'auto_proxy',
  timezone: 'America/Los_Angeles',
  locale: 'en-US',
  canvasNoise: true,
  webglNoise: true,
  audioNoise: true,
  clientRectsNoise: true,
  webrtcPolicy: 'proxy_only',
  lastExitIp: '',
  kernelMode: 'default',
};

export const BrowserOAuthModal: React.FC<BrowserOAuthModalProps> = ({
  isOpen,
  account,
  settings,
  initialTab = 'external_oauth',
  onClose,
  onAccountUpdated,
  onSettingsUpdated,
  onBrowserLaunched,
  showToast,
}) => {
  const [tab, setTab] = useState<'external_oauth' | 'builtin_oauth' | 'env_config'>('external_oauth');
  const [oauthUrl, setOauthUrl] = useState('');
  const [autoDetectedClipboard, setAutoDetectedClipboard] = useState(false);

  // Per-account browser & fingerprint studio state
  const [proxyInput, setProxyInput] = useState('');
  const [langInput, setLangInput] = useState('');
  const [googleProxyEnabled, setGoogleProxyEnabled] = useState(false);
  const hostTimezone = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || '未知';
    } catch {
      return '未知';
    }
  })();
  const [fpForm, setFpForm] = useState<BrowserFingerprintDto>(DEFAULT_FP);
  const [profileStats, setProfileStats] = useState<BrowserProfileStatsDto | null>(null);
  const [savingEnv, setSavingEnv] = useState(false);
  const [regeneratingFp, setRegeneratingFp] = useState(false);
  const [deployingKernel, setDeployingKernel] = useState<string | null>(null);

  // Built-in loopback OAuth
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [scopes, setScopes] = useState('openid email profile');
  const [saveClientAsDefault, setSaveClientAsDefault] = useState(true);
  const [autoLogin, setAutoLogin] = useState(true);
  const [runningOAuth, setRunningOAuth] = useState(false);
  const modalOAuthSeqRef = useRef<number>(0);

  useEffect(() => {
    if (!isOpen || !account) return;
    setTab(initialTab);
    setProxyInput(account.browserProxy || '');
    setLangInput(account.browserLang || '');
    setGoogleProxyEnabled(Boolean(account.googleProxyEnabled));
    setFpForm(account.fingerprint ? { ...DEFAULT_FP, ...account.fingerprint } : DEFAULT_FP);
    setClientId(
      settings.oauthClientId ||
        '1071006060591-tmhssin2h21lcre235vtolojh4g403ep.apps.googleusercontent.com'
    );
    setClientSecret(settings.oauthClientSecret || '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');
    setScopes(
      settings.oauthScopes && settings.oauthScopes !== 'openid email profile'
        ? settings.oauthScopes
        : 'https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/cclog https://www.googleapis.com/auth/experimentsandconfigs'
    );
    setAutoDetectedClipboard(false);
    setAutoLogin(true);
    setOauthUrl('');

    callRpc<{ text: string }>('getClipboardText')
      .then((res) => {
        const t = (res.text || '').trim();
        if (t.startsWith('https://') || t.startsWith('http://')) {
          setOauthUrl(t);
          setAutoDetectedClipboard(true);
        }
      })
      .catch(() => {});

    loadProfileStats(account.id);
    callRpc<{ settings?: AppSettingsDto }>('detectBrowserKernels')
      .then((res) => {
        if (res?.settings) {
          onSettingsUpdated(res.settings);
        }
      })
      .catch(() => {});
  }, [isOpen, account?.id, initialTab]);

  const loadProfileStats = async (accountId: number) => {
    try {
      const st = await callRpc<BrowserProfileStatsDto>('getProfileStats', { accountId });
      setProfileStats(st);
    } catch {
      setProfileStats(null);
    }
  };

  if (!isOpen || !account) return null;

  const handleOpenUrlInIsolatedBrowser = async (
    urlToOpen: string,
    forceExternalLegacy = false
  ) => {
    const cleanUrl = urlToOpen.trim();
    if (!cleanUrl && !forceExternalLegacy) {
      showToast('请先粘贴需要打开的 OAuth 授权链接或网址', 'warning');
      return;
    }

    try {
      const res = await callRpc<{
        launched: boolean;
        launchInfo: BrowserLaunchResult;
      }>('launchAccountBrowser', {
        accountId: account.id,
        targetUrl: cleanUrl,
        useClipboardUrl: false,
        forceExternalLegacy,
      });

      if (res.launchInfo?.updatedAccount) {
        onAccountUpdated(res.launchInfo.updatedAccount);
        onBrowserLaunched(res.launchInfo.updatedAccount);
      }
      showToast(
        forceExternalLegacy
          ? `已用外部浏览器打开 ${account.email} 的历史缓存目录`
          : `已在 ${account.email} 的隔离隔离浏览器中打开页面！`,
        'success'
      );
      onClose();
    } catch (err: any) {
      showToast(err.message || '启动独立浏览器失败', 'error');
    }
  };

  const handlePasteClipboard = async () => {
    try {
      const res = await callRpc<{ text: string }>('getClipboardText');
      if (res.text) {
        setOauthUrl(res.text);
        setAutoDetectedClipboard(false);
      } else {
        showToast('剪贴板当前为空', 'warning');
      }
    } catch {
      showToast('读取剪贴板失败，请按 Ctrl+V 粘贴', 'warning');
    }
  };

  const handleRegenerateFingerprint = async () => {
    setRegeneratingFp(true);
    try {
      const updated = await callRpc<AccountDto>('regenerateFingerprint', {
        accountId: account.id,
      });
      if (updated.fingerprint) {
        setFpForm({ ...DEFAULT_FP, ...updated.fingerprint });
      }
      onAccountUpdated(updated);
      showToast(
        `🎲 已为 ${account.email} 生成全新防关联硬件指纹 (#${updated.fingerprint?.seed} · ${updated.fingerprint?.gpuShortLabel})`,
        'success'
      );
    } catch (err: any) {
      showToast(err.message || '随机生成新指纹失败', 'error');
    } finally {
      setRegeneratingFp(false);
    }
  };

  const handleSaveAccountBrowserEnv = async (andLaunch = false) => {
    setSavingEnv(true);
    try {
      const updated = await callRpc<AccountDto>('saveAccountFingerprint', {
        accountId: account.id,
        fingerprint: fpForm,
        browserProxy: proxyInput.trim(),
        browserLang: langInput,
        googleProxyEnabled,
      });
      if (updated.fingerprint) {
        setFpForm({ ...DEFAULT_FP, ...updated.fingerprint });
      }
      onAccountUpdated(updated);

      if (andLaunch) {
        const launchRes = await callRpc<{
          launched: boolean;
          launchInfo: BrowserLaunchResult;
        }>('launchAccountBrowser', {
          accountId: account.id,
          targetUrl: '',
          useClipboardUrl: false,
        });
        if (launchRes.launchInfo?.updatedAccount) {
          onAccountUpdated(launchRes.launchInfo.updatedAccount);
          onBrowserLaunched(launchRes.launchInfo.updatedAccount);
        }
        showToast(
          `🛡️ 已保存专属指纹 (#${fpForm.seed}) 并启动隔离浏览器！`,
          'success'
        );
        onClose();
      } else {
        showToast('已保存该账号的专属硬件指纹与代理环境配置', 'success');
      }
    } catch (err: any) {
      showToast(err.message || '保存指纹配置失败', 'error');
    } finally {
      setSavingEnv(false);
    }
  };

  const handleDeployMissingKernel = async (kernel: 'camoufox' | 'fp_chromium') => {
    setDeployingKernel(kernel);
    const label = kernel === 'camoufox' ? 'Camoufox' : 'Fingerprint-Chromium';
    showToast(`正在检测 / 部署 ${label} 内核，请稍候...`, 'success');
    try {
      const rpcName =
        kernel === 'camoufox' ? 'autoDeployCamoufoxKernel' : 'autoDeployFpChromiumKernel';
      const res = await callRpc<{
        deployed: boolean;
        alreadyInstalled?: boolean;
        path: string;
        settings?: AppSettingsDto;
      }>(rpcName, { force: false });
      if (res.settings) {
        onSettingsUpdated(res.settings);
      }
      showToast(
        res.alreadyInstalled
          ? `✓ 检测到本地已部署 ${label} 内核，已直接关联：${res.path}`
          : `✓ ${label} 内核已部署就绪：${res.path}`,
        'success'
      );
    } catch (err: any) {
      showToast(err.message || `部署 ${label} 内核失败`, 'error');
    } finally {
      setDeployingKernel(null);
    }
  };

  const handleClearProfile = async () => {
    if (
      !window.confirm(
        `确定要清空 ${account.email} 的本地浏览器缓存目录吗？\n清理后下次打开浏览器需要重新登录该 Google 账号（账号管家里的密码、2FA与专属指纹配置不受影响）。`
      )
    ) {
      return;
    }
    try {
      const res = await callRpc<{ cleared: boolean; account?: AccountDto }>('clearProfileCache', {
        accountId: account.id,
      });
      if (res.account) onAccountUpdated(res.account);
      await loadProfileStats(account.id);
      showToast('已彻底清理该账号的浏览器缓存目录', 'success');
    } catch (err: any) {
      showToast(err.message || '清理失败', 'error');
    }
  };

  const handleResetRejectedSession = async () => {
    try {
      await callRpc('resetRejectedLoginSession', { accountId: account.id });
      await loadProfileStats(account.id);
      showToast('✓ 已清理被拒登录会话与硬件绑定，解除安全拦截！可重新登录', 'success');
    } catch (err: any) {
      showToast(err.message || '清理失败', 'error');
    }
  };

  const handleCancelBuiltInOAuth = async () => {
    modalOAuthSeqRef.current += 1;
    setRunningOAuth(false);
    try {
      await callRpc('cancelBuiltInOAuth', { accountId: account.id });
    } catch {
      // ignore
    }
    showToast('⏹ 已中断该账号的 OAuth 授权等待', 'warning');
  };

  const handleRunBuiltInOAuth = async () => {
    if (!clientId.trim()) {
      showToast('请填写你的本地应用 OAuth Client ID', 'warning');
      return;
    }

    const seq = ++modalOAuthSeqRef.current;
    setRunningOAuth(true);
    try {
      if (saveClientAsDefault) {
        const updatedSettings = await callRpc<AppSettingsDto>('saveBrowserSettings', {
          preferredBrowser: settings.preferredBrowser,
          customBrowserPath: settings.customBrowserPath,
          defaultStartUrl: settings.defaultStartUrl,
          defaultBrowserLang: settings.defaultBrowserLang,
          autoCheckGcpOnWarmup: settings.autoCheckGcpOnWarmup,
          oauthClientId: clientId.trim(),
          oauthClientSecret: clientSecret.trim(),
          oauthScopes: scopes.trim(),
        });
        onSettingsUpdated(updatedSettings);
      }

      const res = await callRpc<BuiltInOAuthResult>('startBuiltInOAuth', {
        accountId: account.id,
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim(),
        scopes: scopes.trim(),
        autoLogin,
        closeBrowserOnSuccess: false,
        fallbackToVisibleOnManual: true,
      });

      if (modalOAuthSeqRef.current !== seq) return;

      if (res.success && res.updatedAccount) {
        onAccountUpdated(res.updatedAccount);
        onBrowserLaunched(res.updatedAccount);
        showToast(`授权成功！已自动获取最新 Token JSON 并存入 ${account.email}`, 'success');
        onClose();
      } else if (res.canceled) {
        showToast(res.errorMessage || '已中断 OAuth 授权等待', 'warning');
      } else {
        showToast(res.errorMessage || 'OAuth 授权未完成', 'error');
      }
    } catch (err: any) {
      if (modalOAuthSeqRef.current === seq) {
        showToast(err.message || '执行内置 OAuth 失败', 'error');
      }
    } finally {
      if (modalOAuthSeqRef.current === seq) {
        setRunningOAuth(false);
      }
    }
  };

  const hwComboValue = `${fpForm.cpuCores}x${fpForm.memoryGb}`;
  const screenComboValue = `${fpForm.screenWidth}x${fpForm.screenHeight}`;
  const rawKernel = (fpForm.kernelMode || 'default').toLowerCase();
  const globalKernel = (settings.preferredBrowser || 'auto').toLowerCase();
  const effectiveKernel =
    rawKernel !== 'default' && rawKernel
      ? rawKernel
      : globalKernel === 'camoufox'
      ? 'camoufox'
      : globalKernel === 'fp_chromium'
      ? 'fp_chromium'
      : 'chrome';
  const isAdvancedFpKernel = effectiveKernel === 'camoufox' || effectiveKernel === 'fp_chromium';
  const globalKernelLabel =
    globalKernel === 'camoufox'
      ? 'Camoufox'
      : globalKernel === 'fp_chromium'
      ? 'FP-Chromium'
      : globalKernel === 'edge'
      ? 'Edge'
      : '官方 Chrome';

  const isCamoInstalled = Boolean(
    settings.kernelStatus?.camoufox?.installed || settings.detectedCamoufoxPath
  );
  const isFpInstalled = Boolean(
    settings.kernelStatus?.fp_chromium?.installed || settings.detectedFpChromiumPath
  );
  const camoVer = settings.kernelStatus?.camoufox?.majorVersion || 0;
  const fpVer = settings.kernelStatus?.fp_chromium?.majorVersion || 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-3 sm:p-4">
      <div className="bg-slate-900 border border-slate-700/80 rounded-xl shadow-2xl w-full max-w-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-slate-950/60">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-lg bg-violet-500/15 text-violet-300 border border-violet-500/30 shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-100 truncate">
                隔离浏览器与本地 OAuth 中心：{account.email}
              </h2>
              <p className="text-xs text-slate-400 truncate">
                指纹种子 <span className="font-mono text-violet-300">#{fpForm.seed}</span> ·{' '}
                <span className="text-cyan-300">{fpForm.gpuShortLabel}</span> · 独立沙箱{' '}
                <span className="font-mono text-slate-300">
                  {effectiveKernel === 'camoufox' ? `profiles/acct_${account.id}_camoufox` : `profiles/acct_${account.id}`}
                </span>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-slate-800 px-5 gap-2 bg-slate-900 overflow-x-auto no-scrollbar">
          {[
            { id: 'env_config', label: '🛡️ 独立物理沙箱与代理环境', icon: ShieldCheck },
            { id: 'external_oauth', label: '给本地应用做 OAuth 授权', icon: KeyRound },
            { id: 'builtin_oauth', label: '内置本地回调提取 RT', icon: Sparkles },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as any)}
                className={`flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium border-b-2 whitespace-nowrap transition ${
                  tab === t.id
                    ? 'border-violet-500 text-violet-300'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 max-h-[76vh] overflow-y-auto">
          {tab === 'env_config' && (
            <div className="space-y-4">
              {/* Isolation Summary */}
              <div className="p-3.5 rounded-xl bg-gradient-to-r from-slate-950 via-indigo-950/40 to-violet-950/35 border border-violet-500/35 space-y-2">
                <div className="text-xs font-semibold text-violet-200">
                  {effectiveKernel === 'camoufox'
                    ? '🦊 当前使用 Camoufox 开源 C++ 指纹内核：独立沙箱 + 硬件/Canvas/WebGL/时区底层伪装'
                    : effectiveKernel === 'fp_chromium'
                    ? '🧬 当前使用 Fingerprint-Chromium 内核：独立沙箱 + C++ 硬件种子/时区锁定'
                    : '🛡️ 当前使用 Chrome 原生物理隔离：独立数据目录 + 专属代理 + WebRTC 防泄漏'}
                </div>
                <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="text-emerald-300">
                    {effectiveKernel === 'camoufox'
                      ? `Camoufox 独立沙箱 (与 Chrome 登录态完全隔离)`
                      : 'Cookie / 缓存 / 登录态 每号独立'}
                  </span>
                  <span>·</span>
                  <span
                    className={
                      (googleProxyEnabled || Boolean(settings.googleProxyEnabled)) && proxyInput.trim()
                        ? 'text-cyan-300'
                        : 'text-amber-300'
                    }
                  >
                    {googleProxyEnabled || Boolean(settings.googleProxyEnabled)
                      ? proxyInput.trim()
                        ? '已手动开启代理'
                        : '代理已开启（待选节点/端口）'
                      : '默认直连（未开代理）'}
                  </span>
                  <span>·</span>
                  <span>
                    {isAdvancedFpKernel
                      ? `引擎锁定目标时区：${fpForm.timezone}`
                      : `时区跟随本机系统：${hostTimezone}`}
                  </span>
                  {fpForm.lastExitIp && (
                    <>
                      <span>·</span>
                      <span className="text-amber-300">上次出口: {fpForm.lastExitIp}</span>
                    </>
                  )}
                </div>
                {proxyInput.trim() && !isAdvancedFpKernel && (
                  <div className="text-[11px] text-amber-300/90 leading-relaxed">
                    ⚠️ Windows 版原生 Chrome 无法按账号单独改时区，网页读到的始终是本机时区（{hostTimezone}）。
                    如需从底层彻底伪装时区与显卡/Canvas 防关联，可在下方把本账号内核切为 <strong className="text-amber-200">Camoufox</strong> 测试。
                  </div>
                )}
                {effectiveKernel === 'fp_chromium' && (
                  <div className="text-[11px] text-emerald-300/90 leading-relaxed">
                    ✓ 已启用反检测合规修正：自动锁定 <span className="font-mono">Google Chrome</span> 品牌与合规内存上限（<span className="font-mono">deviceMemory ≤ 8GB</span>），保留自然真实 Canvas（规避 150 内核崩页与 <span className="font-mono">measureText</span> 异常），并持续伪装时区、WebGL 显卡、CPU、Audio 与字体。
                  </div>
                )}
              </div>

              {/* Per-Account Kernel Mode Selector */}
              <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-200">
                    当前账号启动内核（可单号独立切换测试，不影响其他老号）
                  </label>
                  {effectiveKernel === 'camoufox' && !isCamoInstalled && (
                    <button
                      type="button"
                      disabled={deployingKernel !== null}
                      onClick={() => handleDeployMissingKernel('camoufox')}
                      className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 border border-amber-500/40 disabled:opacity-50 transition"
                    >
                      {deployingKernel === 'camoufox'
                        ? '⏳ 正在下载 Camoufox...'
                        : '⚠️ 未检测到 Camoufox · 点此一键下载部署'}
                    </button>
                  )}
                  {effectiveKernel === 'fp_chromium' && !isFpInstalled && (
                    <button
                      type="button"
                      disabled={deployingKernel !== null}
                      onClick={() => handleDeployMissingKernel('fp_chromium')}
                      className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-cyan-500/20 hover:bg-cyan-500/35 text-cyan-200 border border-cyan-500/40 disabled:opacity-50 transition"
                    >
                      {deployingKernel === 'fp_chromium'
                        ? '⏳ 正在下载 FP-Chromium...'
                        : '⚠️ 未检测到 FP-Chromium · 点此一键下载部署'}
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { id: 'default', label: `跟随全局 (${globalKernelLabel})`, badge: '' },
                    { id: 'chrome', label: '🛡️ 官方 Chrome 原生', badge: '' },
                    {
                      id: 'camoufox',
                      label: '🦊 Camoufox 指纹',
                      badge: isCamoInstalled ? `✓${camoVer ? ` v${camoVer}` : ''}` : '未部署',
                    },
                    {
                      id: 'fp_chromium',
                      label: '🧬 FP-Chromium',
                      badge: isFpInstalled ? `✓${fpVer ? ` v${fpVer}` : ''}` : '未部署',
                    },
                  ].map((k) => {
                    const active = rawKernel === k.id;
                    return (
                      <button
                        key={k.id}
                        type="button"
                        onClick={() =>
                          setFpForm((f) => ({ ...f, kernelMode: k.id }))
                        }
                        className={`px-2.5 py-2 rounded-lg text-xs font-medium border text-left transition ${
                          active
                            ? 'bg-violet-500/20 border-violet-500/50 text-violet-200'
                            : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate">{k.label}</span>
                          {k.badge && (
                            <span
                              className={`text-[10px] shrink-0 ${
                                k.badge.startsWith('✓') ? 'text-emerald-300' : 'text-slate-500'
                              }`}
                            >
                              {k.badge}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* C++ Hardware Fingerprint Controls (Visible when Camoufox / FP-Chromium active) */}
              {isAdvancedFpKernel && (
                <div className="p-3.5 rounded-xl bg-amber-950/15 border border-amber-500/30 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-200">
                      <Cpu className="w-4 h-4 text-amber-400" />
                      <span>C++ 底层硬件指纹配置（{effectiveKernel === 'camoufox' ? 'Camoufox' : 'FP-Chromium'} 生效）</span>
                    </div>
                    <button
                      type="button"
                      disabled={regeneratingFp}
                      onClick={handleRegenerateFingerprint}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 border border-amber-500/40 disabled:opacity-50 transition"
                    >
                      <RefreshCw className={`w-3 h-3 ${regeneratingFp ? 'animate-spin' : ''}`} />
                      随机更换指纹 #{fpForm.seed}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-slate-300 mb-1">
                        WebGL 显卡模型
                      </label>
                      <select
                        value={fpForm.gpuShortLabel || GPU_PRESETS[0].shortLabel}
                        onChange={(e) => {
                          const found = GPU_PRESETS.find((g) => g.shortLabel === e.target.value);
                          if (found) {
                            setFpForm((f) => ({
                              ...f,
                              webglVendor: found.vendor,
                              webglRenderer: found.renderer,
                              gpuShortLabel: found.shortLabel,
                            }));
                          }
                        }}
                        className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
                      >
                        {GPU_PRESETS.map((g) => (
                          <option key={g.shortLabel} value={g.shortLabel}>
                            {g.shortLabel} — {g.vendor}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] text-slate-300 mb-1">
                        CPU 线程 / 内存 (Cores × RAM)
                      </label>
                      <select
                        value={hwComboValue}
                        onChange={(e) => {
                          const [c, m] = e.target.value.split('x').map((n) => parseInt(n, 10));
                          if (!Number.isNaN(c) && !Number.isNaN(m)) {
                            setFpForm((f) => ({ ...f, cpuCores: c, memoryGb: m }));
                          }
                        }}
                        className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
                      >
                        {[
                          { v: '4x8', l: '4 核 / 8 GB' },
                          { v: '6x16', l: '6 核 / 16 GB' },
                          { v: '8x8', l: '8 核 / 8 GB' },
                          { v: '8x16', l: '8 核 / 16 GB (推荐)' },
                          { v: '8x32', l: '8 核 / 32 GB' },
                          { v: '12x16', l: '12 核 / 16 GB' },
                          { v: '12x32', l: '12 核 / 32 GB' },
                          { v: '16x32', l: '16 核 / 32 GB' },
                        ].map((opt) => (
                          <option key={opt.v} value={opt.v}>
                            {opt.l}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] text-slate-300 mb-1">
                        伪装屏幕分辨率
                      </label>
                      <select
                        value={screenComboValue}
                        onChange={(e) => {
                          const [w, h] = e.target.value.split('x').map((n) => parseInt(n, 10));
                          if (!Number.isNaN(w) && !Number.isNaN(h)) {
                            setFpForm((f) => ({ ...f, screenWidth: w, screenHeight: h }));
                          }
                        }}
                        className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
                      >
                        {[
                          '1920x1080',
                          '2560x1440',
                          '1680x1050',
                          '1600x900',
                          '1536x864',
                          '1440x900',
                        ].map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] text-slate-300 mb-1">
                        锁定浏览器时区 (Timezone)
                      </label>
                      <input
                        type="text"
                        value={fpForm.timezone}
                        onChange={(e) =>
                          setFpForm((f) => ({ ...f, timezone: e.target.value }))
                        }
                        placeholder="America/Los_Angeles"
                        className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-amber-100 focus:outline-none focus:border-amber-500"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Proxy + Timezone Geo-Sync */}
              <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 space-y-3">
                {(!account.platform || account.platform.toLowerCase() === 'google') && (
                  <div className="p-2.5 rounded-lg bg-sky-950/25 border border-sky-500/30 flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs text-slate-100 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={googleProxyEnabled}
                        onChange={(e) => setGoogleProxyEnabled(e.target.checked)}
                        className="rounded border-slate-600 bg-slate-950 text-sky-500"
                      />
                      <span>🌐 手动为该 Google 账号开启浏览器代理（默认直连不开启）</span>
                    </label>
                    {typeof (window.parent as any)?.openNodeModal === 'function' && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          (window.parent as any).openNodeModal(account.id);
                        }}
                        className="px-2.5 py-1 rounded-md text-[11px] bg-sky-500/20 hover:bg-sky-500/35 text-sky-200 border border-sky-500/35 transition"
                      >
                        🌐 打开节点池选择
                      </button>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    单号专属代理通道（支持免密本地端口或 <code className="text-cyan-300">ip:port:账号:密码</code> 静态住宅代理）
                  </label>
                  <input
                    type="text"
                    value={proxyInput}
                    onChange={(e) => setProxyInput(e.target.value)}
                    placeholder="留空则直连；如 127.0.0.1:7890、socks5://127.0.0.1:10808 或 38.x.x.x:8800:user:pass"
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs font-mono text-cyan-200 focus:outline-none focus:border-violet-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      WebRTC IP 策略（防真实 IP 泄露）
                    </label>
                    <select
                      value={fpForm.webrtcPolicy}
                      onChange={(e) =>
                        setFpForm((f) => ({ ...f, webrtcPolicy: e.target.value }))
                      }
                      className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:border-violet-500"
                    >
                      <option value="proxy_only">配了代理时禁止非代理 UDP（推荐）</option>
                      <option value="disable">始终禁止非代理 UDP</option>
                      <option value="default">Chrome 默认（可能泄露真实 IP）</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      浏览器请求语言 (Accept-Language)
                    </label>
                    <select
                      value={langInput}
                      onChange={(e) => setLangInput(e.target.value)}
                      className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:border-violet-500"
                    >
                      <option value="">跟随全局默认语言（当前默认：按账号地区匹配）</option>
                      <option value="match_region">自动跟随账号注册国家 / 地区</option>
                      <option value="en-US">英文 en-US</option>
                      <option value="zh-CN">简体中文 zh-CN</option>
                      <option value="en-GB">英式英文 en-GB</option>
                      <option value="ja-JP">日语 ja-JP</option>
                      <option value="zh-HK">繁中(香港) zh-HK</option>
                      <option value="zh-TW">繁中(台湾) zh-TW</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Save & Launch Buttons */}
              <div className="flex flex-wrap items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={savingEnv}
                  onClick={() => handleSaveAccountBrowserEnv(false)}
                  className="px-4 py-2 rounded-lg text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 transition"
                >
                  {savingEnv ? '保存中...' : '仅保存配置'}
                </button>
                <button
                  type="button"
                  disabled={savingEnv}
                  onClick={() => handleSaveAccountBrowserEnv(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-violet-600 hover:bg-violet-500 shadow-lg shadow-violet-600/20 transition"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {savingEnv ? '正在启动...' : '保存并启动隔离浏览器'}
                </button>
              </div>

              {/* Profile Storage Card */}
              <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-200">
                    独立沙箱状态：
                    {profileStats?.isRunning ? (
                      <span className="ml-1.5 text-emerald-400">● 隔离浏览器运行中</span>
                    ) : profileStats?.exists ? (
                      <span className="ml-1.5 text-slate-300">
                        已建立独立缓存 ({((profileStats.sizeBytes || 0) / 1024 / 1024).toFixed(1)} MB)
                      </span>
                    ) : (
                      <span className="ml-1.5 text-slate-500">尚未首次启动</span>
                    )}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    累计打开 {account.browserOpenCount} 次
                  </span>
                </div>

                {profileStats?.hasLegacyChromeCookies && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-[11px] text-emerald-300 leading-relaxed">
                    ✓ 已检测到该账号 Chrome 历史缓存：Chrome 模式<strong>直接原生读写同一套 Cookie 登录态</strong>，免重登。
                  </div>
                )}
                {profileStats?.hasCamoufoxProfile && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200 leading-relaxed">
                    🦊 已建立 Camoufox 独立指纹沙箱 (<code className="font-mono">acct_{account.id}_camoufox</code>)，与 Chrome 缓存完全隔离、互不覆盖。
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => callRpc('openProfileFolder', { accountId: account.id })}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      打开独立缓存目录
                    </button>

                    {profileStats?.hasLegacyChromeCookies && (
                      <button
                        type="button"
                        onClick={() => handleOpenUrlInIsolatedBrowser('', true)}
                        title="用外部 Chrome 打开旧版 Default 历史登录缓存目录"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30"
                      >
                        <Globe className="w-3.5 h-3.5" />
                        打开旧版 Chrome 历史缓存
                      </button>
                    )}
                  </div>

                  {profileStats?.exists && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={profileStats.isRunning}
                        onClick={handleResetRejectedSession}
                        title="清除被拒登录会话、Device Bound 硬件绑定与调试端口残留，解除'This browser or app may not be secure'拦截"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 disabled:opacity-40"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        解除登录拦截 (清理被拒会话)
                      </button>
                      <button
                        type="button"
                        disabled={profileStats.isRunning}
                        onClick={handleClearProfile}
                        title="清除该账号独立沙箱的未登录脏缓存/登录被拒状态，还原为全新纯净官方环境"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 disabled:opacity-40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        彻底清空该账号沙箱
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'external_oauth' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-cyan-950/25 border border-cyan-500/25 text-xs text-slate-300 space-y-1">
                <div className="font-medium text-cyan-300 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  如何用这个独立指纹环境给你本机的应用（如反重力客户端 / CLI / 本地服务）授权？
                </div>
                <p className="text-slate-400 leading-relaxed">
                  1. 在你的本地应用中点击登录并<strong>复制它生成的 OAuth 授权链接</strong>（即使它弹在了默认浏览器，复制地址栏 URL 后关掉即可）；
                  <br />
                  2. 粘贴到下方并点击打开——链接会在 <strong>{account.email}</strong> 的专属隔离浏览器中打开，点「允许」后跳回{' '}
                  <code className="text-cyan-300">localhost / 127.0.0.1</code> 会自动绕过代理直连你本机的应用完成授权！
                  <br />
                  <span className="text-amber-300/95">
                    💡 提示：用外部应用链接授权后，RT 保存在外部应用中。授权完成后点击主界面顶部「<strong>同步反重力RT</strong>」（或直接切到上方「<strong>内置本地回调提取 RT</strong>」授权），即可秒级实测反重力 200 / 403 状态！
                  </span>
                </p>
              </div>

              {autoDetectedClipboard && oauthUrl && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>已自动读取你剪贴板中的链接，直接点击下方按钮即可打开授权！</span>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-slate-300">
                    本地应用的 OAuth 授权 URL：
                  </label>
                  <button
                    type="button"
                    onClick={handlePasteClipboard}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    重新读取剪贴板
                  </button>
                </div>
                <textarea
                  rows={4}
                  value={oauthUrl}
                  onChange={(e) => {
                    setOauthUrl(e.target.value);
                    setAutoDetectedClipboard(false);
                  }}
                  placeholder="https://accounts.google.com/o/oauth2/v2/auth?client_id=...&redirect_uri=http://localhost:..."
                  className="w-full rounded-xl bg-slate-950 border border-slate-700 p-3 text-xs font-mono text-cyan-200 placeholder:text-slate-600 focus:outline-none focus:border-cyan-500"
                />
              </div>

              <button
                type="button"
                onClick={() => handleOpenUrlInIsolatedBrowser(oauthUrl)}
                className="w-full py-2.5 rounded-xl text-xs font-semibold text-white bg-cyan-600 hover:bg-cyan-500 transition shadow-lg shadow-cyan-600/20 flex items-center justify-center gap-2"
              >
                <ExternalLink className="w-4 h-4" />
                在 {account.email} 的隔离浏览器中打开此授权链接
              </button>

              {/* Quick Warmup Shortcuts */}
              <div className="pt-2 border-t border-slate-800">
                <div className="text-xs text-slate-400 mb-2">或直接打开常用养号/指纹检测页面：</div>
                <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
                  {[
                    { label: '✴️ Claude 对话', url: 'https://claude.ai/' },
                    { label: '🔑 Anthropic 控制台', url: 'https://console.anthropic.com/' },
                    { label: '🤖 ChatGPT 对话', url: 'https://chatgpt.com/' },
                    { label: 'Google 安全中心', url: 'https://myaccount.google.com/security' },
                    { label: 'Gmail 收件箱', url: 'https://mail.google.com/' },
                    { label: '🚑 账号找回', url: 'https://g.co/recover' },
                    { label: '📱 反重力扫码', url: 'https://g.co/verifyaccount' },
                    { label: '💻 设备配对', url: 'https://www.google.com/device' },
                    { label: '📜 归属地条款', url: 'https://policies.google.com/terms' },
                    { label: '🌍 国家改区', url: 'https://policies.google.com/country-association-form' },
                    { label: '🎂 年龄验证', url: 'https://myaccount.google.com/age-verification' },
                    { label: '📝 停用申诉', url: 'https://forms.gle/hGzM9MEUv2azZsrb9' },
                    { label: '检测出口 IP', url: 'https://ipinfo.io/json' },
                    { label: 'WebRTC 体检', url: 'https://browserleaks.com/webrtc' },
                  ].map((s) => (
                    <button
                      key={s.url}
                      type="button"
                      onClick={() => handleOpenUrlInIsolatedBrowser(s.url)}
                      className="py-1.5 px-2.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-xs text-slate-300 border border-slate-700/80 transition"
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'builtin_oauth' && (
            <div className="space-y-3.5">
              <div className="p-3 rounded-xl bg-indigo-950/30 border border-indigo-500/30 text-xs text-slate-300 flex flex-wrap items-center justify-between gap-2">
                <div className="flex-1 min-w-60">
                  在本地启动临时回调端口并在 <strong>{account.email}</strong> 的隔离浏览器中发起授权，点完允许后<strong>自动换取含 refresh_token 的 JSON 存入该账号，并立即实测反重力/GCP (200/403) 状态</strong>！
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setClientId(
                      '1071006060591-tmhssin2h21lcre235vtolojh4g403ep.apps.googleusercontent.com'
                    );
                    setClientSecret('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');
                    setScopes(
                      'https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/cclog https://www.googleapis.com/auth/experimentsandconfigs'
                    );
                    showToast('已填入反重力 (Antigravity) 官方 OAuth 预设，可直接点击下方按钮授权提取 RT！', 'success');
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-cyan-600/25 hover:bg-cyan-600/40 text-cyan-200 border border-cyan-500/40 font-medium shrink-0 transition"
                >
                  ⚡ 一键填入反重力官方预设
                </button>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">Google OAuth Client ID *</label>
                <input
                  type="text"
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  placeholder="xxxx.apps.googleusercontent.com"
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  Client Secret（桌面端应用若需要可填，纯 PKCE 公共客户端可留空）
                </label>
                <input
                  type="password"
                  value={clientSecret}
                  onChange={(e) => setClientSecret(e.target.value)}
                  placeholder="GOCSPX-..."
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">授权 Scopes（空格分隔）</label>
                <input
                  type="text"
                  value={scopes}
                  onChange={(e) => setScopes(e.target.value)}
                  placeholder="openid email profile https://www.googleapis.com/auth/cloud-platform"
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveClientAsDefault}
                  onChange={(e) => setSaveClientAsDefault(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-950 text-indigo-500"
                />
                保存此 Client ID / Scopes 为默认预设，下次其他账号一键复用
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-cyan-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoLogin}
                  onChange={(e) => setAutoLogin(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-950 text-cyan-500"
                />
                🕶 后台静默自动登录、2FA 与授权提取 RT（不控制鼠标；取消勾选则直接打开可见窗口手动完成）
              </label>

              {runningOAuth ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled
                    className="flex-1 py-2.5 px-3 rounded-xl text-xs font-semibold text-cyan-200 bg-cyan-950/60 border border-cyan-500/40"
                  >
                    正在等待指纹浏览器内点击确认授权 (最长等待 3 分钟，关窗也会自动中止)...
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelBuiltInOAuth}
                    className="py-2.5 px-4 rounded-xl text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 transition shrink-0 flex items-center gap-1"
                  >
                    <X className="w-4 h-4" />
                    中断等待
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleRunBuiltInOAuth}
                  className="w-full py-2.5 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 transition"
                >
                  启动本地回调并在该号隔离浏览器中授权取 RT JSON
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
