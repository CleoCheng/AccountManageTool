import React, { useState, useEffect } from 'react';
import {
  X,
  Upload,
  ClipboardPaste,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Trash2,
  FileArchive,
  FolderOpen,
  Clock,
} from 'lucide-react';
import {
  AccountDto,
  AccountGroupDto,
  ArchiveImportPreviewResult,
  BatchImportResult,
  OPENAI_PLAN_MAP,
  PLATFORM_MAP,
  ParsedImportItem,
} from '../types';
import { callRpc } from '../rpc';
import { GroupSelectField } from './GroupSelectField';
import { arrayBufferToBase64 } from '../services/zipImportHelper';

interface ImportModalProps {
  isOpen: boolean;
  customGroups?: Array<AccountGroupDto & { count?: number }>;
  recentBatchTags?: string[];
  defaultPlatformHint?: string;
  onClose: () => void;
  onImported: (res: BatchImportResult) => void;
  onGroupsUpdated?: (nextCustomGroups: AccountGroupDto[], nextAccounts?: AccountDto[]) => void;
  showToast: (msg: string, type?: 'success' | 'error' | 'warning') => void;
}

const SAMPLE_GOOGLE_TEXT = `s.ejpiniu@gmail.com|tUGtCg5WXh|bgxcomqdg8nc0ycr@fastmailapp.com|znnhmcak73tuk2zjzuy5uo47mgeq45po|2024|Germany
demo.account01@gmail.com----InitPass2026!----recovery_demo@outlook.com----JBSWY3DPEHPK3PXP`;

const SAMPLE_CHATGPT_TEXT = `gpt.plus01@gmail.com----GptPass2026!----JBSWY3DPEHPK3PXP----plus----US
dev.team02@outlook.com|TeamPass88!|sk-proj-demoOpenAiKey1234567890abcdef|team`;

const SAMPLE_CLAUDE_TEXT = `claude.max01@gmail.com----ClaudePass2026!----JBSWY3DPEHPK3PXP----max----US
dev.claude02@outlook.com|ClaudePass88!|sk-ant-api03-demoAnthropicKey1234567890abcdef|pro`;

export const ImportModal: React.FC<ImportModalProps> = ({
  isOpen,
  customGroups = [],
  recentBatchTags = [],
  defaultPlatformHint = 'auto',
  onClose,
  onImported,
  onGroupsUpdated,
  showToast,
}) => {
  const [rawText, setRawText] = useState('');
  const [items, setItems] = useState<ParsedImportItem[]>([]);
  const [archivePreview, setArchivePreview] = useState<ArchiveImportPreviewResult | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [importing, setImporting] = useState(false);

  const [defaultPlatform, setDefaultPlatform] = useState<
    'auto' | 'google' | 'chatgpt' | 'claude' | 'other'
  >('auto');
  const [groupName, setGroupName] = useState('');
  const [duplicateStrategy, setDuplicateStrategy] = useState<'skip' | 'fill_empty' | 'overwrite'>('skip');
  const [batchTag, setBatchTag] = useState('');
  const [defaultCostPrice, setDefaultCostPrice] = useState('');
  const [defaultSalePrice, setDefaultSalePrice] = useState('');
  const [initialSaleStatus, setInitialSaleStatus] = useState<'warming' | 'in_stock' | 'self_use'>('warming');
  const [defaultNotes, setDefaultNotes] = useState('');
  const [customCreatedAt, setCustomCreatedAt] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    if (
      defaultPlatformHint === 'chatgpt' ||
      defaultPlatformHint === 'claude' ||
      defaultPlatformHint === 'google' ||
      defaultPlatformHint === 'other'
    ) {
      setDefaultPlatform(defaultPlatformHint);
    } else {
      setDefaultPlatform('auto');
    }
  }, [isOpen, defaultPlatformHint]);

  useEffect(() => {
    if (!isOpen || archivePreview) return;
    if (!rawText.trim()) {
      setItems([]);
      return;
    }

    const timer = setTimeout(async () => {
      setLoadingPreview(true);
      try {
        const res = await callRpc<ParsedImportItem[]>('previewImport', {
          rawText,
          defaultPlatform,
        });
        setItems(res);
      } catch (err: any) {
        showToast(err.message || '解析预览失败', 'error');
      } finally {
        setLoadingPreview(false);
      }
    }, 220);

    return () => clearTimeout(timer);
  }, [rawText, defaultPlatform, isOpen, archivePreview]);

  useEffect(() => {
    if (!isOpen || !archivePreview) return;
    let active = true;
    const origPlatformMap = new Map(
      archivePreview.items.map((it) => [it.lineNumber, it.platform || 'google'])
    );
    const itemsToCheck = items.map((it) => ({
      ...it,
      platform:
        defaultPlatform === 'auto'
          ? origPlatformMap.get(it.lineNumber) || it.platform || 'google'
          : defaultPlatform,
    }));

    callRpc<ParsedImportItem[]>('refreshImportPreviewItems', {
      items: itemsToCheck,
      defaultPlatform,
    })
      .then((refreshed) => {
        if (active && Array.isArray(refreshed)) {
          setItems(refreshed);
        }
      })
      .catch(() => {
        // ignore transient refresh failure
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultPlatform, isOpen]);

  if (!isOpen) return null;

  const applyArchivePreviewResult = (res: ArchiveImportPreviewResult) => {
    setArchivePreview(res);
    setItems(res.items || []);
    setRawText('');
    const valid = (res.items || []).filter((i) => i.isValid).length;
    if (res.warnings?.length) {
      showToast(res.warnings[0], 'warning');
    } else if (valid > 0) {
      showToast(
        `已从压缩包/JSON 解析 ${valid} 条有效账号${res.rtCount > 0 ? `（含 ${res.rtCount} 条 RT 凭证）` : ''}`,
        'success'
      );
    } else {
      showToast('未从所选文件中解析出有效账号记录', 'warning');
    }
  };

  const handlePickArchiveFiles = async () => {
    setLoadingPreview(true);
    try {
      const res = await callRpc<{ canceled: boolean; result?: ArchiveImportPreviewResult }>(
        'pickAndPreviewImportArchive',
        { defaultPlatform }
      );
      if (!res?.canceled && res?.result) {
        applyArchivePreviewResult(res.result);
      }
    } catch (err: any) {
      showToast(err.message || '读取压缩包或 JSON 文件失败', 'error');
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleFilesSelectedOrDropped = async (fileList: FileList | File[]) => {
    const arr = Array.from(fileList || []);
    if (arr.length === 0) return;

    setLoadingPreview(true);
    try {
      const payload = await Promise.all(
        arr.map(async (f) => ({
          fileName: f.name,
          base64Content: arrayBufferToBase64(await f.arrayBuffer()),
        }))
      );
      const res = await callRpc<ArchiveImportPreviewResult>('previewImportArchiveFiles', {
        files: payload,
        defaultPlatform,
      });
      applyArchivePreviewResult(res);
    } catch (err: any) {
      showToast(err.message || '解析拖入文件失败', 'error');
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleClearArchive = () => {
    setArchivePreview(null);
    setItems([]);
  };

  const handlePasteFromClipboard = async () => {
    try {
      const res = await callRpc<{ text: string }>('getClipboardText');
      const text = res?.text ?? '';
      if (text) {
        setArchivePreview(null);
        setRawText((prev) => (prev ? `${prev}\n${text}` : text));
      } else {
        showToast('剪贴板为空', 'warning');
      }
    } catch {
      try {
        const text = await navigator.clipboard.readText();
        if (text) {
          setArchivePreview(null);
          setRawText((prev) => (prev ? `${prev}\n${text}` : text));
          return;
        }
      } catch {
        // ignore
      }
      showToast('请长按输入框选择粘贴', 'warning');
    }
  };

  const updateItemField = (idx: number, field: keyof ParsedImportItem, val: string) => {
    setItems((prev) => {
      const copy = [...prev];
      const target = { ...copy[idx], [field]: val };
      target.isValid = Boolean(
        target.email.trim() &&
          (target.password.trim() ||
            target.openaiAccessToken?.trim() ||
            target.openaiApiKey?.trim() ||
            target.rtToken?.trim() ||
            target.rtJson?.trim())
      );
      if (target.isValid) target.errorReason = '';
      copy[idx] = target;
      return copy;
    });
  };

  const removeRow = (idx: number) => {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const validItems = items.filter((i) => i.isValid);
  const existingCount = validItems.filter((i) => i.existsInDb).length;
  const newCount = validItems.length - existingCount;
  const invalidCount = items.length - validItems.length;
  const twoFaCount = validItems.filter((i) => i.twoFaSecret).length;
  const rtCount = validItems.filter((i) => i.rtToken || i.rtJson).length;
  const suggestedArchiveBatchTag = archivePreview?.archiveNames?.[0]
    ? archivePreview.archiveNames[0].replace(/\.(zip|json|txt|csv)$/i, '')
    : '';

  const handleConfirmImport = async () => {
    if (validItems.length === 0) {
      showToast('没有可导入的有效账号记录', 'warning');
      return;
    }

    setImporting(true);
    try {
      const cost = defaultCostPrice.trim() ? parseFloat(defaultCostPrice) : null;
      const sale = defaultSalePrice.trim() ? parseFloat(defaultSalePrice) : null;
      const res = await callRpc<BatchImportResult>('importBatch', {
        items: validItems,
        duplicateStrategy,
        defaultPlatform,
        groupName: groupName.trim(),
        batchTag: batchTag.trim(),
        defaultCostPrice: cost !== null && !Number.isNaN(cost) ? cost : null,
        defaultSalePrice: sale !== null && !Number.isNaN(sale) ? sale : null,
        initialSaleStatus,
        defaultNotes: defaultNotes.trim(),
        customCreatedAt: customCreatedAt.trim(),
      });

      onImported(res);
      setRawText('');
      setArchivePreview(null);
      setItems([]);
      onClose();
    } catch (err: any) {
      showToast(err.message || '批量导入失败', 'error');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-2 sm:p-4">
      <div className="bg-slate-900 border border-slate-700/80 rounded-xl shadow-2xl w-full max-w-6xl max-h-[94dvh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-3.5 sm:px-5 py-3 border-b border-slate-800 bg-slate-900/90 gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-lg bg-indigo-500/15 text-indigo-400 shrink-0">
              <Upload className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-semibold text-slate-100 truncate">
                智能批量导入 / 压缩包导入 (Google · ChatGPT · Claude)
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-400 line-clamp-1">
                支持 .zip 提取压缩包 / .json 文件拖拽导入（自动识别 account 账密+2FA、RT 凭证、project_id 与 README 提取码）及 ---- / | 文本粘贴
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div
          onDragOver={(e) => {
            if (e.dataTransfer?.types?.includes('Files')) {
              e.preventDefault();
              setIsDraggingFile(true);
            }
          }}
          onDragLeave={(e) => {
            if (e.currentTarget === e.target) {
              setIsDraggingFile(false);
            }
          }}
          onDrop={(e) => {
            if (e.dataTransfer?.files?.length) {
              e.preventDefault();
              e.stopPropagation();
              setIsDraggingFile(false);
              void handleFilesSelectedOrDropped(e.dataTransfer.files);
            }
          }}
          className="flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-3.5 sm:space-y-4"
        >
          {/* Platform Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-950/60 p-2.5 rounded-lg border border-slate-800">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-slate-400 font-medium mr-1">导入目标平台：</span>
              {[
                { id: 'auto', label: '✨ 自动识别 (推荐)' },
                { id: 'google', label: '🔵 Google 账号' },
                { id: 'chatgpt', label: '🟢 ChatGPT / OpenAI' },
                { id: 'claude', label: '🟠 Claude / Anthropic' },
                { id: 'other', label: '🟣 其它平台' },
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setDefaultPlatform(p.id as any)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium border transition ${
                    defaultPlatform === p.id
                      ? 'bg-indigo-600/25 text-indigo-200 border-indigo-500/50'
                      : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-slate-500">
              同一个 Gmail 可同时录入 Google 与 ChatGPT 两条独立记录
            </span>
          </div>

          {/* Archive Dropzone & Picker */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDraggingFile(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDraggingFile(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDraggingFile(false);
              if (e.dataTransfer?.files?.length) {
                void handleFilesSelectedOrDropped(e.dataTransfer.files);
              }
            }}
            className={`rounded-xl border border-dashed p-3 transition flex flex-wrap items-center justify-between gap-3 ${
              isDraggingFile
                ? 'border-cyan-400 bg-cyan-500/15'
                : 'border-slate-700/90 bg-slate-950/70 hover:border-indigo-500/50'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="p-2 rounded-lg bg-cyan-500/15 text-cyan-300 shrink-0">
                <FileArchive className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-100">
                  导入提取压缩包 (.zip) 或 .json 文件（支持直接拖拽文件到此处）
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5 line-clamp-1">
                  自动读取包内 <code className="text-cyan-300">*.json</code> 账号密码/2FA、RT 凭证、<code className="text-cyan-300">project_id</code> 及 <code className="text-cyan-300">README.txt</code> 提取码与时间
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {archivePreview && (
                <button
                  type="button"
                  onClick={handleClearArchive}
                  className="px-2.5 py-1.5 rounded-lg text-xs text-slate-300 bg-slate-800 hover:bg-slate-700 border border-slate-700 transition whitespace-nowrap"
                >
                  清除压缩包
                </button>
              )}
              <button
                type="button"
                disabled={loadingPreview}
                onClick={handlePickArchiveFiles}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 transition whitespace-nowrap"
              >
                <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                选择 .zip / .json
              </button>
            </div>
          </div>

          {archivePreview && (
            <div className="p-3 rounded-xl bg-cyan-950/25 border border-cyan-500/35 text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-cyan-200">
                    📦 已加载：{archivePreview.archiveNames.join(', ')}
                  </span>
                  {archivePreview.readmeSuccessCount !== null && (
                    <span className="px-2 py-0.5 rounded bg-slate-900/80 border border-slate-700 text-slate-300">
                      README 成功 {archivePreview.readmeSuccessCount}
                      {archivePreview.readmeFailedCount ? ` · 失败 ${archivePreview.readmeFailedCount}` : ''}
                    </span>
                  )}
                  {rtCount > 0 && (
                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                      含 RT 凭证 {rtCount} 条
                    </span>
                  )}
                  {archivePreview.extractCodeCount > 0 && (
                    <span className="px-2 py-0.5 rounded bg-indigo-500/15 border border-indigo-500/30 text-indigo-300">
                      已关联提取码 {archivePreview.extractCodeCount} 条
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {archivePreview.extractedAtInput && (
                    <button
                      type="button"
                      onClick={() => setCustomCreatedAt(archivePreview.extractedAtInput)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-cyan-500/35 text-cyan-200 transition"
                      title={`点击将入库时间设置为压缩包提取时间 (${archivePreview.extractedAtLocal})`}
                    >
                      <Clock className="w-3 h-3" />
                      同步提取时间 ({archivePreview.extractedAtLocal})
                    </button>
                  )}
                  {suggestedArchiveBatchTag && !batchTag.trim() && (
                    <button
                      type="button"
                      onClick={() => setBatchTag(suggestedArchiveBatchTag)}
                      className="px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-amber-500/35 text-amber-200 transition"
                    >
                      填入批次名: {suggestedArchiveBatchTag}
                    </button>
                  )}
                </div>
              </div>
              {archivePreview.warnings?.length > 0 && (
                <div className="text-[11px] text-amber-300">
                  ⚠ {archivePreview.warnings.join('；')}
                </div>
              )}
            </div>
          )}

          {/* Input Section */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label className="text-xs font-medium text-slate-300">
                粘贴原始账号文本或单段 JSON（每行一条）：
              </label>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setArchivePreview(null);
                    setDefaultPlatform('google');
                    setRawText(SAMPLE_GOOGLE_TEXT);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                  Google示例
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setArchivePreview(null);
                    setDefaultPlatform('chatgpt');
                    setRawText(SAMPLE_CHATGPT_TEXT);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-slate-700 transition whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ChatGPT示例
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setArchivePreview(null);
                    setDefaultPlatform('claude');
                    setRawText(SAMPLE_CLAUDE_TEXT);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs bg-slate-800 hover:bg-slate-700 text-orange-300 border border-slate-700 transition whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                  Claude示例
                </button>
                <button
                  type="button"
                  onClick={handlePasteFromClipboard}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 transition whitespace-nowrap"
                >
                  <ClipboardPaste className="w-3.5 h-3.5 shrink-0" />
                  粘贴剪贴板
                </button>
                {rawText && (
                  <button
                    type="button"
                    onClick={() => {
                      setArchivePreview(null);
                      setRawText('');
                      setItems([]);
                    }}
                    className="px-2 py-1 rounded text-xs text-slate-400 hover:text-rose-300 hover:bg-slate-800 transition whitespace-nowrap"
                  >
                    清空
                  </button>
                )}
              </div>
            </div>
            <textarea
              value={rawText}
              onChange={(e) => {
                if (archivePreview) setArchivePreview(null);
                setRawText(e.target.value);
              }}
              rows={archivePreview ? 2 : 5}
              placeholder={`直接粘贴号商发来的格式，例如：\nGoogle账号----密码----辅助邮箱----2FA\ns.ejpiniu@gmail.com|tUGtCg5WXh|bgxcomqdg8nc0ycr@fastmailapp.com|znnhmcak73tuk2zjzuy5uo47mgeq45po|2024|Germany`}
              className="w-full rounded-lg bg-slate-950 border border-slate-700/80 px-3.5 py-2.5 text-xs font-mono text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-indigo-500"
            />
          </div>

          {/* Batch Options Bar */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 bg-slate-950/70 p-3.5 rounded-lg border border-slate-800">
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                归入分组（选填，顶部彩色标签筛选）
              </label>
              <GroupSelectField
                value={groupName}
                onChange={setGroupName}
                groups={customGroups}
                onGroupsMutated={onGroupsUpdated}
                showToast={showToast}
                placeholder="不设分组（留空未分组）"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                来源渠道 / 批次（主列表直显）
              </label>
              <input
                type="text"
                value={batchTag}
                onChange={(e) => setBatchTag(e.target.value)}
                placeholder="如：小狮综合服务站 / 11月德国批"
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
              />
              {recentBatchTags.length > 0 && (
                <div className="flex items-center gap-1 flex-wrap mt-1">
                  {recentBatchTags.slice(0, 4).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setBatchTag(t)}
                      className="px-1.5 py-0.2 rounded bg-slate-900 border border-slate-800 text-[11px] text-slate-400 hover:text-amber-300"
                    >
                      {t}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                默认进价 ¥ / 标价 ¥（主列表直显）
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="number"
                  step="0.01"
                  value={defaultCostPrice}
                  onChange={(e) => setDefaultCostPrice(e.target.value)}
                  placeholder="进价 如 9.5"
                  className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-amber-200 font-mono focus:outline-none focus:border-indigo-500"
                />
                <input
                  type="number"
                  step="0.01"
                  value={defaultSalePrice}
                  onChange={(e) => setDefaultSalePrice(e.target.value)}
                  placeholder="标价 如 25"
                  className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-emerald-200 font-mono focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                遇到同平台已存在邮箱时
              </label>
              <select
                value={duplicateStrategy}
                onChange={(e) => setDuplicateStrategy(e.target.value as any)}
                className="w-full rounded-md bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
              >
                <option value="skip">跳过重复账号（推荐，防覆盖新密码）</option>
                <option value="fill_empty">仅补充空白字段（不覆盖密码）</option>
                <option value="overwrite">覆盖更新（原密码归档至历史记录）</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">入库初始库存状态</label>
              <select
                value={initialSaleStatus}
                onChange={(e) => setInitialSaleStatus(e.target.value as any)}
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
              >
                <option value="warming">⏳ 风控养号组 (推荐: 满期自动转待售)</option>
                <option value="in_stock">📦 待售库存组 (直接待售)</option>
                <option value="self_use">🏠 自用留存</option>
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs text-slate-400 mb-1">
                统一批次备注（选填，将自动附带到本批所有账号备注中）
              </label>
              <input
                type="text"
                value={defaultNotes}
                onChange={(e) => setDefaultNotes(e.target.value)}
                placeholder="如：包首登24小时 / 已绑美区住宅IP / 含接码质保"
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                🕒 入库时间（留空默认当前时间）
              </label>
              <input
                type="datetime-local"
                value={customCreatedAt}
                onChange={(e) => setCustomCreatedAt(e.target.value)}
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200 font-mono focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          {/* Preview Summary & Table */}
          {items.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-medium">
                    全新可入库: {newCount} 条
                  </span>
                  <span className="px-2.5 py-1 rounded-md bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                    识别有效 2FA: {twoFaCount} 条
                  </span>
                  {rtCount > 0 && (
                    <span className="px-2.5 py-1 rounded-md bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                      附带反重力 RT: {rtCount} 条
                    </span>
                  )}
                  {existingCount > 0 && (
                    <span className="px-2.5 py-1 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30">
                      库内已存在: {existingCount} 条
                    </span>
                  )}
                  {invalidCount > 0 && (
                    <span className="px-2.5 py-1 rounded-md bg-rose-500/15 text-rose-300 border border-rose-500/30">
                      格式异常/表头跳过: {invalidCount} 条
                    </span>
                  )}
                </div>
                <span className="text-xs text-slate-500">
                  提示：表格内任意单元格可直接点击手动修正
                </span>
              </div>

              <div className="border border-slate-800 rounded-lg overflow-x-auto max-h-80">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-950 text-slate-400 sticky top-0 z-10 border-b border-slate-800">
                    <tr>
                      <th className="py-2 px-2.5 w-12">#</th>
                      <th className="py-2 px-2 w-20">平台</th>
                      <th className="py-2 px-2 w-20">状态</th>
                      <th className="py-2 px-2.5 min-w-44">账号邮箱</th>
                      <th className="py-2 px-2.5 min-w-28">密码</th>
                      <th className="py-2 px-2.5 min-w-44">辅邮 / RT与凭证</th>
                      <th className="py-2 px-2.5 min-w-44">2FA 密钥 & 试算</th>
                      <th className="py-2 px-2.5 w-18">年份</th>
                      <th className="py-2 px-2.5 w-22">地区</th>
                      <th className="py-2 px-2.5 min-w-24">备注</th>
                      <th className="py-2 px-2 w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 bg-slate-900/50">
                    {items.map((row, idx) => {
                      const pKey = row.platform || 'google';
                      const pMeta = PLATFORM_MAP[pKey] || PLATFORM_MAP.google;
                      return (
                      <tr
                        key={idx}
                        className={
                          !row.isValid
                            ? 'bg-rose-950/20'
                            : row.existsInDb
                            ? 'bg-amber-950/15'
                            : 'hover:bg-slate-800/40'
                        }
                      >
                        <td className="py-1.5 px-2.5 text-slate-500 font-mono">
                          {row.lineNumber}
                          <span className="ml-1 text-[11px] px-1 rounded bg-slate-800 text-slate-400">
                            {row.detectedDelimiter}
                          </span>
                        </td>
                        <td className="py-1.5 px-2">
                          <span className={`px-1.5 py-0.5 rounded text-[11px] border font-medium ${pMeta.badgeClass}`}>
                            {pMeta.shortLabel}
                          </span>
                        </td>
                        <td className="py-1.5 px-2.5">
                          {!row.isValid ? (
                            <span
                              title={row.errorReason}
                              className="inline-flex items-center gap-1 text-rose-400"
                            >
                              <XCircle className="w-3.5 h-3.5 shrink-0" />
                              无效
                            </span>
                          ) : row.existsInDb ? (
                            <span className="inline-flex items-center gap-1 text-amber-300">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              已存在
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-emerald-400">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              新增
                            </span>
                          )}
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            value={row.email}
                            onChange={(e) => updateItemField(idx, 'email', e.target.value)}
                            className="w-full bg-transparent border border-transparent hover:border-slate-700 focus:border-indigo-500 focus:bg-slate-950 rounded px-1.5 py-0.5 font-mono text-slate-200 focus:outline-none"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            value={row.password}
                            onChange={(e) => updateItemField(idx, 'password', e.target.value)}
                            placeholder={row.rtToken || row.rtJson ? '无密码(仅RT)' : '-'}
                            className="w-full bg-transparent border border-transparent hover:border-slate-700 focus:border-indigo-500 focus:bg-slate-950 rounded px-1.5 py-0.5 font-mono text-slate-200 focus:outline-none"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          {(row.platform === 'chatgpt' || row.platform === 'claude') &&
                          (row.openaiApiKey ||
                            row.openaiAccessToken ||
                            (row.openaiPlan && row.openaiPlan !== 'free')) ? (
                            <div className="flex flex-wrap items-center gap-1">
                              {row.openaiPlan && (
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[11px] border ${
                                    OPENAI_PLAN_MAP[row.openaiPlan]?.badgeClass ||
                                    OPENAI_PLAN_MAP.free.badgeClass
                                  }`}
                                >
                                  {OPENAI_PLAN_MAP[row.openaiPlan]?.shortLabel || row.openaiPlan}
                                </span>
                              )}
                              {row.openaiApiKey && (
                                <span className="px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 text-[11px] font-mono">
                                  {row.platform === 'claude' ? 'sk-ant' : 'sk-Key'}
                                </span>
                              )}
                              {row.openaiAccessToken && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[11px]">
                                  {row.platform === 'claude' ? 'Session' : 'JWT'}
                                </span>
                              )}
                            </div>
                          ) : (
                            <div className="space-y-1">
                              <input
                                value={row.recoveryEmail}
                                onChange={(e) => updateItemField(idx, 'recoveryEmail', e.target.value)}
                                placeholder="-"
                                className="w-full bg-transparent border border-transparent hover:border-slate-700 focus:border-indigo-500 focus:bg-slate-950 rounded px-1.5 py-0.5 font-mono text-slate-300 focus:outline-none"
                              />
                              {(row.rtToken || row.rtJson) && (
                                <div className="flex flex-wrap items-center gap-1 px-1.5">
                                  <span
                                    title={row.rtToken ? `RT: ${row.rtToken.slice(0, 18)}...` : '包含 RT JSON'}
                                    className="px-1.5 py-0.2 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 text-[10px] font-medium"
                                  >
                                    {row.rtToken ? 'RT✓' : 'JSON'}
                                  </span>
                                  {row.gcpProjectId && (
                                    <span
                                      title={`GCP Project ID: ${row.gcpProjectId}`}
                                      className="px-1.5 py-0.2 rounded bg-slate-800 text-slate-300 border border-slate-700 text-[10px] font-mono truncate max-w-28"
                                    >
                                      {row.gcpProjectId}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-1.5 px-2">
                          <div className="flex items-center gap-1.5">
                            <input
                              value={row.twoFaSecret}
                              onChange={(e) => updateItemField(idx, 'twoFaSecret', e.target.value)}
                              placeholder="无 2FA"
                              className="flex-1 min-w-0 bg-transparent border border-transparent hover:border-slate-700 focus:border-indigo-500 focus:bg-slate-950 rounded px-1.5 py-0.5 font-mono text-slate-300 focus:outline-none"
                            />
                            {row.previewTotp && (
                              <span
                                title="2FA 密钥实时试算通过"
                                className="shrink-0 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-mono text-[11px] border border-emerald-500/30"
                              >
                                {row.previewTotp}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            value={row.regYear}
                            onChange={(e) => updateItemField(idx, 'regYear', e.target.value)}
                            placeholder="-"
                            className="w-full bg-transparent border border-transparent hover:border-slate-700 focus:border-indigo-500 focus:bg-slate-950 rounded px-1.5 py-0.5 text-slate-300 focus:outline-none"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            value={row.region}
                            onChange={(e) => updateItemField(idx, 'region', e.target.value)}
                            placeholder="-"
                            className="w-full bg-transparent border border-transparent hover:border-slate-700 focus:border-indigo-500 focus:bg-slate-950 rounded px-1.5 py-0.5 text-slate-300 focus:outline-none"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            value={row.isValid ? row.notes : row.errorReason}
                            onChange={(e) => updateItemField(idx, 'notes', e.target.value)}
                            placeholder="-"
                            className={`w-full bg-transparent border border-transparent hover:border-slate-700 focus:border-indigo-500 focus:bg-slate-950 rounded px-1.5 py-0.5 focus:outline-none ${
                              row.isValid ? 'text-slate-400' : 'text-rose-400'
                            }`}
                          />
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => removeRow(idx)}
                            className="p-1 rounded text-slate-500 hover:text-rose-400 hover:bg-slate-800"
                            title="移除此行"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 sm:px-5 py-3 border-t border-slate-800 bg-slate-950/80">
          <div className="text-xs text-slate-400">
            {loadingPreview
              ? '正在智能识别与校验 2FA...'
              : `共 ${items.length} 行 · 有效 ${validItems.length} 条`}
          </div>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 transition whitespace-nowrap"
            >
              取消
            </button>
            <button
              type="button"
              disabled={importing || validItems.length === 0}
              onClick={handleConfirmImport}
              className="px-4 sm:px-5 py-1.5 rounded-lg text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed transition shadow-lg shadow-indigo-600/20 whitespace-nowrap"
            >
              {importing ? '入库中...' : `确认导入 (${validItems.length} 条)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
