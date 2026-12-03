import { AccountDto, GPU_PRESETS, buildAgyTokenJson } from './types';
import { MobileStorage } from './services/mobileStorage';
import {
  arrayBufferToBase64,
  extractRtJsonContentsFromFiles,
} from './services/zipImportHelper';

interface RpcEnvelope {
  id?: string;
  ok?: boolean;
  result?: unknown;
  error?: string;
  type?: string;
  eventName?: string;
  data?: unknown;
}

declare global {
  interface Window {
    chrome?: {
      webview?: {
        postMessage: (msg: unknown) => void;
        addEventListener: (type: 'message', listener: (ev: { data: unknown }) => void) => void;
      };
    };
  }
}

const pendingCalls = new Map<
  string,
  { resolve: (val: any) => void; reject: (err: Error) => void }
>();

const eventListeners = new Map<string, Set<(data: any) => void>>();

let initialized = false;
let seq = 0;

function ensureBridgeInitialized() {
  if (initialized) return;
  initialized = true;

  if (window.chrome?.webview) {
    window.chrome.webview.addEventListener('message', (ev) => {
      let data = ev.data as RpcEnvelope | string;
      if (typeof data === 'string') {
        try {
          data = JSON.parse(data) as RpcEnvelope;
        } catch {
          return;
        }
      }
      if (!data || typeof data !== 'object') return;

      if (data.type === 'event' && data.eventName) {
        const subs = eventListeners.get(data.eventName);
        if (subs) {
          subs.forEach((cb) => {
            try {
              cb(data.data);
            } catch {
              // ignore listener error
            }
          });
        }
        return;
      }

      if (!data.id) return;
      const handler = pendingCalls.get(data.id);
      if (!handler) return;
      pendingCalls.delete(data.id);

      if (data.ok) {
        handler.resolve(data.result);
      } else {
        handler.reject(new Error(data.error || '操作执行失败'));
      }
    });
  }
}

export function onBackendEvent<T = any>(
  eventName: string,
  listener: (data: T) => void
): () => void {
  ensureBridgeInitialized();
  let set = eventListeners.get(eventName);
  if (!set) {
    set = new Set();
    eventListeners.set(eventName, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
  };
}

function dispatchBackendEvent(eventName: string, data: unknown) {
  const set = eventListeners.get(eventName);
  if (!set) return;
  for (const cb of set) {
    try {
      cb(data);
    } catch {
      // ignore subscriber error
    }
  }
}

export interface PyWebViewGoogleBridge {
  google_rpc?: (
    action: string,
    params?: Record<string, unknown>
  ) => Promise<{ ok: boolean; result?: any; error?: string }>;
}

export function getPywebviewApi(): PyWebViewGoogleBridge | null {
  if (typeof window === 'undefined') return null;
  const ownApi = (window as any).pywebview?.api;
  if (ownApi && typeof ownApi.google_rpc === 'function') return ownApi;
  try {
    const parentApi = (window.parent as any)?.pywebview?.api;
    if (parentApi && typeof parentApi.google_rpc === 'function') return parentApi;
  } catch {
    // ignore cross-origin access
  }
  return null;
}

export function isKeyVaultEmbedded(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.location.search.includes('embed=keyvault')) return true;
    return Boolean((window.parent as any)?.pywebview);
  } catch {
    return false;
  }
}

async function waitForPywebviewApi(timeoutMs = 3500): Promise<PyWebViewGoogleBridge | null> {
  const immediate = getPywebviewApi();
  if (immediate) return immediate;
  if (!isKeyVaultEmbedded()) return null;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 40));
    const api = getPywebviewApi();
    if (api) return api;
  }
  return null;
}

if (typeof window !== 'undefined') {
  (window as any).__kvOnGoogleBackendEvent = (eventName: string, data: unknown) => {
    dispatchBackendEvent(eventName, data);
  };
}

export const isMobileEnvironment =
  typeof window !== 'undefined' &&
  !window.chrome?.webview &&
  !getPywebviewApi() &&
  !isKeyVaultEmbedded();

function pickBinaryFilesOnMobile(
  accept = '*/*',
  multiple = false
): Promise<{
  cancelled: boolean;
  files: { name: string; bytes: Uint8Array; base64Content: string }[];
}> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.style.position = 'fixed';
    input.style.top = '-9999px';
    input.style.opacity = '0';
    document.body.appendChild(input);

    let settled = false;
    const finish = (res: {
      cancelled: boolean;
      files: { name: string; bytes: Uint8Array; base64Content: string }[];
    }) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('focus', onWindowFocus);
      try {
        document.body.removeChild(input);
      } catch {
        // ignore
      }
      resolve(res);
    };

    const onWindowFocus = () => {
      window.setTimeout(() => {
        if (!settled && (!input.files || input.files.length === 0)) {
          finish({ cancelled: true, files: [] });
        }
      }, 600);
    };

    input.addEventListener('cancel', () => {
      finish({ cancelled: true, files: [] });
    });

    input.addEventListener('change', async () => {
      const fileList = input.files ? Array.from(input.files) : [];
      if (fileList.length === 0) {
        finish({ cancelled: true, files: [] });
        return;
      }
      try {
        const readAll = await Promise.all(
          fileList.map(async (f) => {
            const ab = await f.arrayBuffer();
            return {
              name: f.name,
              bytes: new Uint8Array(ab),
              base64Content: arrayBufferToBase64(ab),
            };
          })
        );
        finish({ cancelled: false, files: readAll });
      } catch {
        finish({ cancelled: true, files: [] });
      }
    });

    window.addEventListener('focus', onWindowFocus);
    input.click();
  });
}

async function saveOrShareFileOnMobile(
  fileName: string,
  content: string,
  openShareSheet = true
): Promise<{ saved: boolean; filePath: string }> {
  if (window.AndroidNative?.saveAndShareFile) {
    const savedPath = window.AndroidNative.saveAndShareFile(fileName, content, openShareSheet);
    return {
      saved: true,
      filePath: savedPath || `Download/${fileName}`,
    };
  }

  try {
    if (navigator.share) {
      const file = new File([content], fileName, { type: 'text/plain;charset=utf-8' });
      if ((navigator as any).canShare?.({ files: [file] })) {
        await navigator.share({
          title: fileName,
          files: [file],
        });
        return { saved: true, filePath: fileName };
      }
    }
  } catch {
    // fallback to anchor download
  }

  const blob = new Blob([content], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return { saved: true, filePath: fileName };
}

async function handleMobileRpc(method: string, params: Record<string, any> = {}): Promise<any> {
  switch (method) {
    case 'getAppState':
      return MobileStorage.getAppState();
    case 'getLiveTotp':
      return MobileStorage.getLiveTotpBatch();
    case 'previewTotp':
      return MobileStorage.previewTotp(params.secret || '');
    case 'unlockMasterPassword':
      return MobileStorage.unlockMasterPassword(params.password || '');
    case 'setMasterPassword':
      return MobileStorage.setMasterPassword(params.newPassword, params.currentPassword);
    case 'disableMasterPassword':
      return MobileStorage.disableMasterPassword(params.currentPassword || '');
    case 'savePreferences':
    case 'saveBrowserSettings':
      return MobileStorage.savePreferences(params);
    case 'getAccounts':
      return MobileStorage.getAccounts();
    case 'saveAccount':
      return MobileStorage.saveAccount(params.account || (params as any), params.changeNote);
    case 'deleteAccounts':
      return MobileStorage.deleteAccounts(params.ids || []);
    case 'quickUpdateCredentials':
      return MobileStorage.quickUpdateCredentials(params as any);
    case 'quickUpdateSecurity':
      return MobileStorage.quickUpdateSecurity(params as any);
    case 'getCredentialHistory':
      return MobileStorage.getCredentialHistory(params.accountId || params.id);
    case 'quickUpdateAccountStatus':
      return MobileStorage.quickUpdateAccountStatus(
        params.id,
        params.accountStatus,
        params.gameTags,
        params.issueNotes
      );
    case 'resetAccountWarmingTime': {
      const id = params.id ?? params.accountId;
      const target = MobileStorage.getAccounts().find((a) => a.id === id);
      if (!target) throw new Error('账号不存在');
      const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
      return MobileStorage.saveAccount({
        ...target,
        createdAt: nowStr,
        updatedAt: nowStr,
      });
    }
    case 'quickUpdateAccountMeta':
      return MobileStorage.quickUpdateAccountMeta(params as any);
    case 'batchUpdateFields':
      return { updatedCount: MobileStorage.batchUpdateFields(params.ids || [], params) };
    case 'batchUpdateAdvanced':
      return MobileStorage.batchUpdateAdvanced(params as any);
    case 'saveCustomGroups':
      return { customGroups: MobileStorage.saveCustomGroups(params.groups || []) };
    case 'saveCustomSubscriptions':
      return {
        customSubscriptions: MobileStorage.saveCustomSubscriptions(
          params.subscriptions || params.customSubscriptions || []
        ),
      };
    case 'deleteCustomSubscription':
      return {
        customSubscriptions: MobileStorage.deleteCustomSubscription(
          params.key || params.planKey || params.label || ''
        ),
      };
    case 'renameAccountGroup':
      return MobileStorage.renameAccountGroup(params.oldName || '', params.newName || '', params.color);
    case 'deleteAccountGroup':
      return MobileStorage.deleteAccountGroup(params.groupName || '');
    case 'inspectOpenAiCredential':
      return MobileStorage.inspectOpenAiCredential(params.rawTokenOrJson || '', params.rawApiKey || '');
    case 'inspectOpenAiAccount':
      return MobileStorage.inspectOpenAiAccount(params.accountId || 0);
    case 'getGpuPresets':
      return GPU_PRESETS;
    case 'resetRejectedLoginSession': {
      const target = MobileStorage.getAccounts().find((a) => a.id === params.accountId);
      return { reset: true, account: target };
    }
    case 'saveAccountFingerprint': {
      const target = MobileStorage.getAccounts().find((a) => a.id === params.accountId);
      if (!target) throw new Error('账号不存在');
      const fp = params.fingerprint;
      return MobileStorage.saveAccount({
        ...target,
        browserProxy: params.browserProxy ?? target.browserProxy,
        browserLang: params.browserLang ?? target.browserLang,
        fingerprint: fp,
        fingerprintJson: fp ? JSON.stringify(fp) : target.fingerprintJson,
      });
    }
    case 'regenerateFingerprint': {
      const target = MobileStorage.getAccounts().find((a) => a.id === params.accountId);
      if (!target) throw new Error('账号不存在');
      const randSeed = Math.floor(Math.random() * 0xffffffff)
        .toString(16)
        .toUpperCase()
        .padStart(8, '0');
      const gpu = GPU_PRESETS[Math.floor(Math.random() * GPU_PRESETS.length)];
      const fp = {
        ...(target.fingerprint || {
          enabled: true,
          os: 'Windows 11',
          platformVersion: '15.0.0',
          uaBuildPatch: '7920.85',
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
        }),
        seed: randSeed,
        webglVendor: gpu.vendor,
        webglRenderer: gpu.renderer,
        gpuShortLabel: gpu.shortLabel,
      };
      return MobileStorage.saveAccount({
        ...target,
        fingerprint: fp,
        fingerprintJson: JSON.stringify(fp),
      });
    }
    case 'batchRegenerateFingerprints': {
      const ids: number[] = params.ids || [];
      let updatedCount = 0;
      for (const id of ids) {
        const target = MobileStorage.getAccounts().find((a) => a.id === id);
        if (!target) continue;
        const randSeed = Math.floor(Math.random() * 0xffffffff)
          .toString(16)
          .toUpperCase()
          .padStart(8, '0');
        const gpu = GPU_PRESETS[Math.floor(Math.random() * GPU_PRESETS.length)];
        const fp = {
          ...(target.fingerprint || {
            enabled: true,
            os: 'Windows 11',
            platformVersion: '15.0.0',
            uaBuildPatch: '7920.85',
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
          }),
          seed: randSeed,
          webglVendor: gpu.vendor,
          webglRenderer: gpu.renderer,
          gpuShortLabel: gpu.shortLabel,
        };
        MobileStorage.saveAccount({
          ...target,
          fingerprint: fp,
          fingerprintJson: JSON.stringify(fp),
        });
        updatedCount++;
      }
      return { updatedCount, accounts: MobileStorage.getAccounts() };
    }
    case 'previewImport':
      return MobileStorage.previewImport(
        params.rawText ?? params.text ?? '',
        params.defaultPlatform || 'auto'
      );
    case 'previewImportArchiveFiles':
      return MobileStorage.previewImportArchiveFiles(
        params.files || [],
        params.defaultPlatform || 'auto'
      );
    case 'pickAndPreviewImportArchive': {
      const picked = await pickBinaryFilesOnMobile(
        '.zip,application/zip,.json,application/json,.txt,.csv',
        true
      );
      if (picked.cancelled || picked.files.length === 0) {
        return { canceled: true };
      }
      const result = await MobileStorage.previewImportArchiveFiles(
        picked.files.map((f) => ({ fileName: f.name, base64Content: f.base64Content })),
        params.defaultPlatform || 'auto'
      );
      return { canceled: false, result };
    }
    case 'refreshImportPreviewItems':
      return MobileStorage.refreshImportPreviewItems(
        params.items || [],
        params.defaultPlatform || 'auto'
      );
    case 'importBatch':
      return MobileStorage.importBatch(params as any);
    case 'executeQuickSale':
      return MobileStorage.executeQuickSale(params as any);
    case 'listBackups':
      return MobileStorage.listBackups();
    case 'createManualBackup':
      return MobileStorage.createManualBackup(params.label);
    case 'restoreLocalBackup':
      return MobileStorage.restoreLocalBackup(params.fullPath ?? params.backupId ?? '');
    case 'exportPortableBackupFile': {
      const pwd = params.password ?? params.backupPassword ?? '';
      const { fileName, encryptedContent } = await MobileStorage.exportPortableAgbakContent(pwd);
      const saved = await saveOrShareFileOnMobile(fileName, encryptedContent, true);
      return {
        saved: saved.saved,
        filePath: saved.filePath,
        packageContent: encryptedContent,
      };
    }
    case 'importPortableBackupFile': {
      const pwd = params.password ?? params.backupPassword ?? '';
      const strategy = params.duplicateStrategy || 'skip';
      if (params.rawPackageContent) {
        const result = await MobileStorage.importPortableContent(
          params.rawPackageContent,
          pwd,
          strategy
        );
        return { canceled: false, cancelled: false, result, ...result };
      }
      const picked = await pickBinaryFilesOnMobile('*/*', false);
      if (picked.cancelled || picked.files.length === 0) {
        return {
          canceled: true,
          cancelled: true,
        };
      }
      const result = await MobileStorage.importPortableContent(
        new TextDecoder('utf-8').decode(picked.files[0].bytes),
        pwd,
        strategy
      );
      return { canceled: false, cancelled: false, result, ...result };
    }
    case 'inspectRtJson':
      return MobileStorage.inspectRtJson(params.rawJson || params.rawContent || params.text || '');
    case 'importRtJsonText':
      return MobileStorage.importRtJsonText(params.rawContent ?? params.rawText ?? '');
    case 'pickAndImportRtJsonFiles':
    case 'importRtJsonFiles': {
      const picked = await pickBinaryFilesOnMobile('.json,application/json,.zip,application/zip', true);
      if (picked.cancelled || picked.files.length === 0) {
        return { canceled: true };
      }
      const extracted = await extractRtJsonContentsFromFiles(
        picked.files.map((f) => ({ fileName: f.name, bytes: f.bytes }))
      );
      const merged = {
        matchedCount: 0,
        unmatchedCount: 0,
        unmatchedItems: [] as string[],
        matchedAccountIds: [] as number[],
      };
      for (const f of extracted) {
        const sub = MobileStorage.importRtJsonText(f.content);
        merged.matchedCount += sub.matchedCount;
        merged.unmatchedCount += sub.unmatchedCount;
        merged.unmatchedItems.push(...sub.unmatchedItems);
        if (sub.matchedAccountIds) merged.matchedAccountIds.push(...sub.matchedAccountIds);
      }
      return { canceled: false, result: merged };
    }
    case 'exportRtJsonFiles': {
      const ids: number[] = params.accountIds || [];
      const rtMode = String(params.mode || 'merged');
      const idSet = new Set(ids);
      const list = MobileStorage.getAccounts().filter(
        (a) => (ids.length === 0 || idSet.has(a.id)) && Boolean(a.rtJson || a.rtToken)
      );
      if (list.length === 0) {
        return { saved: false, count: 0, path: '', exportedCount: 0, folderPath: '' };
      }
      if (rtMode === 'agy_individual' || rtMode === 'agy_merged') {
        const agyBundle = list
          .map((a) => buildAgyTokenJson(a.rtToken, a.rtJson, a.email, false))
          .filter(Boolean)
          .map((s) => JSON.parse(s));
        if (agyBundle.length === 0) {
          return { saved: false, count: 0, path: '', exportedCount: 0, folderPath: '' };
        }
        const agyFileName = `agy_magpie_rt_${agyBundle.length}accounts.json`;
        const agySaved = await saveOrShareFileOnMobile(
          agyFileName,
          JSON.stringify(agyBundle, null, 2),
          true
        );
        return {
          saved: agySaved.saved,
          count: agyBundle.length,
          path: agySaved.filePath,
          exportedCount: agyBundle.length,
          folderPath: agySaved.filePath,
        };
      }
      const bundle = list.map((a) => {
        if (a.rtJson) {
          try {
            return JSON.parse(a.rtJson);
          } catch {
            // fallback
          }
        }
        return { email: a.email, refresh_token: a.rtToken, tier: a.rtTier };
      });
      const fileName = `RT_Export_${list.length}accounts.json`;
      const saved = await saveOrShareFileOnMobile(fileName, JSON.stringify(bundle, null, 2), true);
      return {
        saved: saved.saved,
        count: list.length,
        path: saved.filePath,
        exportedCount: list.length,
        folderPath: saved.filePath,
      };
    }
    case 'copyToClipboard': {
      const text = params.text || '';
      try {
        const { Clipboard } = await import('@capacitor/clipboard');
        await Clipboard.write({ string: text });
      } catch {
        if (navigator.clipboard) await navigator.clipboard.writeText(text);
      }
      return { success: true };
    }
    case 'getClipboardText': {
      try {
        const { Clipboard } = await import('@capacitor/clipboard');
        const res = await Clipboard.read();
        return { text: res.value || '' };
      } catch {
        if (navigator.clipboard) {
          const t = await navigator.clipboard.readText();
          return { text: t || '' };
        }
        return { text: '' };
      }
    }
    case 'saveTextToFile': {
      const fileName = params.defaultFileName || 'accounts_export.txt';
      const saved = await saveOrShareFileOnMobile(fileName, params.content || '', true);
      return { saved: saved.saved, filePath: saved.filePath };
    }
    case 'getBrowserProfileStats':
      return {
        accountId: params.accountId || 0,
        profileDir: '',
        exists: false,
        isRunning: false,
        sizeBytes: 0,
      };
    case 'cancelBuiltInOAuth':
      return { canceled: true, count: 0 };
    case 'cancelFetchAccountRegion':
      return { canceled: true, count: 0 };
    case 'launchAccountBrowser':
    case 'openDataFolder':
    case 'openProfileFolder':
    case 'pickBrowserExecutable':
    case 'syncFromLocalAntigravityTools':
    case 'inspectAccountGcp':
    case 'batchInspectGcp':
    case 'inspectAllEligibleGcp':
    case 'startBuiltInOAuth':
    case 'fetchAccountRegion':
      throw new Error(
        '此功能为电脑端专属功能（独立浏览器/本地工具提取），手机端支持实时2FA、查号、改密加固、出号及跨端备份同步'
      );
    default:
      console.warn('Unhandled mobile RPC method:', method, params);
      return null;
  }
}

export async function callRpc<T = any>(
  method: string,
  params: Record<string, unknown> = {}
): Promise<T> {
  ensureBridgeInitialized();

  const pyApi = getPywebviewApi() || (isKeyVaultEmbedded() ? await waitForPywebviewApi() : null);
  if (pyApi?.google_rpc) {
    const res = await pyApi.google_rpc(method, params || {});
    if (!res || res.ok === false) {
      throw new Error(res?.error || `RPC ${method} failed`);
    }
    return res.result as T;
  }

  if (!window.chrome?.webview) {
    return handleMobileRpc(method, params);
  }

  const id = `rpc_${Date.now()}_${++seq}`;
  return new Promise<T>((resolve, reject) => {
    pendingCalls.set(id, { resolve, reject });
    window.chrome!.webview!.postMessage({ id, method, params });
  });
}

export async function copyToClipboard(text: string): Promise<void> {
  if (!text) return;
  try {
    const { Clipboard } = await import('@capacitor/clipboard');
    await Clipboard.write({ string: text });
    return;
  } catch {
    // fallback
  }
  try {
    if (window.chrome?.webview || getPywebviewApi() || isKeyVaultEmbedded()) {
      await callRpc('copyToClipboard', { text });
      return;
    }
  } catch {
    // fallback
  }
  if (navigator.clipboard) {
    await navigator.clipboard.writeText(text);
  }
}

export interface FormatAccountLineOptions {
  emptyPlaceholder?: string;
  collapseDelimiters?: boolean;
}

export function formatAccountLine(
  acc: AccountDto,
  template: string,
  options?: FormatAccountLineOptions
): string {
  const ph = options?.emptyPlaceholder !== undefined ? options.emptyPlaceholder : '无';

  const val = (v?: string | number | null) => {
    if (v === null || v === undefined) return ph;
    const s = String(v).trim();
    return s ? s : ph;
  };

  let res = template
    .replace(/\{platform\}/gi, val(acc.platform || 'google'))
    .replace(/\{title\}/gi, val(acc.accountTitle))
    .replace(/\{group\}/gi, val(acc.groupName))
    .replace(/\{source\}/gi, val(acc.batchTag))
    .replace(/\{batchTag\}/gi, val(acc.batchTag))
    .replace(/\{email\}/gi, val(acc.email))
    .replace(/\{password\}/gi, val(acc.password))
    .replace(/\{recoveryEmail\}/gi, val(acc.recoveryEmail))
    .replace(/\{recoveryPassword\}/gi, val(acc.recoveryPassword))
    .replace(/\{twoFaSecret\}/gi, val(acc.twoFaSecret))
    .replace(/\{2fa\}/gi, val(acc.twoFaSecret))
    .replace(/\{backupCodes\}/gi, val(acc.backupCodes))
    .replace(/\{totp\}/gi, val(acc.currentTotp))
    .replace(/\{regYear\}/gi, val(acc.regYear))
    .replace(/\{region\}/gi, val(acc.region))
    .replace(/\{notes\}/gi, val(acc.notes))
    .replace(/\{costPrice\}/gi, acc.costPrice !== null && acc.costPrice !== undefined ? String(acc.costPrice) : ph)
    .replace(/\{salePrice\}/gi, acc.salePrice !== null && acc.salePrice !== undefined ? String(acc.salePrice) : ph)
    .replace(/\{createdAt\}/gi, val(acc.createdAt))
    .replace(/\{proxy\}/gi, val(acc.browserProxy))
    .replace(/\{rtToken\}/gi, val(acc.rtToken))
    .replace(/\{agyJson\}/gi, val(buildAgyTokenJson(acc.rtToken, acc.rtJson, acc.email, false)))
    .replace(/\{magpieJson\}/gi, val(buildAgyTokenJson(acc.rtToken, acc.rtJson, acc.email, false)))
    .replace(/\{openaiPlan\}/gi, val(acc.openaiPlan))
    .replace(/\{openaiApiKey\}/gi, val(acc.openaiApiKey))
    .replace(/\{openaiAccessToken\}/gi, val(acc.openaiAccessToken))
    .replace(/\{accountStatus\}/gi, val(acc.accountStatus || 'normal'))
    .replace(/\{gameTags\}/gi, val(acc.gameTags))
    .replace(/\{issueNotes\}/gi, val(acc.issueNotes))
    .replace(/\{subscriptionPlan\}/gi, val(acc.subscriptionPlan))
    .replace(/\{subscription\}/gi, val(acc.subscriptionPlan))
    .replace(/\{buyerInfo\}/gi, val(acc.buyerInfo))
    .replace(/\{buyer\}/gi, val(acc.buyerInfo))
    .replace(/\{buyer_info\}/gi, val(acc.buyerInfo))
    .replace(/\{saleType\}/gi, val(acc.saleType))
    .replace(/\{soldAt\}/gi, val(acc.soldAt))
    .replace(/\{saleNotes\}/gi, val(acc.saleNotes));

  // Deduplicate and trim separators so redundant hyphens never occur
  if (options?.collapseDelimiters !== false) {
    res = res.replace(/-{8,}/g, '----');
    res = res.replace(/\|{2,}/g, '|');
    res = res.replace(/(?:----|\|)+$/, '');
  }

  return res;
}

export function generateStrongPassword(length = 14): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*+?';
  const all = upper + lower + digits + symbols;

  const arr = new Uint32Array(length);
  crypto.getRandomValues(arr);

  const chars = [
    upper[arr[0] % upper.length],
    lower[arr[1] % lower.length],
    digits[arr[2] % digits.length],
    symbols[arr[3] % symbols.length],
  ];

  for (let i = 4; i < length; i++) {
    chars.push(all[arr[i] % all.length]);
  }

  // Fisher-Yates shuffle
  for (let i = chars.length - 1; i > 0; i--) {
    const j = arr[i] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  return chars.join('');
}
