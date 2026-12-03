import React, { useState, useEffect } from 'react';
import {
  X,
  Settings,
  Lock,
  HardDrive,
  FolderOpen,
  RotateCcw,
  Plus,
  Shield,
  PackageCheck,
  Globe,
  Sparkles,
  Palette,
  Trash2,
  Edit3,
  Check,
  Search,
  RefreshCw,
} from 'lucide-react';
import {
  AppSettingsDto,
  BackupFileInfoDto,
  BatchImportResult,
  SubscriptionPlanPreset,
  SUBSCRIPTION_COLOR_PALETTE,
  SUBSCRIPTION_PLAN_PRESETS,
  AccountDto,
} from '../types';
import { callRpc, copyToClipboard, isMobileEnvironment } from '../rpc';
import { MobileStorage } from '../services/mobileStorage';

interface SettingsBackupModalProps {
  isOpen: boolean;
  settings: AppSettingsDto;
  accounts?: AccountDto[];
  initialTab?: 'prefs' | 'browser' | 'backup' | 'security' | 'subscriptions';
  onClose: () => void;
  onSettingsChanged: (newSettings: AppSettingsDto) => void;
  onDataRestored: () => void;
  onFilterBySubscription?: (planKey: string) => void;
  showToast: (msg: string, type?: 'success' | 'error' | 'warning') => void;
}

export const SettingsBackupModal: React.FC<SettingsBackupModalProps> = ({
  isOpen,
  settings,
  accounts = [],
  initialTab,
  onClose,
  onSettingsChanged,
  onDataRestored,
  onFilterBySubscription,
  showToast,
}) => {
  const [tab, setTab] = useState<
    'prefs' | 'browser' | 'backup' | 'security' | 'subscriptions'
  >(initialTab || 'prefs');

  // Custom Subscriptions State
  const [customSubs, setCustomSubs] = useState<SubscriptionPlanPreset[]>(
    settings.customSubscriptions || []
  );
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [newSubName, setNewSubName] = useState('');
  const [newSubShort, setNewSubShort] = useState('');
  const [newSubIcon, setNewSubIcon] = useState('⭐');
  const [newSubColor, setNewSubColor] = useState('purple');
  const [isSavingSub, setIsSavingSub] = useState(false);

  // Preferences
  const [totpOffset, setTotpOffset] = useState(settings.totpOffsetSeconds);
  const [exportTpl, setExportTpl] = useState(settings.defaultExportTemplate);
  const [smartCopy, setSmartCopy] = useState(settings.smartTotpCopy);
  const [maskFields, setMaskFields] = useState(settings.maskSensitiveFields);
  const [maskEmail, setMaskEmail] = useState(Boolean(settings.maskEmailAccount));

  const normalizeLangSetting = (val?: string) =>
    !val || val === 'default' ? 'match_region' : val;

  // Browser settings
  const [preferredBrowser, setPreferredBrowser] = useState(settings.preferredBrowser || 'auto');
  const [customBrowserPath, setCustomBrowserPath] = useState(settings.customBrowserPath || '');
  const [camoufoxPath, setCamoufoxPath] = useState(
    settings.camoufoxPath || settings.detectedCamoufoxPath || ''
  );
  const [deployingCamoufox, setDeployingCamoufox] = useState(false);
  const [deployingFpChromium, setDeployingFpChromium] = useState(false);
  const [refreshingKernels, setRefreshingKernels] = useState(false);
  const [defaultStartUrl, setDefaultStartUrl] = useState(
    settings.defaultStartUrl || 'https://myaccount.google.com/'
  );
  const [defaultBrowserLang, setDefaultBrowserLang] = useState(
    normalizeLangSetting(settings.defaultBrowserLang)
  );
  const [autoCheckGcpOnWarmup, setAutoCheckGcpOnWarmup] = useState(
    settings.autoCheckGcpOnWarmup === true
  );
  const [googleProxyEnabled, setGoogleProxyEnabled] = useState(
    Boolean(settings.googleProxyEnabled)
  );
  const [autoProbeGeoOnLaunch, setAutoProbeGeoOnLaunch] = useState(
    settings.autoProbeGeoOnLaunch !== false
  );

  // Master password
  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');

  // Backups
  const [backups, setBackups] = useState<BackupFileInfoDto[]>([]);
  const [portablePwd, setPortablePwd] = useState('');
  const [importStrategy, setImportStrategy] = useState<'skip' | 'overwrite'>('overwrite');
  const [rawAgbakText, setRawAgbakText] = useState('');
  const [showPasteAgbak, setShowPasteAgbak] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (initialTab) {
      setTab(isMobileEnvironment && initialTab === 'browser' ? 'prefs' : initialTab);
    }
    setTotpOffset(settings.totpOffsetSeconds);
    setExportTpl(settings.defaultExportTemplate);
    setSmartCopy(settings.smartTotpCopy);
    setMaskFields(settings.maskSensitiveFields);
    setMaskEmail(Boolean(settings.maskEmailAccount));
    setPreferredBrowser(settings.preferredBrowser || 'auto');
    setCustomBrowserPath(settings.customBrowserPath || '');
    setCamoufoxPath(settings.camoufoxPath || settings.detectedCamoufoxPath || '');
    setDefaultStartUrl(settings.defaultStartUrl || 'https://myaccount.google.com/');
    setDefaultBrowserLang(normalizeLangSetting(settings.defaultBrowserLang));
    setAutoCheckGcpOnWarmup(settings.autoCheckGcpOnWarmup === true);
    setGoogleProxyEnabled(Boolean(settings.googleProxyEnabled));
    setAutoProbeGeoOnLaunch(settings.autoProbeGeoOnLaunch !== false);
    setCurrentPwd('');
    setNewPwd('');
    setConfirmPwd('');
    setCustomSubs(settings.customSubscriptions || []);
    loadBackups();
    if (!isMobileEnvironment) {
      void refreshKernelDetection(false, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (isOpen && tab === 'browser' && !isMobileEnvironment) {
      void refreshKernelDetection(false, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, tab]);

  const refreshKernelDetection = async (showNotice = false, useDraftPaths = true) => {
    setRefreshingKernels(true);
    try {
      const payload = useDraftPaths
        ? { customBrowserPath, camoufoxPath }
        : {};
      const res = await callRpc<{
        paths?: Record<string, string>;
        settings?: AppSettingsDto;
      }>('detectBrowserKernels', payload);
      if (res?.settings) {
        onSettingsChanged(res.settings);
        if (!camoufoxPath && res.settings.detectedCamoufoxPath) {
          setCamoufoxPath(res.settings.detectedCamoufoxPath);
        }
      }
      if (showNotice) {
        const camoOk = Boolean(res?.settings?.kernelStatus?.camoufox?.installed || res?.paths?.camoufox);
        const fpOk = Boolean(res?.settings?.kernelStatus?.fp_chromium?.installed || res?.paths?.fp_chromium);
        showToast(
          `内核检测已刷新：Camoufox ${camoOk ? '✓ 已部署' : '未部署'} · FP-Chromium ${fpOk ? '✓ 已部署' : '未部署'}`,
          'success'
        );
      }
    } catch {
      if (showNotice) {
        showToast('刷新内核状态失败', 'error');
      }
    } finally {
      setRefreshingKernels(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setCustomSubs(settings.customSubscriptions || []);
    }
  }, [isOpen, settings.customSubscriptions]);

  const accountCountsBySub = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const a of accounts) {
      const p = (a.subscriptionPlan || '').trim();
      if (!p || p === 'none' || p === '无' || p === '无订阅') continue;
      map.set(p.toLowerCase(), (map.get(p.toLowerCase()) || 0) + 1);
    }
    return map;
  }, [accounts]);

  const startEditSub = (sub: SubscriptionPlanPreset) => {
    setEditingKey(sub.key);
    setNewSubName(sub.label);
    setNewSubShort(sub.shortLabel);
    setNewSubIcon(sub.icon || '⭐');
    setNewSubColor(sub.color || 'purple');
  };

  const cancelEditSub = () => {
    setEditingKey(null);
    setNewSubName('');
    setNewSubShort('');
    setNewSubIcon('⭐');
    setNewSubColor('purple');
  };

  const handleSaveCustomSubscription = async () => {
    const trimmedName = newSubName.trim();
    if (!trimmedName) {
      showToast('请输入订阅种类全名（如：Pixel 8 Pro 订阅）', 'warning');
      return;
    }

    setIsSavingSub(true);
    try {
      const colorStyle =
        SUBSCRIPTION_COLOR_PALETTE[newSubColor] || SUBSCRIPTION_COLOR_PALETTE.purple;
      const cleanShort = (newSubShort.trim() || trimmedName).slice(0, 8);
      const cleanKey = trimmedName;

      const newPreset: SubscriptionPlanPreset = {
        key: cleanKey,
        label: trimmedName,
        shortLabel: cleanShort,
        icon: newSubIcon || '⭐',
        color: newSubColor,
        badgeClass: colorStyle.badgeClass,
        dotClass: colorStyle.dotClass,
        isCustom: true,
      };

      let mergedList: SubscriptionPlanPreset[];
      if (editingKey) {
        // If editing an existing item
        mergedList = customSubs.map((c) =>
          c.key.toLowerCase() === editingKey.toLowerCase() ? newPreset : c
        );
        if (!mergedList.some((c) => c.key.toLowerCase() === cleanKey.toLowerCase())) {
          mergedList.push(newPreset);
        }
      } else {
        mergedList = [
          ...customSubs.filter(
            (c) =>
              c.key.toLowerCase() !== cleanKey.toLowerCase() &&
              c.label.toLowerCase() !== trimmedName.toLowerCase()
          ),
          newPreset,
        ];
      }

      const res = await callRpc<{ customSubscriptions: SubscriptionPlanPreset[] }>(
        'saveCustomSubscriptions',
        { subscriptions: mergedList }
      );

      const updatedList = res.customSubscriptions || mergedList;
      setCustomSubs(updatedList);
      onSettingsChanged({ ...settings, customSubscriptions: updatedList });

      cancelEditSub();
      showToast(
        editingKey
          ? `已成功更新订阅种类「${trimmedName}」`
          : `已成功添加订阅种类「${trimmedName}」`,
        'success'
      );
    } catch (err: any) {
      showToast(err.message || '保存订阅种类失败', 'error');
    } finally {
      setIsSavingSub(false);
    }
  };

  const handleDeleteCustomSubscription = async (key: string, label: string) => {
    const count =
      accountCountsBySub.get(key.toLowerCase()) ||
      accountCountsBySub.get(label.toLowerCase()) ||
      0;
    const warning =
      count > 0
        ? `确定要移除自定义订阅种类「${label}」吗？\n当前有 ${count} 个账号正在使用此订阅。移除后账号将保留该订阅文本，但不再列为固定预设选项。`
        : `确定要移除自定义订阅种类「${label}」吗？`;

    if (!window.confirm(warning)) return;
    try {
      const res = await callRpc<{ customSubscriptions: SubscriptionPlanPreset[] }>(
        'deleteCustomSubscription',
        {
          key,
          clearAccounts: false,
        }
      );
      const updatedList =
        res.customSubscriptions || customSubs.filter((c) => c.key !== key);
      setCustomSubs(updatedList);
      onSettingsChanged({ ...settings, customSubscriptions: updatedList });
      if (editingKey === key) cancelEditSub();
      showToast(`已移除自定义订阅种类「${label}」`, 'success');
    } catch (err: any) {
      showToast(err.message || '删除订阅种类失败', 'error');
    }
  };

  const handleJumpToFilter = (planKey: string) => {
    onFilterBySubscription?.(planKey);
    onClose();
  };

  const loadBackups = async () => {
    try {
      const list = await callRpc<BackupFileInfoDto[]>('listBackups');
      setBackups(list);
    } catch {
      setBackups([]);
    }
  };

  if (!isOpen) return null;

  const handleSavePrefs = async () => {
    try {
      const updated = await callRpc<AppSettingsDto>('savePreferences', {
        totpOffsetSeconds: Number(totpOffset) || 0,
        defaultExportTemplate: exportTpl,
        smartTotpCopy: smartCopy,
        maskSensitiveFields: maskFields,
        maskEmailAccount: maskEmail,
      });
      onSettingsChanged(updated);
      showToast('偏好设置已保存', 'success');
    } catch (err: any) {
      showToast(err.message || '保存设置失败', 'error');
    }
  };

  const handleSaveBrowserPrefs = async () => {
    try {
      const updated = await callRpc<AppSettingsDto>('saveBrowserSettings', {
        preferredBrowser,
        customBrowserPath,
        camoufoxPath,
        defaultStartUrl,
        defaultBrowserLang,
        autoCheckGcpOnWarmup,
        googleProxyEnabled,
        autoProbeGeoOnLaunch,
        enableGoogleQrSmsHelper: Boolean(settings.enableGoogleQrSmsHelper),
        oauthClientId: settings.oauthClientId,
        oauthClientSecret: settings.oauthClientSecret,
        oauthScopes: settings.oauthScopes,
      });
      onSettingsChanged(updated);
      showToast('独立养号浏览器全局设置已保存', 'success');
    } catch (err: any) {
      showToast(err.message || '保存失败', 'error');
    }
  };

  const handlePickBrowserExe = async () => {
    try {
      const res = await callRpc<{ canceled: boolean; path: string }>('pickBrowserExecutable');
      if (!res.canceled && res.path) {
        setCustomBrowserPath(res.path);
        if (preferredBrowser !== 'fp_chromium') {
          setPreferredBrowser('custom');
        }
      }
    } catch (err: any) {
      showToast(err.message || '选择文件失败', 'error');
    }
  };

  const handlePickCamoufoxExe = async () => {
    try {
      const res = await callRpc<{ canceled: boolean; path: string }>('pickCamoufoxExecutable');
      if (!res.canceled && res.path) {
        setCamoufoxPath(res.path);
        showToast(`已选择 Camoufox 内核: ${res.path}`, 'success');
      }
    } catch (err: any) {
      showToast(err.message || '选择 Camoufox 文件失败', 'error');
    }
  };

  const kernelStatus = settings.kernelStatus;
  const chromeInstalled = Boolean(kernelStatus?.chrome?.installed || settings.detectedChromePath);
  const edgeInstalled = Boolean(kernelStatus?.edge?.installed || settings.detectedEdgePath);
  const camoInstalled = Boolean(
    kernelStatus?.camoufox?.installed || settings.detectedCamoufoxPath
  );
  const fpInstalled = Boolean(
    kernelStatus?.fp_chromium?.installed || settings.detectedFpChromiumPath
  );
  const chromeVer = kernelStatus?.chrome?.majorVersion || 0;
  const edgeVer = kernelStatus?.edge?.majorVersion || 0;
  const camoVer = kernelStatus?.camoufox?.majorVersion || 0;
  const fpVer = kernelStatus?.fp_chromium?.majorVersion || 0;
  const camoPathInvalid =
    Boolean(kernelStatus?.camoufox?.configuredInvalid) ||
    Boolean(camoufoxPath.trim() && !camoInstalled);
  const fpPathInvalid = Boolean(kernelStatus?.fp_chromium?.configuredInvalid);

  const handleOpenKernelFolder = async (kernel: 'camoufox' | 'fp_chromium') => {
    try {
      const res = await callRpc<{ path: string }>('openKernelFolder', { kernel });
      if (res?.path) {
        showToast(`已打开内核目录：${res.path}`, 'success');
      }
    } catch (err: any) {
      showToast(err.message || '打开内核目录失败', 'error');
    }
  };

  const handleAutoDeployCamoufox = async () => {
    const force = camoInstalled;
    if (
      force &&
      !window.confirm('检测到本地已部署 Camoufox 内核，确定要重新下载并覆盖当前内核吗？')
    ) {
      return;
    }
    setDeployingCamoufox(true);
    showToast(
      force
        ? '正在重新下载并覆盖 Camoufox 内核（约 470MB），请稍候...'
        : '正在从 GitHub 下载并部署 Camoufox 内核（约 470MB），请稍候...',
      'success'
    );
    try {
      const res = await callRpc<{
        deployed: boolean;
        alreadyInstalled?: boolean;
        path: string;
        settings?: AppSettingsDto;
      }>('autoDeployCamoufoxKernel', { force });
      if (res.path) {
        setCamoufoxPath(res.path);
      }
      if (res.settings) {
        onSettingsChanged(res.settings);
      }
      showToast(
        res.alreadyInstalled
          ? `✓ 检测到本地已部署 Camoufox 内核，已直接关联，无需重复下载：${res.path}`
          : `✓ Camoufox 指纹内核已部署就绪：${res.path}`,
        'success'
      );
    } catch (err: any) {
      showToast(err.message || '自动下载部署 Camoufox 内核失败', 'error');
    } finally {
      setDeployingCamoufox(false);
    }
  };

  const handleAutoDeployFpChromium = async () => {
    const force = fpInstalled;
    if (
      force &&
      !window.confirm(
        '检测到本地已部署 Fingerprint-Chromium 内核，确定要重新下载并覆盖当前内核吗？'
      )
    ) {
      return;
    }
    setDeployingFpChromium(true);
    showToast(
      force
        ? '正在重新下载并覆盖 Fingerprint-Chromium 内核（约 185MB），请稍候...'
        : '正在从 GitHub 下载并部署 Fingerprint-Chromium 内核（约 185MB），请稍候...',
      'success'
    );
    try {
      const res = await callRpc<{
        deployed: boolean;
        alreadyInstalled?: boolean;
        path: string;
        settings?: AppSettingsDto;
      }>('autoDeployFpChromiumKernel', { force });
      if (res.settings) {
        onSettingsChanged(res.settings);
      }
      showToast(
        res.alreadyInstalled
          ? `✓ 检测到本地已部署 Fingerprint-Chromium 内核，已直接关联，无需重复下载：${res.path}`
          : `✓ Fingerprint-Chromium 指纹内核已部署就绪：${res.path}`,
        'success'
      );
    } catch (err: any) {
      showToast(err.message || '自动下载部署 Fingerprint-Chromium 内核失败', 'error');
    } finally {
      setDeployingFpChromium(false);
    }
  };

  const handleSetMasterPassword = async () => {
    if (newPwd.length < 4) {
      showToast('主密码长度至少需要 4 位', 'warning');
      return;
    }
    if (newPwd !== confirmPwd) {
      showToast('两次输入的新主密码不一致', 'warning');
      return;
    }
    try {
      const res = await callRpc<{ settings: AppSettingsDto }>('setMasterPassword', {
        newPassword: newPwd,
        currentPassword: currentPwd,
      });
      onSettingsChanged(res.settings);
      setCurrentPwd('');
      setNewPwd('');
      setConfirmPwd('');
      showToast('启动主密码已启用/更新！下次打开软件需输入主密码解锁', 'success');
    } catch (err: any) {
      showToast(err.message || '设置主密码失败', 'error');
    }
  };

  const handleDisableMasterPassword = async () => {
    if (!currentPwd) {
      showToast('请输入当前主密码以关闭保护', 'warning');
      return;
    }
    try {
      const res = await callRpc<{ settings: AppSettingsDto }>('disableMasterPassword', {
        currentPassword: currentPwd,
      });
      onSettingsChanged(res.settings);
      setCurrentPwd('');
      showToast('已恢复为本机免密透明加密模式', 'success');
    } catch (err: any) {
      showToast(err.message || '验证失败', 'error');
    }
  };

  const handleCreateManualBackup = async () => {
    try {
      await callRpc('createManualBackup', { label: '手动快照' });
      await loadBackups();
      showToast('已创建本地数据库备份快照', 'success');
    } catch (err: any) {
      showToast(err.message || '备份失败', 'error');
    }
  };

  const handleRestoreLocal = async (b: BackupFileInfoDto) => {
    if (
      !window.confirm(
        `确定要恢复到备份【${b.fileName} (${b.createdAt})】吗？\n恢复前系统会自动备份一次当前状态。`
      )
    ) {
      return;
    }
    try {
      const res = await callRpc<{ settings: AppSettingsDto }>('restoreLocalBackup', {
        fullPath: b.fullPath,
      });
      onSettingsChanged(res.settings);
      onDataRestored();
      await loadBackups();
      showToast('已成功从备份恢复数据！', 'success');
    } catch (err: any) {
      showToast(err.message || '恢复备份失败', 'error');
    }
  };

  const handleExportPortable = async (copyOnly = false) => {
    if (portablePwd.length < 4) {
      showToast('请先设置至少 4 位备份加密密码', 'warning');
      return;
    }
    try {
      if (copyOnly && isMobileEnvironment) {
        const { encryptedContent } = await MobileStorage.exportPortableAgbakContent(portablePwd);
        await copyToClipboard(encryptedContent);
        showToast('已复制加密备份串 (AGBAK1:...)，可直接发微信/QQ到电脑或另一台手机导入！', 'success');
        return;
      }
      const res = await callRpc<{ saved: boolean; filePath: string }>('exportPortableBackupFile', {
        password: portablePwd,
      });
      if (res.saved) {
        showToast(`跨端加密备份包已导出: ${res.filePath}`, 'success');
      }
    } catch (err: any) {
      showToast(err.message || '导出加密包失败', 'error');
    }
  };

  const handleImportPortable = async (fromRawText = false) => {
    if (portablePwd.length < 4 && (!fromRawText || rawAgbakText.trim().startsWith('AGBAK1:'))) {
      showToast('请输入备份包的解密密码 (至少4位)', 'warning');
      return;
    }
    if (fromRawText && !rawAgbakText.trim()) {
      showToast('请先粘贴 AGBAK1:... 加密备份内容或 JSON 内容', 'warning');
      return;
    }
    try {
      const res = await callRpc<{ canceled: boolean; result?: BatchImportResult }>(
        'importPortableBackupFile',
        {
          password: portablePwd,
          duplicateStrategy: importStrategy,
          ...(fromRawText ? { rawPackageContent: rawAgbakText.trim() } : {}),
        }
      );
      if (!res.canceled && res.result) {
        onDataRestored();
        setRawAgbakText('');
        setShowPasteAgbak(false);
        showToast(
          `跨端同步完成：新增 ${res.result.inserted} 条，覆盖更新 ${res.result.updated} 条，跳过 ${res.result.skipped} 条`,
          'success'
        );
      }
    } catch (err: any) {
      showToast(err.message || '解密或导入备份包失败', 'error');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-2 sm:p-4">
      <div className="bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92dvh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-3.5 sm:px-5 py-3 border-b border-slate-800 gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Settings className="w-5 h-5 text-indigo-400 shrink-0" />
            <h2 className="text-sm sm:text-base font-semibold text-slate-100 truncate">
              {isMobileEnvironment ? '系统偏好、跨端同步与安全设置' : '系统偏好、独立浏览器与数据备份'}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sub Tabs */}
        <div className="flex border-b border-slate-800 px-3 sm:px-5 gap-1 bg-slate-950/40 overflow-x-auto no-scrollbar">
          {[
            { id: 'prefs', label: '复制格式 & 2FA校准', icon: Settings, show: true },
            { id: 'subscriptions', label: '⭐ 自定义订阅种类', icon: Sparkles, show: true },
            { id: 'browser', label: '独立隔离浏览器', icon: Globe, show: !isMobileEnvironment },
            { id: 'backup', label: '跨端同步 & 备份', icon: HardDrive, show: true },
            { id: 'security', label: '主密码保护', icon: Lock, show: true },
          ]
            .filter((t) => t.show)
            .map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id as any)}
                  className={`flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium border-b-2 whitespace-nowrap shrink-0 transition ${
                    tab === t.id
                      ? 'border-indigo-500 text-indigo-300'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  {t.label}
                </button>
              );
            })}
        </div>

        <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-4">
          {tab === 'prefs' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  主列表「拷串」按钮默认单号导出格式
                </label>
                <input
                  type="text"
                  value={exportTpl}
                  onChange={(e) => setExportTpl(e.target.value)}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-indigo-200 focus:outline-none focus:border-indigo-500"
                />
                <div className="flex gap-2 mt-1.5">
                  <button
                    type="button"
                    onClick={() => setExportTpl('{email}----{password}----{twoFaSecret}')}
                    className="text-[11px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 hover:bg-slate-700"
                  >
                    设为：账号----密码----2FA
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setExportTpl('{email}----{password}----{recoveryEmail}----{twoFaSecret}')
                    }
                    className="text-[11px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 hover:bg-slate-700"
                  >
                    设为：账号----密码----辅邮----2FA
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  2FA 动态验证码系统时间偏移校准（秒）
                </label>
                <input
                  type="number"
                  value={totpOffset}
                  onChange={(e) => setTotpOffset(parseInt(e.target.value || '0', 10))}
                  className="w-40 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  正常保持为 0 即可；若电脑系统时间比标准时间慢 15 秒导致验证码报错，可填 +15。
                </p>
              </div>

              <div className="space-y-2.5 pt-1">
                <label className="flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={smartCopy}
                    onChange={(e) => setSmartCopy(e.target.checked)}
                    className="rounded border-slate-600 bg-slate-950 text-indigo-500"
                  />
                  <span>
                    <strong>2FA 临界秒防过期保护：</strong>当倒计时剩余 ≤ 2 秒点击复制时，自动复制下一周期验证码并提示
                  </span>
                </label>

                <label className="flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={maskFields}
                    onChange={(e) => setMaskFields(e.target.checked)}
                    className="rounded border-slate-600 bg-slate-950 text-indigo-500"
                  />
                  <span>
                    <strong>主界面防窥遮罩：</strong>默认隐藏密码明文（一键复制仍直接复制真实密码，截图不泄密）
                  </span>
                </label>

                <label className="flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={maskEmail}
                    onChange={(e) => setMaskEmail(e.target.checked)}
                    className="rounded border-slate-600 bg-slate-950 text-indigo-500"
                  />
                  <span>
                    <strong>截图防窥·隐藏邮箱账号：</strong>脱敏遮罩邮箱前缀（如 da****08@gmail.com），方便截图分享给他人时不泄露账号隐私；点击复制仍直接复制真实邮箱
                  </span>
                </label>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleSavePrefs}
                  className="px-5 py-2 rounded-lg text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500"
                >
                  保存偏好设置
                </button>
              </div>
            </div>
          )}

          {tab === 'browser' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-violet-950/25 border border-violet-500/30 text-xs text-slate-300 leading-relaxed">
                🛡️ <strong>官方 Chrome 原生物理隔离引擎（免装指纹浏览器 · 零插件 · 零注入 · 零风控）：</strong>每个账号分配独享的{' '}
                <code className="text-violet-300">profiles/acct_&#123;id&#125;</code> 独立沙箱目录，
                <strong>Cookie、缓存、存储与会话 100% 彻底物理隔离，绝不串号</strong>；杜绝一切插件注入与脚本篡改（从根源消除谷歌 <code className="text-amber-300">rhlk=le</code> 风控拦截）；
                结合<strong>单号专属代理通道</strong>与 <strong>WebRTC UDP 漏网封堵</strong>，配合系统原生外部悬浮领航栏（安全拟人键入与实时 2FA），为账号提供最纯净的防封养号环境。
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  选择用于开启隔离养号环境的浏览器引擎
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[
                    {
                      id: 'auto',
                      label: '🛡️ 官方 Google Chrome 纯净物理隔离（老号推荐）',
                      desc: chromeInstalled
                        ? `✓ 已检测到 Chrome${chromeVer ? ` v${chromeVer}` : ''} · 100% 官方正版 · 独立沙箱 + 专属代理`
                        : '检测官方 Chrome · 账号间 100% 独立物理沙箱',
                      matchIds: ['auto', 'builtin_fp'],
                    },
                    {
                      id: 'camoufox',
                      label: '🦊 Camoufox 开源 C++ 指纹内核（防多号关联）',
                      desc: camoInstalled
                        ? `✓ 内核已部署${camoVer ? ` · v${camoVer}` : ''} · Firefox 底层硬件/Canvas/时区真伪装`
                        : camoPathInvalid
                        ? '⚠️ 所选 Camoufox 路径不存在，请重新选择或一键部署'
                        : '未部署 · 支持下方一键下载（新号注册/防同机关联）',
                      matchIds: ['camoufox'],
                    },
                    {
                      id: 'fp_chromium',
                      label: '🧬 Fingerprint-Chromium 开源指纹内核',
                      desc: fpInstalled
                        ? `✓ 内核已部署${fpVer ? ` · v${fpVer}` : ''} · Chromium 底层种子 + 时区锁定`
                        : fpPathInvalid
                        ? '⚠️ 所选路径不存在，请重新选择或一键部署'
                        : '未部署 · 支持下方一键下载（Chromium 底层 --fingerprint）',
                      matchIds: ['fp_chromium'],
                    },
                    {
                      id: 'edge',
                      label: 'Microsoft Edge 纯净物理隔离',
                      desc: edgeInstalled
                        ? `✓ 已检测到 Edge${edgeVer ? ` v${edgeVer}` : ''} · 外部进程 · 独立沙箱 + 专属代理`
                        : '未检测到 Edge 默认路径',
                      matchIds: ['edge'],
                    },
                    {
                      id: 'chrome',
                      label: 'Google Chrome 原生模式（历史兼容）',
                      desc: chromeInstalled
                        ? `✓ 已检测到 Chrome${chromeVer ? ` v${chromeVer}` : ''} · 直接加载对应账号的历史独立缓存`
                        : '未检测到 Chrome 默认路径',
                      matchIds: ['chrome'],
                    },
                    {
                      id: 'custom',
                      label: '指定其他 Chromium 内核浏览器',
                      desc: '如 Brave / 便携版 Chromium · 独立沙箱隔离',
                      matchIds: ['custom'],
                    },
                  ].map((opt) => {
                    const isSelected = opt.matchIds.includes(preferredBrowser);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setPreferredBrowser(opt.id)}
                        className={`p-2.5 rounded-lg border text-left transition ${
                          isSelected
                            ? 'bg-violet-500/15 border-violet-500/45 text-violet-200'
                            : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <div className="text-xs font-medium">{opt.label}</div>
                        <div className="text-[11px] text-slate-400 truncate mt-0.5">{opt.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {(preferredBrowser === 'custom' || preferredBrowser === 'fp_chromium') && (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                    <label className="text-xs font-medium text-slate-300">
                      {preferredBrowser === 'fp_chromium'
                        ? 'Fingerprint-Chromium 可执行文件 (chrome.exe) 路径（留空自动查找本地内核目录）'
                        : '自定义 Chromium 内核浏览器 (.exe) 路径'}
                    </label>
                    {preferredBrowser === 'fp_chromium' && (
                      <button
                        type="button"
                        disabled={deployingFpChromium}
                        onClick={handleAutoDeployFpChromium}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border disabled:opacity-50 transition ${
                          fpInstalled
                            ? 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/35'
                            : 'bg-cyan-500/20 hover:bg-cyan-500/35 text-cyan-200 border-cyan-500/40'
                        }`}
                      >
                        {deployingFpChromium
                          ? '⏳ 正在下载部署...'
                          : fpInstalled
                          ? `✓ 已部署${fpVer ? ` v${fpVer}` : ''} · 重新安装`
                          : '⚡ 一键下载部署 Fingerprint-Chromium'}
                      </button>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={customBrowserPath}
                      onChange={(e) => setCustomBrowserPath(e.target.value)}
                      placeholder={
                        preferredBrowser === 'fp_chromium'
                          ? settings.detectedFpChromiumPath || 'D:\\ai\\kernels\\fp-chromium\\chrome.exe'
                          : 'C:\\...\\chrome.exe'
                      }
                      className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-cyan-500"
                    />
                    <button
                      type="button"
                      onClick={handlePickBrowserExe}
                      className="px-3 py-2 rounded-lg text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                    >
                      浏览选择...
                    </button>
                  </div>
                </div>
              )}

              {/* Open-Source Fingerprint Kernels One-Click Deploy & Status Panel */}
              <div className="p-3.5 rounded-xl bg-amber-950/15 border border-amber-500/30 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-amber-500/20">
                  <div className="text-xs font-semibold text-slate-100 flex items-center gap-2">
                    <span>🧬 本地浏览器内核部署监控</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      共 {[chromeInstalled, edgeInstalled, camoInstalled, fpInstalled].filter(Boolean).length}/4 可用
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={refreshingKernels}
                    onClick={() => refreshKernelDetection(true, true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 disabled:opacity-50 transition"
                  >
                    <RefreshCw className={`w-3 h-3 ${refreshingKernels ? 'animate-spin' : ''}`} />
                    {refreshingKernels ? '检测中...' : '重新检测内核'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[
                    {
                      key: 'chrome',
                      title: '🛡️ 官方 Chrome',
                      installed: chromeInstalled,
                      ver: chromeVer,
                      path: kernelStatus?.chrome?.path || settings.detectedChromePath || '',
                      invalid: false,
                    },
                    {
                      key: 'edge',
                      title: '🌊 Microsoft Edge',
                      installed: edgeInstalled,
                      ver: edgeVer,
                      path: kernelStatus?.edge?.path || settings.detectedEdgePath || '',
                      invalid: false,
                    },
                    {
                      key: 'fp_chromium',
                      title: '🧬 FP-Chromium',
                      installed: fpInstalled,
                      ver: fpVer,
                      path: kernelStatus?.fp_chromium?.path || settings.detectedFpChromiumPath || '',
                      invalid: fpPathInvalid,
                    },
                    {
                      key: 'camoufox',
                      title: '🦊 Camoufox',
                      installed: camoInstalled,
                      ver: camoVer,
                      path: kernelStatus?.camoufox?.path || settings.detectedCamoufoxPath || '',
                      invalid: camoPathInvalid,
                    },
                  ].map((item) => (
                    <div
                      key={item.key}
                      title={item.path || '未检测到可执行文件'}
                      className="px-2.5 py-2 rounded-lg bg-slate-950/75 border border-slate-800 flex flex-col gap-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-slate-200">{item.title}</span>
                        <span
                          className={`px-1.5 py-0.2 rounded text-[10px] border shrink-0 ${
                            item.installed
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                              : item.invalid
                              ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                              : 'bg-slate-800 text-slate-400 border-slate-700'
                          }`}
                        >
                          {item.installed
                            ? `✓ 已部署${item.ver ? ` v${item.ver}` : ''}`
                            : item.invalid
                            ? '⚠️ 路径无效'
                            : '未部署'}
                        </span>
                      </div>
                      <div className="text-[10px] font-mono text-slate-400 truncate">
                        {item.path || '尚未检测到可用可执行文件'}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="text-xs font-semibold text-amber-200 flex items-center gap-1.5">
                    <span>🦊 Camoufox 开源指纹内核路径</span>
                    <span
                      className={`px-1.5 py-0.2 rounded text-[10px] font-normal border ${
                        camoInstalled
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                          : camoPathInvalid
                          ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                          : 'bg-slate-800 text-slate-400 border-slate-700'
                      }`}
                    >
                      {camoInstalled
                        ? `✓ 已部署${camoVer ? ` v${camoVer}` : ''}`
                        : camoPathInvalid
                        ? '⚠️ 配置路径无效'
                        : '未部署'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleOpenKernelFolder('camoufox')}
                      className="px-2 py-1 rounded-lg text-[11px] bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 transition"
                    >
                      📂 目录
                    </button>
                    <button
                      type="button"
                      disabled={deployingCamoufox}
                      onClick={handleAutoDeployCamoufox}
                      className={`px-3 py-1 rounded-lg text-[11px] font-semibold border disabled:opacity-50 transition ${
                        camoInstalled
                          ? 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/35'
                          : 'bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 border-amber-500/40'
                      }`}
                    >
                      {deployingCamoufox
                        ? '⏳ 正在下载部署 Camoufox...'
                        : camoInstalled
                        ? '✓ 已部署 · 重新安装'
                        : '⚡ 一键自动下载部署 Camoufox 内核'}
                    </button>
                  </div>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={camoufoxPath}
                    onChange={(e) => setCamoufoxPath(e.target.value)}
                    placeholder="D:\ai\kernels\camoufox\camoufox.exe（或留空自动检测缓存）"
                    className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-amber-100 focus:outline-none focus:border-amber-500"
                  />
                  <button
                    type="button"
                    onClick={handlePickCamoufoxExe}
                    className="px-3 py-2 rounded-lg text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 shrink-0"
                  >
                    浏览选择...
                  </button>
                </div>

                {/* Fingerprint-Chromium Quick Status & Deploy Strip */}
                <div className="pt-2.5 border-t border-amber-500/20 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-cyan-200 flex flex-wrap items-center gap-1.5">
                    <span>🧬 Fingerprint-Chromium 内核</span>
                    <span
                      className={`px-1.5 py-0.2 rounded text-[10px] font-normal border ${
                        fpInstalled
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                          : fpPathInvalid
                          ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                          : 'bg-slate-800 text-slate-400 border-slate-700'
                      }`}
                    >
                      {fpInstalled
                        ? `✓ 已部署${fpVer ? ` v${fpVer}` : ''}`
                        : fpPathInvalid
                        ? '⚠️ 配置路径无效'
                        : '未部署'}
                    </span>
                    {fpInstalled && (kernelStatus?.fp_chromium?.path || settings.detectedFpChromiumPath) && (
                      <code className="text-[10px] font-mono text-slate-400 truncate max-w-52">
                        {kernelStatus?.fp_chromium?.path || settings.detectedFpChromiumPath}
                      </code>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleOpenKernelFolder('fp_chromium')}
                      className="px-2 py-1 rounded-lg text-[11px] bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 transition"
                    >
                      📂 目录
                    </button>
                    <button
                      type="button"
                      disabled={deployingFpChromium}
                      onClick={handleAutoDeployFpChromium}
                      className={`px-3 py-1 rounded-lg text-[11px] font-semibold border disabled:opacity-50 transition ${
                        fpInstalled
                          ? 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/35'
                          : 'bg-cyan-500/20 hover:bg-cyan-500/35 text-cyan-200 border-cyan-500/40'
                      }`}
                    >
                      {deployingFpChromium
                        ? '⏳ 正在下载部署 FP-Chromium...'
                        : fpInstalled
                        ? '✓ 已部署 · 重新安装'
                        : '⚡ 一键自动下载部署 Fingerprint-Chromium 内核'}
                    </button>
                  </div>
                </div>

                <p className="text-[11px] text-slate-400 leading-relaxed">
                  说明：老号建议保持全局为「官方 Chrome」以延续现有 Cookie 登录态；可在单个账号的「环境设置」里单独切换为
                  <strong className="text-amber-300"> Camoufox </strong>或
                  <strong className="text-cyan-300"> Fingerprint-Chromium </strong>进行测试（各自独立目录，互不覆盖 Cookie）。
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  点击「养号」启动时的默认打开页面
                </label>
                <input
                  type="text"
                  value={defaultStartUrl}
                  onChange={(e) => setDefaultStartUrl(e.target.value)}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-cyan-500"
                />
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {[
                    { label: 'Google 账号中心', url: 'https://myaccount.google.com/' },
                    { label: 'Gmail 邮箱', url: 'https://mail.google.com/' },
                    { label: 'Google 首页', url: 'https://www.google.com/' },
                    { label: '空白页 / 仅打开窗口', url: 'about:blank' },
                  ].map((u) => (
                    <button
                      key={u.url}
                      type="button"
                      onClick={() => setDefaultStartUrl(u.url)}
                      className="text-[11px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 hover:bg-slate-700"
                    >
                      {u.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  全局默认浏览器语言（单号可单独覆盖）
                </label>
                <select
                  value={defaultBrowserLang}
                  onChange={(e) => setDefaultBrowserLang(e.target.value)}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
                >
                  <option value="match_region">按账号注册国家自动匹配 (默认推荐，减少风控)</option>
                  <option value="en-US">统一默认英文 (en-US)</option>
                  <option value="zh-CN">简体中文 (zh-CN · 浏览器界面与Google页面均显示中文)</option>
                  <option value="zh-TW">繁体中文 (zh-TW)</option>
                  <option value="system">跟随本机 Windows 系统默认语言</option>
                </select>
              </div>

              <div className="p-3.5 rounded-xl bg-cyan-950/20 border border-cyan-500/30 space-y-2">
                <label className="flex items-start gap-2.5 text-xs text-slate-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoCheckGcpOnWarmup}
                    onChange={(e) => setAutoCheckGcpOnWarmup(e.target.checked)}
                    className="mt-0.5 rounded border-slate-600 bg-slate-950 text-cyan-500"
                  />
                  <div>
                    <div className="font-semibold text-cyan-200">
                      自动获取 GCP 与反重力 403 状态（RT 直测 + 养号浏览器只读检测）
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                      • <strong>反重力 RT 直测：</strong>录入或导入 RT JSON 时，秒级直连 <code>cloudcode-pa/v1internal:loadCodeAssist</code> 检测返回 200（正常可用+套餐）还是 403（GCP被封）。这是普通 API 调用，风险很低。
                      <br />• <strong>无 RT 时的浏览器检测：</strong><strong>关闭养号窗口后</strong>，会用无界面 Chrome（带调试端口）复用该号 Cookie 访问服务受限页与 GCP 控制台。
                      <br />
                      <span className="text-amber-300">
                        ⚠️ 这种后台无头访问在谷歌看来接近"Cookie 被盗用"，因此<strong>入库未满 7 天的账号一律跳过自动检测</strong>（仍可手动点「测GCP」）。建议默认保持关闭。
                      </span>
                    </div>
                  </div>
                </label>
              </div>

              {!isMobileEnvironment && (
                <div className="p-3.5 rounded-xl bg-amber-950/20 border border-amber-500/30 space-y-2">
                  <label className="flex items-start gap-2.5 text-xs text-slate-100 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(settings.urlInterceptionEnabled)}
                      onChange={async (e) => {
                        const nextVal = e.target.checked;
                        try {
                          const res = await callRpc<{ enabled: boolean }>('toggleUrlInterception', {
                            enable: nextVal,
                          });
                          onSettingsChanged({ ...settings, urlInterceptionEnabled: res.enabled });
                          showToast(
                            res.enabled
                              ? '✓ 已开启外链自动接管：反重力 / Claude / ChatGPT / Google 登录授权链接将自动转入隔离指纹浏览器'
                              : '已关闭外链自动接管：所有外链恢复由系统默认浏览器打开',
                            'success'
                          );
                        } catch (err: any) {
                          showToast(err.message || '切换外链拦截状态失败', 'error');
                        }
                      }}
                      className="mt-0.5 rounded border-slate-600 bg-slate-950 text-amber-500"
                    />
                    <div>
                      <div className="font-semibold text-amber-200 flex items-center gap-2">
                        <span>🔗 Windows 系统外链自动接管（反重力 / Claude / ChatGPT / Google）</span>
                        <span
                          className={`px-1.5 py-0.2 rounded text-[10px] font-normal border ${
                            settings.urlInterceptionEnabled
                              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                              : 'bg-slate-800 text-slate-400 border-slate-700'
                          }`}
                        >
                          {settings.urlInterceptionEnabled ? '已接管生效中' : '未启用'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                        开启后，当你在本地客户端（如 Claude Code、Antigravity 反重力、Cursor、Codex 等）点击登录弹出的{' '}
                        <code className="text-amber-300">claude.ai</code>、
                        <code className="text-amber-300">console.anthropic.com</code>、
                        <code className="text-amber-300">accounts.google.com</code>、
                        <code className="text-amber-300">chatgpt.com</code> 等外链时，
                        <strong>将自动拦截并路由到当前激活账号的独立指纹浏览器中打开</strong>（非目标外链会自动无感转发给原默认浏览器）。
                      </div>
                    </div>
                  </label>
                </div>
              )}

              {!isMobileEnvironment && (
                <div className="p-3.5 rounded-xl bg-violet-950/20 border border-violet-500/30 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <label className="flex items-start gap-2.5 text-xs text-slate-100 cursor-pointer flex-1">
                      <input
                        type="checkbox"
                        checked={Boolean(settings.enableGoogleQrSmsHelper)}
                        onChange={async (e) => {
                          const nextVal = e.target.checked;
                          try {
                            const res = await callRpc<{
                              enabled: boolean;
                              extensionDir: string;
                              fpChromiumReady: boolean;
                            }>('toggleGoogleQrSmsHelper', { enable: nextVal });
                            onSettingsChanged({
                              ...settings,
                              enableGoogleQrSmsHelper: res.enabled,
                              googleQrSmsHelperDir: res.extensionDir,
                            });
                            showToast(
                              res.enabled
                                ? res.fpChromiumReady
                                  ? '✓ 已全局开启 Google QR 降级短信助手（建议过完短信验证后关闭，恢复零插件纯净浏览）'
                                  : '✓ 已全局开启 QR 降级短信助手；若使用新版 Chrome 137+ 不生效，请部署 FP-Chromium 内核'
                                : '✓ 已关闭 Google QR 降级短信助手：浏览时将保持 0 插件纯净启动',
                              res.enabled ? 'warning' : 'success'
                            );
                          } catch (err: any) {
                            showToast(err.message || '切换 QR 降级短信助手状态失败', 'error');
                          }
                        }}
                        className="mt-0.5 rounded border-slate-600 bg-slate-950 text-violet-500"
                      />
                      <div>
                        <div className="font-semibold text-violet-200 flex flex-wrap items-center gap-2">
                          <span>📲 Google 扫码降级短信助手 (google-qr-sms-helper v1.7.3 · GCP直通短信+手机号防回弹闭环版)</span>
                          <span
                            className={`px-1.5 py-0.2 rounded text-[10px] font-normal border ${
                              settings.enableGoogleQrSmsHelper
                                ? 'bg-amber-500/20 text-amber-300 border-amber-500/35'
                                : 'bg-slate-800 text-slate-400 border-slate-700'
                            }`}
                          >
                            {settings.enableGoogleQrSmsHelper
                              ? '待机就绪 · 仅降级后生效'
                              : '默认关闭 · 零插件痕迹'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                          • <strong>适用场景</strong>：账号已能在浏览器正常登录，在 Antigravity / Gemini / Cloud Console 触发二次扫码验证时，进入 <code className="text-slate-300">console.cloud.google.com/?cloudshell=true</code> → <code className="text-slate-300">Verify</code> 即可稳定降级为 <strong>6 位短信验证</strong>（完整剥离 11 项 Client Hints 并自动撤防）。
                          <br />• <span className="text-amber-300">⚠️ <strong>不适用场景</strong>：账号在 <strong>Gmail 首次普通登录（GlifWebSignIn）</strong> 阶段直接卡扫码 / 手机风控时，Google 服务端未开放短信出口，强行跳转输入手机号必报「Something went wrong / Restart」；此类情况请关闭本插件，使用原生 Chrome + 干净住宅 IP / 实体卡号或手机端完成登录。</span>
                          <br />• 平时仍建议<strong>保持关闭</strong>（需要时可在浏览器顶部悬浮栏{' '}
                          <code className="text-violet-300">🧰 工具 ▾</code>{' '}
                          里按当前窗口临时开关）。官方 Chrome 137+ 已禁用 <code className="text-slate-300">--load-extension</code>，临时开启时会自动复用 <strong>FP-Chromium</strong> 内核并保留登录态。
                        </div>
                      </div>
                    </label>

                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await callRpc<{ path: string }>('openGoogleQrSmsHelperFolder');
                          showToast(`已打开插件目录：${res.path}`, 'success');
                        } catch (err: any) {
                          showToast(err.message || '打开插件目录失败', 'error');
                        }
                      }}
                      className="shrink-0 px-2.5 py-1.5 rounded-lg text-[11px] bg-slate-900 hover:bg-slate-800 text-violet-200 border border-violet-500/35 transition whitespace-nowrap"
                    >
                      📂 打开插件目录
                    </button>
                  </div>
                </div>
              )}

              <div className="p-3.5 rounded-xl bg-sky-950/25 border border-sky-500/30 space-y-2.5">
                <label className="flex items-start gap-2.5 text-xs text-slate-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={googleProxyEnabled}
                    onChange={(e) => setGoogleProxyEnabled(e.target.checked)}
                    className="mt-0.5 rounded border-slate-600 bg-slate-950 text-sky-500"
                  />
                  <div>
                    <div className="font-semibold text-sky-200 flex items-center gap-2">
                      <span>🌐 Google 账号默认启用浏览器代理（默认关闭 · 仅手动开启）</span>
                      <span
                        className={`px-1.5 py-0.2 rounded text-[10px] font-normal border ${
                          googleProxyEnabled
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35'
                            : 'bg-slate-800 text-slate-400 border-slate-700'
                        }`}
                      >
                        {googleProxyEnabled ? '已全局开启' : '默认关闭 · 直连本机网络'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                      保持关闭时，Google 账号默认直接走本机网络，不会自动绑定 KeyVault 订阅节点或代理端口；若只想给个别 Google 账号走代理，可在该账号详情里单独手动开启，也可与下方订阅节点池搭配使用。
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 text-xs text-slate-100 cursor-pointer pt-2 border-t border-sky-500/20">
                  <input
                    type="checkbox"
                    checked={autoProbeGeoOnLaunch}
                    onChange={(e) => setAutoProbeGeoOnLaunch(e.target.checked)}
                    className="mt-0.5 rounded border-slate-600 bg-slate-950 text-sky-500"
                  />
                  <div>
                    <div className="font-semibold text-slate-200">
                      开窗自动检测出口 IP 与时区差告警
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      浏览器启动后后台核对当前出口节点 IP，若与系统时区偏差 ≥ 1 小时将在顶部悬浮栏提示。
                    </div>
                  </div>
                </label>
              </div>

              <div className="pt-1">
                <button
                  type="button"
                  onClick={handleSaveBrowserPrefs}
                  className="px-5 py-2 rounded-lg text-xs font-medium text-white bg-cyan-600 hover:bg-cyan-500"
                >
                  保存独立浏览器设置
                </button>
              </div>
            </div>
          )}

          {tab === 'backup' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-200">
                    {isMobileEnvironment ? '手机本地加密存储' : '本地数据与独立浏览器缓存根目录'}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 truncate mt-0.5">
                    {settings.dataDirectory}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleCreateManualBackup}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs bg-indigo-600 hover:bg-indigo-500 text-white whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    立即备份快照
                  </button>
                  {!isMobileEnvironment && (
                    <button
                      type="button"
                      onClick={() => callRpc('openDataFolder')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 whitespace-nowrap"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      打开文件夹
                    </button>
                  )}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-indigo-950/20 border border-indigo-500/30 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-indigo-300">
                  <PackageCheck className="w-4 h-4 shrink-0" />
                  电脑 ⇄ 手机 跨设备加密同步包 (.agbak)
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  支持电脑端导出 <code className="text-indigo-300">.agbak</code> 通过微信/QQ发到手机一键导入，或手机改密后导出发回电脑同步更新（AES-256-GCM 加密）。
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="password"
                    value={portablePwd}
                    onChange={(e) => setPortablePwd(e.target.value)}
                    placeholder="输入加密/解密密码 (至少4位)"
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                  <select
                    value={importStrategy}
                    onChange={(e) => setImportStrategy(e.target.value as 'skip' | 'overwrite')}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                  >
                    <option value="overwrite">导入遇重复邮箱：覆盖更新为最新数据</option>
                    <option value="skip">导入遇重复邮箱：跳过已存在账号</option>
                  </select>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => handleExportPortable(false)}
                    className="px-3.5 py-2 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white whitespace-nowrap"
                  >
                    {isMobileEnvironment ? '导出并分享 .agbak' : '导出 .agbak 备份包'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleImportPortable(false)}
                    className="px-3.5 py-2 rounded-lg text-xs font-medium bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-200 border border-emerald-500/35 whitespace-nowrap"
                  >
                    选择 .agbak 文件导入
                  </button>
                  {isMobileEnvironment && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleExportPortable(true)}
                        className="px-3 py-2 rounded-lg text-xs text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 whitespace-nowrap"
                      >
                        复制加密串
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowPasteAgbak((v) => !v)}
                        className="px-3 py-2 rounded-lg text-xs text-indigo-300 bg-slate-800 hover:bg-slate-700 border border-slate-700 whitespace-nowrap"
                      >
                        {showPasteAgbak ? '收起粘贴框' : '粘贴密文导入'}
                      </button>
                    </>
                  )}
                </div>

                {showPasteAgbak && (
                  <div className="pt-2 space-y-2 border-t border-indigo-500/20">
                    <textarea
                      rows={3}
                      value={rawAgbakText}
                      onChange={(e) => setRawAgbakText(e.target.value)}
                      placeholder="若手机文件管理器不好找微信接收的 .agbak 文件，可用记事本打开复制全部 AGBAK1:... 内容粘贴到这里解密导入"
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 p-2.5 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await callRpc<{ text: string }>('getClipboardText');
                          if (res?.text) setRawAgbakText(res.text);
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs bg-slate-800 text-slate-300 border border-slate-700"
                      >
                        从剪贴板粘贴
                      </button>
                      <button
                        type="button"
                        onClick={() => handleImportPortable(true)}
                        className="px-4 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 text-white"
                      >
                        立即解密导入
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <div className="text-xs font-medium text-slate-300 mb-2">
                  本机自动与手动历史快照（共 {backups.length} 份，自动保留最近 15 份）：
                </div>
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {backups.length === 0 ? (
                    <div className="text-xs text-slate-500 py-4 text-center">暂无历史快照</div>
                  ) : (
                    backups.map((b) => (
                      <div
                        key={b.fullPath}
                        className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-950/70 border border-slate-800 text-xs"
                      >
                        <div>
                          <div className="font-mono text-slate-200">{b.fileName}</div>
                          <div className="text-[11px] text-slate-500">
                            {b.createdAt} · {(b.sizeBytes / 1024).toFixed(1)} KB
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRestoreLocal(b)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-amber-600/20 hover:text-amber-300 text-slate-300 border border-slate-700 transition"
                        >
                          <RotateCcw className="w-3 h-3" />
                          恢复此版本
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'security' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 flex items-center gap-3">
                <Shield className="w-5 h-5 text-emerald-400 shrink-0" />
                <div className="text-xs">
                  <div className="font-medium text-slate-200">
                    当前加密模式：
                    {settings.authMode === 'password'
                      ? '启动主密码保护 (PBKDF2 + AES-256-GCM)'
                      : '本机免密透明加密 (Windows DPAPI + AES-256-GCM)'}
                  </div>
                  <div className="text-slate-400 mt-0.5">
                    无论哪种模式，数据库内的密码、2FA 密钥、代理账密和 RT JSON 均为 AES-256 密文存储。
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                {settings.authMode === 'password' && (
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">当前主密码</label>
                    <input
                      type="password"
                      value={currentPwd}
                      onChange={(e) => setCurrentPwd(e.target.value)}
                      placeholder="输入当前主密码"
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    {settings.authMode === 'password' ? '新主密码' : '设置启动主密码'}
                  </label>
                  <input
                    type="password"
                    value={newPwd}
                    onChange={(e) => setNewPwd(e.target.value)}
                    placeholder="至少 4 位字符"
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">确认新主密码</label>
                  <input
                    type="password"
                    value={confirmPwd}
                    onChange={(e) => setConfirmPwd(e.target.value)}
                    placeholder="再次输入新主密码"
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="flex items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={handleSetMasterPassword}
                    className="px-4 py-2 rounded-lg text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500"
                  >
                    {settings.authMode === 'password' ? '修改启动主密码' : '启用启动主密码'}
                  </button>

                  {settings.authMode === 'password' && (
                    <button
                      type="button"
                      onClick={handleDisableMasterPassword}
                      className="px-4 py-2 rounded-lg text-xs font-medium text-rose-300 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30"
                    >
                      关闭主密码（恢复本机免密秒开）
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'subscriptions' && (
            <div className="space-y-5 animate-in fade-in duration-200">
              {/* Introduction header */}
              <div className="p-3.5 rounded-xl bg-gradient-to-r from-purple-950/30 to-indigo-950/30 border border-purple-500/30 flex items-start gap-3">
                <div className="p-2 rounded-lg bg-purple-500/20 text-purple-300 shrink-0">
                  <Sparkles className="w-5 h-5 text-amber-300" />
                </div>
                <div className="space-y-1 text-xs">
                  <div className="font-semibold text-slate-100 flex items-center gap-2">
                    <span>账号订阅计划体系 (Subscription Management)</span>
                    <span className="px-1.5 py-0.2 rounded text-[11px] bg-purple-500/20 text-purple-300 border border-purple-500/30 font-normal">
                      全站实时联动
                    </span>
                  </div>
                  <p className="text-slate-400 leading-relaxed">
                    支持自定义创建与管理任意订阅种类（如 Pixel 各期订阅、Jio、学生免费、Ultra 或企业专线）。
                    创建后将在<strong>主列表、快速设置弹窗、批量编辑以及全站多维筛选器</strong>中实时呈现与智能统计！
                  </p>
                </div>
              </div>

              {/* Section 1: Add or edit custom subscription type */}
              <div className={`p-4 rounded-xl bg-slate-950/80 border space-y-3.5 transition ${
                editingKey ? 'border-amber-500/50 ring-1 ring-amber-500/30' : 'border-slate-800'
              }`}>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-indigo-300 flex items-center gap-1.5">
                    {editingKey ? <Edit3 className="w-4 h-4 text-amber-400" /> : <Plus className="w-4 h-4" />}
                    <span>{editingKey ? `编辑订阅种类：「${newSubName || editingKey}」` : '自定义添加新订阅种类'}</span>
                  </span>
                  <div className="flex items-center gap-2">
                    {editingKey && (
                      <button
                        type="button"
                        onClick={cancelEditSub}
                        className="text-[11px] px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition"
                      >
                        取消编辑
                      </button>
                    )}
                    <span className="text-[11px] text-slate-500 font-mono">
                      已建 {customSubs.length} 个专属种类
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">
                      种类全名 <span className="text-rose-400">*</span>
                    </label>
                    <input
                      type="text"
                      value={newSubName}
                      onChange={(e) => {
                        setNewSubName(e.target.value);
                        if (!newSubShort || newSubShort === newSubName.slice(0, 8)) {
                          setNewSubShort(e.target.value.slice(0, 8));
                        }
                      }}
                      placeholder="例：Pixel 8 Pro 订阅、Cursor Pro..."
                      className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">
                      列表简写徽章 (建议 4~8 字)
                    </label>
                    <input
                      type="text"
                      value={newSubShort}
                      onChange={(e) => setNewSubShort(e.target.value)}
                      placeholder="例：Pixel 8P、Cursor..."
                      className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>

                {/* Emoji Icon picker */}
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    专属 Emoji 图标
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {['📱', '🎓', '👑', '☁️', '⚡', '💎', '🚀', '🛡️', '💻', '💳', '⭐', '🔥'].map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => setNewSubIcon(emoji)}
                        className={`w-7 h-7 rounded-lg text-sm flex items-center justify-center transition border ${
                          newSubIcon === emoji
                            ? 'bg-indigo-600/30 border-indigo-500 ring-2 ring-indigo-500/40 text-white'
                            : 'bg-slate-900 border-slate-700/80 hover:bg-slate-800 text-slate-300'
                        }`}
                      >
                        {emoji}
                      </button>
                    ))}
                    <input
                      type="text"
                      value={newSubIcon}
                      onChange={(e) => setNewSubIcon(e.target.value)}
                      placeholder="自定义"
                      className="w-16 rounded-lg bg-slate-900 border border-slate-700 px-2 py-1 text-center text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>

                {/* Color Palette */}
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    徽章色彩主题
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(SUBSCRIPTION_COLOR_PALETTE).map(([cKey, style]) => (
                      <button
                        key={cKey}
                        type="button"
                        onClick={() => setNewSubColor(cKey)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] border flex items-center gap-1.5 transition ${
                          newSubColor === cKey
                            ? `${style.badgeClass} ring-2 ring-indigo-400/50 font-semibold shadow-xs`
                            : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <span className={`w-2 h-2 rounded-full ${style.dotClass}`} />
                        <span>{style.label}</span>
                        {newSubColor === cKey && <Check className="w-3 h-3 text-white ml-0.5" />}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Live Preview Card & Action */}
                <div className="flex items-center justify-between pt-2 border-t border-slate-800/80 gap-3 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-slate-400">实时效果预览:</span>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-xs font-semibold ${
                        (SUBSCRIPTION_COLOR_PALETTE[newSubColor] || SUBSCRIPTION_COLOR_PALETTE.purple).badgeClass
                      }`}
                    >
                      <span>{newSubIcon || '⭐'}</span>
                      <span>{newSubShort.trim() || newSubName.trim() || '订阅名称'}</span>
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={isSavingSub || !newSubName.trim()}
                    onClick={handleSaveCustomSubscription}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 transition shadow-sm"
                  >
                    {editingKey ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                    <span>{isSavingSub ? '保存中...' : editingKey ? '更新订阅种类' : '保存为新订阅种类'}</span>
                  </button>
                </div>
              </div>

              {/* Section 2: Active Custom Types */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-200 flex items-center justify-between">
                  <span>我的自定义订阅种类 ({customSubs.length})</span>
                </div>

                {customSubs.length === 0 ? (
                  <div className="p-4 rounded-xl bg-slate-950/40 border border-dashed border-slate-800 text-center text-xs text-slate-500">
                    暂未添加自定义订阅种类。在上方表单即可创建专属订阅套餐！
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {customSubs.map((sub) => {
                      const count =
                        accountCountsBySub.get(sub.key.toLowerCase()) ||
                        accountCountsBySub.get(sub.label.toLowerCase()) ||
                        0;
                      return (
                        <div
                          key={sub.key}
                          className={`flex items-center justify-between p-3 rounded-xl bg-slate-950/80 border transition ${
                            editingKey === sub.key
                              ? 'border-indigo-500 ring-2 ring-indigo-500/30'
                              : 'border-slate-800/90 hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-semibold shrink-0 shadow-xs ${
                                sub.badgeClass || 'bg-purple-500/15 text-purple-300 border-purple-500/35'
                              }`}
                            >
                              <span>{sub.icon || '⭐'}</span>
                              <span>{sub.shortLabel || sub.label}</span>
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-slate-200 truncate" title={sub.label}>
                                {sub.label}
                              </div>
                              <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                                <span>关联账号:</span>
                                <span className="font-mono text-indigo-400 font-semibold">{count}</span>
                                <span>个</span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0 ml-2">
                            {count > 0 && onFilterBySubscription && (
                              <button
                                type="button"
                                onClick={() => handleJumpToFilter(sub.key)}
                                title={`立即在主列表中筛选关联「${sub.label}」的 ${count} 个账号`}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-300 border border-indigo-500/30 transition cursor-pointer"
                              >
                                <Search className="w-3 h-3" />
                                <span>看账号 ({count})</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => startEditSub(sub)}
                              title="编辑此种类名称、简写或图标配色"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-300 hover:bg-slate-800 transition cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteCustomSubscription(sub.key, sub.label)}
                              title="删除此自定义种类"
                              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Section 3: Built-in Official Presets */}
              <div className="space-y-2 pt-2 border-t border-slate-800/80">
                <div className="text-xs font-semibold text-slate-400 flex items-center justify-between">
                  <span>官方内置常用订阅套餐 ({SUBSCRIPTION_PLAN_PRESETS.length})</span>
                  <span className="text-[11px] text-slate-500">点击「看账号」直接在主列表中筛选</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {SUBSCRIPTION_PLAN_PRESETS.map((preset) => {
                    const count =
                      accountCountsBySub.get(preset.key.toLowerCase()) ||
                      accountCountsBySub.get(preset.label.toLowerCase()) ||
                      0;
                    return (
                      <div
                        key={preset.key}
                        className="flex items-center justify-between p-2.5 rounded-xl bg-slate-950/40 border border-slate-800/60 hover:border-slate-700/80 text-xs transition"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border ${preset.badgeClass}`}
                          >
                            <span>{preset.icon}</span>
                            <span>{preset.shortLabel}</span>
                          </span>
                          <span className="text-slate-300 truncate" title={preset.label}>
                            {preset.label}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[11px] font-mono text-slate-500">
                            {count} 个账号
                          </span>
                          {count > 0 && onFilterBySubscription && (
                            <button
                              type="button"
                              onClick={() => handleJumpToFilter(preset.key)}
                              title={`立即在主列表中筛选关联「${preset.label}」的 ${count} 个账号`}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-300 border border-indigo-500/30 transition cursor-pointer"
                            >
                              <Search className="w-3 h-3" />
                              <span>看账号</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
