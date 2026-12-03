import React, { useState } from 'react';
import { X, FileJson, FolderOpen, CheckCircle2, AlertTriangle, RefreshCw } from 'lucide-react';
import { RtBatchImportResult } from '../types';
import { callRpc, isMobileEnvironment } from '../rpc';

interface RtBatchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImported: () => void;
  showToast: (msg: string, type?: 'success' | 'error' | 'warning') => void;
}

export const RtBatchModal: React.FC<RtBatchModalProps> = ({
  isOpen,
  onClose,
  onImported,
  showToast,
}) => {
  const [rawJson, setRawJson] = useState('');
  const [loading, setLoading] = useState(false);
  const [lastResult, setLastResult] = useState<RtBatchImportResult | null>(null);

  if (!isOpen) return null;

  const handleSyncLocalAntigravity = async (pickFolder = false) => {
    setLoading(true);
    try {
      const res = await callRpc<{ canceled: boolean; result?: RtBatchImportResult }>(
        'syncFromLocalAntigravityTools',
        { pickFolder }
      );
      if (!res.canceled && res.result) {
        setLastResult(res.result);
        onImported();
        showToast(
          `成功从本地反重力工具同步 ${res.result.matchedCount} 个账号 RT，正在自动实测 200/403 状态！`,
          'success'
        );
      }
    } catch (err: any) {
      showToast(err.message || '同步本地反重力工具失败', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handlePickFiles = async () => {
    setLoading(true);
    try {
      const res = await callRpc<{ canceled: boolean; result?: RtBatchImportResult }>(
        'pickAndImportRtJsonFiles'
      );
      if (!res.canceled && res.result) {
        setLastResult(res.result);
        onImported();
        showToast(`成功匹配并绑定 ${res.result.matchedCount} 个账号的 RT JSON`, 'success');
      }
    } catch (err: any) {
      showToast(err.message || '读取 JSON 文件失败', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleImportPasted = async () => {
    if (!rawJson.trim()) {
      showToast('请先粘贴 JSON 内容', 'warning');
      return;
    }
    setLoading(true);
    try {
      const res = await callRpc<RtBatchImportResult>('importRtJsonText', {
        rawContent: rawJson,
      });
      setLastResult(res);
      onImported();
      if (res.matchedCount > 0) {
        showToast(`成功匹配并写入 ${res.matchedCount} 个账号的 RT JSON`, 'success');
        setRawJson('');
      } else {
        showToast('未能匹配到已有账号，请检查下方提示', 'warning');
      }
    } catch (err: any) {
      showToast(err.message || '解析导入失败', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-2 sm:p-4">
      <div className="bg-slate-900 border border-slate-700/80 rounded-xl shadow-2xl w-full max-w-2xl max-h-[94dvh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-3.5 sm:px-5 py-3 border-b border-slate-800 gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-lg bg-indigo-500/15 text-indigo-400 shrink-0">
              <FileJson className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-semibold text-slate-100 truncate">
                批量导入反重力 RT JSON
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-400 line-clamp-1">
                自动根据 JSON 内的 email / id_token_email 字段匹配库内账号并设为 RT 有效（兼容 agy / Magpie 格式）
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-3.5 sm:space-y-4">
          {!isMobileEnvironment && (
            <div className="p-4 rounded-xl bg-cyan-950/35 border border-cyan-500/35 flex flex-wrap items-center justify-between gap-3">
              <div className="flex-1 min-w-56">
                <div className="text-xs font-semibold text-cyan-200">
                  ⚡ 一键同步本机 Antigravity-Manager 账号库（自动识别并实测 403 / 200）
                </div>
                <div className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">
                  若你已用外部反重力管理工具登录过邮箱（如 <code className="text-cyan-300">.antigravity_tools/accounts</code>），点此一键同步全部 RT 与 403 无权限状态，无需逐个导出！
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleSyncLocalAntigravity(false)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium text-white bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 transition"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  一键自动同步本机反重力RT
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleSyncLocalAntigravity(true)}
                  className="px-2.5 py-2 rounded-lg text-xs text-slate-300 bg-slate-800 hover:bg-slate-700 border border-slate-700 transition"
                  title="手动指定存放 JSON 账号文件的目录"
                >
                  指定目录
                </button>
              </div>
            </div>
          )}

          <div className="p-3.5 sm:p-4 rounded-xl bg-slate-950/80 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-200">
                方式一：批量选择本地 .json 文件或提取压缩包 (.zip)
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                支持单号 JSON、JSON 数组文件，或包含多个 .json 的 .zip 压缩包（自动跳过 README.txt）
              </div>
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={handlePickFiles}
              className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 transition whitespace-nowrap"
            >
              <FolderOpen className="w-4 h-4 shrink-0" />
              选择 JSON / 压缩包 (.zip)
            </button>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-300">
              方式二：直接粘贴包含 email 或 id_token_email 的单段 JSON（含 agy / Magpie 令牌格式）或 JSON 数组 `[...]`
            </label>
            <textarea
              rows={8}
              value={rawJson}
              onChange={(e) => setRawJson(e.target.value)}
              placeholder={`{\n  "token": {\n    "refresh_token": "1//0g..."\n  },\n  "id_token_email": "sejpiniu@gmail.com"\n}`}
              className="w-full rounded-xl bg-slate-950 border border-slate-700 p-3 text-xs font-mono text-emerald-200 focus:outline-none focus:border-indigo-500"
            />
          </div>

          {lastResult && (
            <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2 text-xs">
              <div className="flex items-center gap-4">
                <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                  <CheckCircle2 className="w-4 h-4" />
                  成功匹配入库：{lastResult.matchedCount} 条
                </span>
                {lastResult.unmatchedCount > 0 && (
                  <span className="inline-flex items-center gap-1 text-amber-400 font-medium">
                    <AlertTriangle className="w-4 h-4" />
                    未匹配：{lastResult.unmatchedCount} 条
                  </span>
                )}
              </div>
              {lastResult.unmatchedItems.length > 0 && (
                <ul className="text-slate-400 space-y-1 max-h-28 overflow-y-auto pl-4 list-disc">
                  {lastResult.unmatchedItems.map((msg, i) => (
                    <li key={i}>{msg}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 px-3.5 sm:px-5 py-3 border-t border-slate-800 bg-slate-950/80">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg text-xs text-slate-300 bg-slate-800 hover:bg-slate-700 whitespace-nowrap"
          >
            关闭
          </button>
          <button
            type="button"
            disabled={loading || !rawJson.trim()}
            onClick={handleImportPasted}
            className="px-4 sm:px-5 py-1.5 rounded-lg text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 whitespace-nowrap"
          >
            解析粘贴并入库
          </button>
        </div>
      </div>
    </div>
  );
};
