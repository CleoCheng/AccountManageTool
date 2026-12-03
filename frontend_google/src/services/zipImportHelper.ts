import { ArchiveFilePayload, ArchiveImportPreviewResult, ParsedImportItem } from '../types';
import { parseBatchText, tryParseJsonTextToImportItems } from './smartImportParser';

const MAX_ENTRY_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_BYTES = 100 * 1024 * 1024;

export interface ParsedReadmeManifest {
  extractedAtRaw: string;
  extractedAtLocal: string;
  extractedAtInput: string;
  successCount: number | null;
  failedCount: number | null;
  fileToCode: Map<string, string>;
}

export interface RawArchiveBinaryFile {
  fileName: string;
  bytes: Uint8Array;
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const commaIdx = base64.indexOf(',');
  const clean = (commaIdx >= 0 ? base64.slice(commaIdx + 1) : base64).trim();
  const binary = atob(clean);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function isZipBytes(fileName: string, bytes: Uint8Array): boolean {
  if (fileName.toLowerCase().endsWith('.zip')) return true;
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    ((bytes[2] === 0x03 && bytes[3] === 0x04) ||
      (bytes[2] === 0x05 && bytes[3] === 0x06) ||
      (bytes[2] === 0x07 && bytes[3] === 0x08))
  );
}

function decodeUtf8(bytes: Uint8Array): string {
  const text = new TextDecoder('utf-8').decode(bytes);
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function parseExtractReadme(readmeText: string): ParsedReadmeManifest {
  const manifest: ParsedReadmeManifest = {
    extractedAtRaw: '',
    extractedAtLocal: '',
    extractedAtInput: '',
    successCount: null,
    failedCount: null,
    fileToCode: new Map<string, string>(),
  };

  if (!readmeText || !readmeText.trim()) return manifest;

  const clean = readmeText.charCodeAt(0) === 0xfeff ? readmeText.slice(1) : readmeText;
  const timeMatch = clean.match(/提取时间\s*[:：]\s*([^\r\n]+)/i);
  if (timeMatch?.[1]) {
    const rawTime = timeMatch[1].trim();
    manifest.extractedAtRaw = rawTime;
    const d = new Date(rawTime);
    if (!Number.isNaN(d.getTime())) {
      const yyyy = d.getFullYear();
      const mm = pad2(d.getMonth() + 1);
      const dd = pad2(d.getDate());
      const hh = pad2(d.getHours());
      const min = pad2(d.getMinutes());
      const ss = pad2(d.getSeconds());
      manifest.extractedAtLocal = `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`;
      manifest.extractedAtInput = `${yyyy}-${mm}-${dd}T${hh}:${min}`;
    }
  }

  const okMatch = clean.match(/成功\s*[:：]\s*(\d+)/);
  if (okMatch?.[1]) manifest.successCount = parseInt(okMatch[1], 10);

  const failMatch = clean.match(/失败\s*[:：]\s*(\d+)/);
  if (failMatch?.[1]) manifest.failedCount = parseInt(failMatch[1], 10);

  const lines = clean.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  let inSuccessList = false;
  let currentCode = '';

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    if (/^成功列表\s*[:：]?$/.test(trimmed)) {
      inSuccessList = true;
      currentCode = '';
      continue;
    }

    if (/^失败列表\s*[:：]?$/.test(trimmed)) {
      inSuccessList = false;
      currentCode = '';
      continue;
    }

    if (!inSuccessList) continue;

    if (trimmed.startsWith('-')) {
      if (currentCode) {
        const listed = trimmed.slice(1).trim().replace(/\\/g, '/').replace(/^\/+/, '');
        if (listed) {
          manifest.fileToCode.set(listed.toLowerCase(), currentCode);
          const base = listed.split('/').pop()?.toLowerCase();
          if (base && !manifest.fileToCode.has(base)) {
            manifest.fileToCode.set(base, currentCode);
          }
        }
      }
      continue;
    }

    if (trimmed.endsWith(':') || trimmed.endsWith('：')) {
      currentCode = trimmed.slice(0, -1).trim();
    }
  }

  return manifest;
}

async function decompressDeflateRaw(slice: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('当前浏览器环境不支持原生 ZIP 解压');
  }
  const copy = new Uint8Array(slice.byteLength);
  copy.set(slice);
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

export async function readZipEntries(
  zipBytes: Uint8Array
): Promise<Array<{ fullName: string; baseName: string; bytes: Uint8Array }>> {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const minOffset = Math.max(0, zipBytes.length - (65536 + 22));
  let eocdOffset = -1;

  for (let i = zipBytes.length - 22; i >= minOffset; i--) {
    if (
      zipBytes[i] === 0x50 &&
      zipBytes[i + 1] === 0x4b &&
      zipBytes[i + 2] === 0x05 &&
      zipBytes[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset < 0) {
    throw new Error('无效的 ZIP 压缩包格式（未找到中央目录）');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  if (cdOffset + cdSize > zipBytes.length) {
    throw new Error('ZIP 压缩包结构损坏或已截断');
  }

  const out: Array<{ fullName: string; baseName: string; bytes: Uint8Array }> = [];
  let pos = cdOffset;
  let totalUncompressed = 0;

  for (let idx = 0; idx < totalEntries && pos + 46 <= zipBytes.length; idx++) {
    const sig = view.getUint32(pos, true);
    if (sig !== 0x02014b50) break;

    const method = view.getUint16(pos + 10, true);
    const compressedSize = view.getUint32(pos + 20, true);
    const uncompressedSize = view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localHeaderOffset = view.getUint32(pos + 42, true);

    const nameBytes = zipBytes.subarray(pos + 46, pos + 46 + nameLen);
    const fullName = new TextDecoder('utf-8').decode(nameBytes).replace(/\\/g, '/').replace(/^\/+/, '');
    pos += 46 + nameLen + extraLen + commentLen;

    if (!fullName || fullName.endsWith('/')) continue;
    if (fullName.toLowerCase().startsWith('__macosx/')) continue;
    const baseName = fullName.split('/').pop() || fullName;
    if (baseName.toLowerCase() === '.ds_store' || baseName.toLowerCase() === 'thumbs.db') continue;

    if (uncompressedSize > MAX_ENTRY_BYTES || totalUncompressed + uncompressedSize > MAX_TOTAL_BYTES) {
      continue;
    }

    if (localHeaderOffset + 30 > zipBytes.length) continue;
    if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) continue;

    const lhNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lhExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > zipBytes.length) continue;

    const compSlice = zipBytes.subarray(dataStart, dataEnd);
    let entryBytes: Uint8Array;
    if (method === 0) {
      entryBytes = compSlice;
    } else if (method === 8) {
      entryBytes = await decompressDeflateRaw(compSlice);
    } else {
      continue;
    }

    if (entryBytes.length > MAX_ENTRY_BYTES) continue;
    totalUncompressed += entryBytes.length;
    if (totalUncompressed > MAX_TOTAL_BYTES) break;

    out.push({ fullName, baseName, bytes: entryBytes });
  }

  return out;
}

export function payloadsToBinaryFiles(files: ArchiveFilePayload[]): RawArchiveBinaryFile[] {
  return (files || [])
    .filter((f) => Boolean(f?.base64Content))
    .map((f) => ({
      fileName: f.fileName || 'upload',
      bytes: base64ToUint8Array(f.base64Content),
    }));
}

export async function parseArchiveFilesClient(
  files: RawArchiveBinaryFile[],
  existingEmails = new Set<string>(),
  totpOffsetSeconds = 0,
  defaultPlatform = 'auto'
): Promise<ArchiveImportPreviewResult> {
  const result: ArchiveImportPreviewResult = {
    items: [],
    archiveNames: [],
    extractedAtRaw: '',
    extractedAtLocal: '',
    extractedAtInput: '',
    readmeSuccessCount: null,
    readmeFailedCount: null,
    jsonFileCount: 0,
    rtCount: 0,
    extractCodeCount: 0,
    warnings: [],
  };

  let lineCounter = 0;

  for (const file of files) {
    const fileName = (file.fileName || 'upload').trim();
    const baseOnly = fileName.split('/').pop() || fileName;
    if (!file.bytes || file.bytes.length === 0) {
      result.warnings.push(`文件 ${fileName} 内容为空，已跳过`);
      continue;
    }

    if (isZipBytes(fileName, file.bytes)) {
      result.archiveNames.push(baseOnly);
      try {
        const entries = await readZipEntries(file.bytes);
        let manifest: ParsedReadmeManifest | null = null;
        const jsonEntries: Array<{ fullName: string; baseName: string; text: string }> = [];
        const textEntries: Array<{ fullName: string; baseName: string; text: string }> = [];

        for (const e of entries) {
          if (e.baseName.toLowerCase() === 'readme.txt') {
            manifest = parseExtractReadme(decodeUtf8(e.bytes));
            if (!result.extractedAtRaw && manifest.extractedAtRaw) result.extractedAtRaw = manifest.extractedAtRaw;
            if (!result.extractedAtLocal && manifest.extractedAtLocal) result.extractedAtLocal = manifest.extractedAtLocal;
            if (!result.extractedAtInput && manifest.extractedAtInput) result.extractedAtInput = manifest.extractedAtInput;
            if (manifest.successCount !== null) {
              result.readmeSuccessCount = (result.readmeSuccessCount ?? 0) + manifest.successCount;
            }
            if (manifest.failedCount !== null) {
              result.readmeFailedCount = (result.readmeFailedCount ?? 0) + manifest.failedCount;
            }
            continue;
          }
          if (e.fullName.toLowerCase().endsWith('.json')) {
            jsonEntries.push({ fullName: e.fullName, baseName: e.baseName, text: decodeUtf8(e.bytes) });
          } else if (
            e.fullName.toLowerCase().endsWith('.txt') ||
            e.fullName.toLowerCase().endsWith('.csv')
          ) {
            textEntries.push({ fullName: e.fullName, baseName: e.baseName, text: decodeUtf8(e.bytes) });
          }
        }

        for (const je of jsonEntries) {
          result.jsonFileCount++;
          const cardCode =
            manifest?.fileToCode.get(je.fullName.toLowerCase()) ||
            manifest?.fileToCode.get(je.baseName.toLowerCase()) ||
            '';
          const parsed = tryParseJsonTextToImportItems(
            je.text,
            je.baseName,
            cardCode,
            existingEmails,
            totpOffsetSeconds,
            defaultPlatform,
            lineCounter
          );
          lineCounter = parsed.nextLineNumber;
          if (parsed.ok) {
            result.items.push(...parsed.items);
          } else {
            lineCounter++;
            result.items.push({
              lineNumber: lineCounter,
              rawLine: je.text,
              detectedDelimiter: 'ZIP',
              platform:
                defaultPlatform === 'google' ||
                defaultPlatform === 'chatgpt' ||
                defaultPlatform === 'claude' ||
                defaultPlatform === 'other'
                  ? defaultPlatform
                  : 'google',
              email: '',
              password: '',
              recoveryEmail: '',
              recoveryPassword: '',
              twoFaSecret: '',
              previewTotp: '',
              twoFaValid: false,
              regYear: '',
              region: '',
              sourceFileName: je.baseName,
              extractCode: cardCode,
              notes: cardCode ? `提取码: ${cardCode}` : '',
              isValid: false,
              errorReason: parsed.errorMessage || 'JSON 解析失败',
              existsInDb: false,
            });
          }
        }

        for (const te of textEntries) {
          const textItems = parseBatchText(te.text, existingEmails, totpOffsetSeconds, defaultPlatform);
          for (const it of textItems) {
            lineCounter++;
            it.lineNumber = lineCounter;
            it.sourceFileName = te.baseName;
            result.items.push(it);
          }
        }

        if (jsonEntries.length === 0 && textEntries.length === 0) {
          result.warnings.push(`${baseOnly}: 压缩包内未发现可导入的 .json 或账号文本文件`);
        }
      } catch (err: any) {
        result.warnings.push(`${baseOnly}: 压缩包解析失败 (${err?.message || '未知错误'})`);
      }
    } else if (fileName.toLowerCase().endsWith('.json')) {
      result.archiveNames.push(baseOnly);
      result.jsonFileCount++;
      const parsed = tryParseJsonTextToImportItems(
        decodeUtf8(file.bytes),
        baseOnly,
        '',
        existingEmails,
        totpOffsetSeconds,
        defaultPlatform,
        lineCounter
      );
      lineCounter = parsed.nextLineNumber;
      if (parsed.ok) {
        result.items.push(...parsed.items);
      } else {
        result.warnings.push(`${baseOnly}: ${parsed.errorMessage || 'JSON 解析失败'}`);
      }
    } else {
      const text = decodeUtf8(file.bytes);
      if (baseOnly.toLowerCase() === 'readme.txt') {
        const manifest = parseExtractReadme(text);
        if (!result.extractedAtRaw && manifest.extractedAtRaw) result.extractedAtRaw = manifest.extractedAtRaw;
        if (!result.extractedAtLocal && manifest.extractedAtLocal) result.extractedAtLocal = manifest.extractedAtLocal;
        if (!result.extractedAtInput && manifest.extractedAtInput) result.extractedAtInput = manifest.extractedAtInput;
        continue;
      }
      result.archiveNames.push(baseOnly);
      const textItems = parseBatchText(text, existingEmails, totpOffsetSeconds, defaultPlatform);
      for (const it of textItems) {
        lineCounter++;
        it.lineNumber = lineCounter;
        it.sourceFileName = baseOnly;
        result.items.push(it);
      }
    }
  }

  result.rtCount = result.items.filter((i) => i.isValid && Boolean(i.rtToken || i.rtJson)).length;
  result.extractCodeCount = result.items.filter((i) => Boolean(i.extractCode)).length;
  return result;
}

export async function extractRtJsonContentsFromFiles(
  files: RawArchiveBinaryFile[]
): Promise<Array<{ fileName: string; content: string }>> {
  const out: Array<{ fileName: string; content: string }> = [];
  for (const file of files) {
    if (isZipBytes(file.fileName, file.bytes)) {
      const entries = await readZipEntries(file.bytes);
      for (const e of entries) {
        if (e.fullName.toLowerCase().endsWith('.json')) {
          out.push({ fileName: e.fullName, content: decodeUtf8(e.bytes) });
        }
      }
    } else {
      out.push({ fileName: file.fileName, content: decodeUtf8(file.bytes) });
    }
  }
  return out;
}
