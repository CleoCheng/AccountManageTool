import { OpenAiInspectResult, ParsedImportItem, RtJsonInspectResult } from '../types';
import { inspectTotpSecret, tryExtractSecretFromUri } from './totpService';

const EMAIL_REGEX = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const YEAR_REGEX = /^(199\d|20[0-3]\d)$/;
const DATE_YEAR_REGEX = /^(199\d|20[0-3]\d)[-/.](0?[1-9]|1[0-2])([-/.](0?[1-9]|[12]\d|3[01]))?$/;
const OPENAI_API_KEY_REGEX = /^sk-[A-Za-z0-9_-]{20,}$/;
const JWT_TOKEN_REGEX = /^eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}$/;

const KNOWN_REGIONS = new Set([
  'US', 'USA', 'United States', 'America', '美国',
  'UK', 'United Kingdom', 'Britain', 'England', '英国',
  'DE', 'Germany', 'Deutschland', '德国',
  'FR', 'France', '法国',
  'JP', 'Japan', '日本',
  'KR', 'Korea', 'South Korea', '韩国',
  'SG', 'Singapore', '新加坡',
  'HK', 'Hong Kong', 'HongKong', '香港',
  'TW', 'Taiwan', '台湾',
  'CA', 'Canada', '加拿大',
  'AU', 'Australia', '澳大利亚', '澳洲',
  'NL', 'Netherlands', 'Holland', '荷兰',
  'RU', 'Russia', '俄罗斯',
  'TR', 'Turkey', 'Türkiye', '土耳其',
  'BR', 'Brazil', '巴西',
  'IN', 'India', '印度',
  'VN', 'Vietnam', '越南',
  'TH', 'Thailand', '泰国',
  'MY', 'Malaysia', '马来西亚',
  'ID', 'Indonesia', '印尼', '印度尼西亚',
  'PH', 'Philippines', '菲律宾',
  'IT', 'Italy', '意大利',
  'ES', 'Spain', '西班牙',
  'CH', 'Switzerland', '瑞士',
  'SE', 'Sweden', '瑞典',
  'PL', 'Poland', '波兰',
  'UA', 'Ukraine', '乌克兰',
  'MX', 'Mexico', '墨西哥',
  'AR', 'Argentina', '阿根廷',
]);

function splitSmart(line: string): { tokens: string[]; delimiter: string } {
  // Protect otpauth:// and http(s):// URIs temporarily so ':', '/', ';', ',', '---' inside them don't break splitting
  const protectedUris: string[] = [];
  let working = '';
  let pos = 0;
  const lineLower = line.toLowerCase();

  while (pos < line.length) {
    let nextStart = -1;
    for (const scheme of ['otpauth://', 'https://', 'http://']) {
      const idx = lineLower.indexOf(scheme, pos);
      if (idx >= 0 && (nextStart < 0 || idx < nextStart)) {
        nextStart = idx;
      }
    }

    if (nextStart < 0) {
      working += line.slice(pos);
      break;
    }

    if (nextStart > pos) {
      working += line.slice(pos, nextStart);
    }

    const isOtpAuthUri = lineLower.startsWith('otpauth://', nextStart);
    let containsEmbeddedOtpAuth = isOtpAuthUri;
    const schemeSep = line.indexOf('://', nextStart);
    const authorityStart = schemeSep >= 0 ? schemeSep + 3 : nextStart;
    let pastAuthority = false;

    let endIdx = line.length;
    for (let i = nextStart; i < line.length; i++) {
      const ch = line[i];
      if (!containsEmbeddedOtpAuth && lineLower.startsWith('otpauth://', i)) {
        containsEmbeddedOtpAuth = true;
      }
      if (!pastAuthority && i >= authorityStart && (ch === '/' || ch === '?' || ch === '#')) {
        pastAuthority = true;
      }
      if (ch === '|' || ch === '\t' || ch === ';' || ch === ',' || /\s/.test(ch)) {
        endIdx = i;
        break;
      }
      if (i + 2 < line.length && ch === '-' && line[i + 1] === '-' && line[i + 2] === '-') {
        endIdx = i;
        break;
      }
      if (!isOtpAuthUri && !containsEmbeddedOtpAuth && pastAuthority && ch === ':') {
        endIdx = i;
        break;
      }
    }

    const uriText = line.slice(nextStart, endIdx);
    const placeholder = `__URI_PLACEHOLDER_${protectedUris.length}__`;
    protectedUris.push(uriText);
    working += placeholder;
    pos = endIdx;
  }

  const restoreTokens = (parts: string[]): string[] =>
    parts.map((part) => {
      let restored = part;
      for (let u = 0; u < protectedUris.length; u++) {
        const ph = `__URI_PLACEHOLDER_${u}__`;
        if (restored.includes(ph)) {
          restored = restored.split(ph).join(protectedUris[u]);
        }
      }
      return restored.trim();
    });

  // Check delimiters in order of priority: '----', '---|', '---', '--', '|', '\t', ';', ',', ':'
  const candidates = ['----', '---|', '---', '--', '|', '\t', ';', ',', ':'];
  for (const delim of candidates) {
    if (working.includes(delim)) {
      const parts = restoreTokens(working.split(delim));
      if (parts.length >= 2) {
        return { tokens: parts, delimiter: delim };
      }
    }
  }

  if (/\s/.test(working)) {
    const wsParts = restoreTokens(working.split(/\s{2,}|\s+/));
    if (wsParts.length >= 2) {
      return { tokens: wsParts, delimiter: '空格' };
    }
  }

  return { tokens: restoreTokens([working]), delimiter: ' ' };
}

export function isValidEmail(text: string | null | undefined): boolean {
  return Boolean(text && EMAIL_REGEX.test(text.trim()));
}

export function parseBatchText(
  rawText: string,
  existingEmails = new Set<string>(),
  totpOffsetSeconds = 0,
  defaultPlatform = 'auto'
): ParsedImportItem[] {
  const results: ParsedImportItem[] = [];
  if (!rawText || !rawText.trim()) return results;

  const trimmed = rawText.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const jsonParsed = tryParseJsonTextToImportItems(
      trimmed,
      '粘贴JSON',
      '',
      existingEmails,
      totpOffsetSeconds,
      defaultPlatform
    );
    if (jsonParsed.ok && jsonParsed.items.length > 0) {
      return jsonParsed.items;
    }
  }

  const lines = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  let lineNum = 0;

  for (const raw of lines) {
    lineNum++;
    const line = raw.trim();
    if (!line) continue;

    const item = parseSingleLine(line, lineNum, existingEmails, totpOffsetSeconds, defaultPlatform);
    results.push(item);
  }

  return results;
}

export function parseSingleLine(
  line: string,
  lineNumber = 1,
  existingEmails = new Set<string>(),
  totpOffsetSeconds = 0,
  defaultPlatform = 'auto'
): ParsedImportItem {
  const forcedPlatform =
    !defaultPlatform || defaultPlatform === 'auto'
      ? ''
      : defaultPlatform.trim().toLowerCase();

  const item: ParsedImportItem = {
    lineNumber,
    rawLine: line,
    detectedDelimiter: '',
    platform: forcedPlatform || 'google',
    accountTitle: '',
    email: '',
    password: '',
    recoveryEmail: '',
    recoveryPassword: '',
    twoFaSecret: '',
    twoFaValid: false,
    previewTotp: '',
    regYear: '',
    region: '',
    openaiPlan: 'free',
    openaiAccessToken: '',
    openaiApiKey: '',
    notes: '',
    isValid: true,
    errorReason: '',
    existsInDb: false,
  };

  const { tokens, delimiter } = splitSmart(line);
  item.detectedDelimiter = delimiter;

  if (tokens.length < 2) {
    item.isValid = false;
    item.errorReason = '未识别出有效分隔符或字段不足（至少需要 邮箱 + 密码/Token）';
    return item;
  }

  const used = new Array(tokens.length).fill(false);

  // 0. Scan explicit platform / OpenAI or Claude API Key / JWT or SessionKey AccessToken
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i].trim();
    const low = t.toLowerCase();
    if (low === 'chatgpt' || low === 'openai' || low === 'gpt') {
      item.platform = 'chatgpt';
      used[i] = true;
      continue;
    }
    if (low === 'claude' || low === 'anthropic') {
      item.platform = 'claude';
      used[i] = true;
      continue;
    }
    if (low === 'google' || low === 'gmail') {
      if (!forcedPlatform) item.platform = 'google';
      used[i] = true;
      continue;
    }
    if (!item.openaiAccessToken && low.startsWith('sk-ant-sid')) {
      item.openaiAccessToken = t;
      if (!forcedPlatform) item.platform = 'claude';
      used[i] = true;
      continue;
    }
    if (!item.openaiApiKey && OPENAI_API_KEY_REGEX.test(t)) {
      item.openaiApiKey = t;
      if (!forcedPlatform) {
        item.platform = low.startsWith('sk-ant-') ? 'claude' : 'chatgpt';
      }
      used[i] = true;
      continue;
    }
    if (!item.openaiAccessToken && JWT_TOKEN_REGEX.test(t)) {
      item.openaiAccessToken = t;
      if (!forcedPlatform) item.platform = 'chatgpt';
      const jwtRes = inspectOpenAiCredential(t, '');
      if (jwtRes.detectedPlan && jwtRes.detectedPlan !== 'free') {
        item.openaiPlan = jwtRes.detectedPlan;
      }
      used[i] = true;
    }
  }

  // 1. Primary Email (prefer @gmail.com when Google, else first valid email)
  let primaryEmailIdx = -1;
  if (item.platform !== 'chatgpt') {
    for (let i = 0; i < tokens.length; i++) {
      if (used[i]) continue;
      const t = tokens[i].trim();
      if (
        EMAIL_REGEX.test(t) &&
        (t.toLowerCase().endsWith('@gmail.com') || t.toLowerCase().endsWith('@googlemail.com'))
      ) {
        primaryEmailIdx = i;
        break;
      }
    }
  }
  if (primaryEmailIdx < 0) {
    for (let i = 0; i < tokens.length; i++) {
      if (used[i]) continue;
      if (EMAIL_REGEX.test(tokens[i].trim())) {
        primaryEmailIdx = i;
        break;
      }
    }
  }

  if (primaryEmailIdx < 0) {
    item.isValid = false;
    item.errorReason = '未找到有效邮箱地址（可能是表头或说明文字）';
    return item;
  }

  item.email = tokens[primaryEmailIdx].trim().toLowerCase();
  used[primaryEmailIdx] = true;

  // Check if exists in DB (support both 'platform:email' and legacy 'email')
  const pKey = `${(item.platform || 'google').toLowerCase()}:${item.email}`;
  if (existingEmails.has(pKey) || (item.platform === 'google' && existingEmails.has(item.email))) {
    item.existsInDb = true;
  }

  // 2. Password: next unused token after primary email
  if (primaryEmailIdx + 1 < tokens.length && !used[primaryEmailIdx + 1]) {
    const nextTok = tokens[primaryEmailIdx + 1].trim();
    if (
      !EMAIL_REGEX.test(nextTok) &&
      !nextTok.toLowerCase().startsWith('otpauth://') &&
      !tryExtractSecretFromUri(nextTok)
    ) {
      item.password = nextTok;
      used[primaryEmailIdx + 1] = true;
    }
  }

  // 3. Recovery email: next unused email
  for (let i = 0; i < tokens.length; i++) {
    if (used[i]) continue;
    const t = tokens[i].trim();
    if (EMAIL_REGEX.test(t)) {
      item.recoveryEmail = t.toLowerCase();
      used[i] = true;
      break;
    }
  }

  // 4. 2FA Secret: scan unused tokens for Base32 / otpauth
  for (let i = 0; i < tokens.length; i++) {
    if (used[i]) continue;
    const t = tokens[i].trim();
    const check = inspectTotpSecret(t, totpOffsetSeconds);
    if (check.isValid) {
      item.twoFaSecret = check.normalizedSecret;
      item.twoFaValid = true;
      item.previewTotp = check.currentCode;
      used[i] = true;
      break;
    }
  }

  // 5. Year / Region / ChatGPT Plan from unused tokens
  for (let i = 0; i < tokens.length; i++) {
    if (used[i]) continue;
    const t = tokens[i].trim();
    const low = t.toLowerCase();
    if (low === 'plus' || low === 'gpt-plus' || low === 'chatgpt-plus') {
      item.openaiPlan = 'plus';
      if (!forcedPlatform) item.platform = 'chatgpt';
      used[i] = true;
      continue;
    }
    if (low === 'max' || low === 'claude-max' || low === 'claude max' || low === 'max5x' || low === 'max20x') {
      item.openaiPlan = 'max';
      if (!forcedPlatform) item.platform = 'claude';
      used[i] = true;
      continue;
    }
    if (low === 'claude-pro' || low === 'claude pro') {
      item.openaiPlan = 'pro';
      if (!forcedPlatform) item.platform = 'claude';
      used[i] = true;
      continue;
    }
    if (low === 'team' || low === 'chatgpt-team' || low === 'claude-team') {
      item.openaiPlan = 'team';
      if (!forcedPlatform && low === 'claude-team') item.platform = 'claude';
      else if (!forcedPlatform && item.platform !== 'claude') item.platform = 'chatgpt';
      used[i] = true;
      continue;
    }
    if (low === 'pro' && (item.platform === 'chatgpt' || item.platform === 'claude')) {
      item.openaiPlan = 'pro';
      used[i] = true;
      continue;
    }
    if (low === 'free' && (item.platform === 'chatgpt' || item.platform === 'claude')) {
      item.openaiPlan = 'free';
      used[i] = true;
      continue;
    }
    if (!item.regYear && YEAR_REGEX.test(t)) {
      item.regYear = t;
      used[i] = true;
      continue;
    }
    const dateMatch = t.match(DATE_YEAR_REGEX);
    if (!item.regYear && dateMatch) {
      item.regYear = dateMatch[1];
      used[i] = true;
      continue;
    }
    if (!item.region && KNOWN_REGIONS.has(t)) {
      item.region = t;
      used[i] = true;
      continue;
    }
  }

  // 6. If password was missing, pick first unused token
  if (!item.password) {
    for (let i = 0; i < tokens.length; i++) {
      if (!used[i] && tokens[i].trim().length > 0) {
        item.password = tokens[i].trim();
        used[i] = true;
        break;
      }
    }
  }

  if (!item.password && !item.openaiAccessToken && !item.openaiApiKey) {
    item.isValid = false;
    item.errorReason = '未解析到账号密码或 Token';
    return item;
  }

  return item;
}

export function inspectOpenAiCredential(
  rawTokenOrJson: string,
  rawApiKey: string
): OpenAiInspectResult {
  const res: OpenAiInspectResult = {
    isValid: false,
    errorMessage: '',
    extractedEmail: '',
    detectedPlan: 'free',
    expireAt: '',
    hasAccessToken: false,
    hasApiKey: false,
    apiKeyValid: false,
    apiStatusNote: '',
  };

  const trimmed = (rawTokenOrJson || '').trim();
  const key = (rawApiKey || '').trim();

  if (key) {
    if (OPENAI_API_KEY_REGEX.test(key)) {
      res.hasApiKey = true;
      res.isValid = true;
      res.detectedPlan = 'api';
      res.apiStatusNote = 'API Key 格式有效';
    } else {
      res.errorMessage = 'API Key 格式不合法（应以 sk- 开头）';
    }
  }

  if (!trimmed) {
    if (!res.hasApiKey && !res.errorMessage) {
      res.errorMessage = '未提供 AccessToken / SessionKey / Session JSON 或 API Key';
    }
    return res;
  }

  if (trimmed.toLowerCase().startsWith('sk-ant-sid')) {
    res.hasAccessToken = true;
    res.isValid = true;
    res.apiStatusNote = 'Claude SessionKey 格式有效';
    return res;
  }

  let jwtCandidate = trimmed;
  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed);
      if (obj.accessToken && typeof obj.accessToken === 'string') {
        jwtCandidate = obj.accessToken.trim();
        res.hasAccessToken = true;
        res.isValid = true;
      } else if (obj.access_token && typeof obj.access_token === 'string') {
        jwtCandidate = obj.access_token.trim();
        res.hasAccessToken = true;
        res.isValid = true;
      }
      if (obj.user?.email) res.extractedEmail = String(obj.user.email).trim().toLowerCase();
      if (obj.expires) res.expireAt = String(obj.expires).slice(0, 10);
      const planRaw = String(obj.plan_type || obj.account?.plan_type || '').toLowerCase();
      if (planRaw.includes('pro')) res.detectedPlan = 'pro';
      else if (planRaw.includes('team')) res.detectedPlan = 'team';
      else if (planRaw.includes('plus')) res.detectedPlan = 'plus';
    } catch (e: any) {
      res.errorMessage = `Session JSON 解析失败: ${e.message}`;
      return res;
    }
  }

  if (JWT_TOKEN_REGEX.test(jwtCandidate)) {
    res.hasAccessToken = true;
    res.isValid = true;
    try {
      const b64 = jwtCandidate.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
      const payload = JSON.parse(decodeURIComponent(escape(atob(padded))));
      const profile = payload['https://api.openai.com/profile'];
      if (!res.extractedEmail && profile?.email) {
        res.extractedEmail = String(profile.email).toLowerCase();
      }
      const auth = payload['https://api.openai.com/auth'];
      const pType = String(auth?.chatgpt_plan_type || '').toLowerCase();
      if (pType.includes('pro')) res.detectedPlan = 'pro';
      else if (pType.includes('team')) res.detectedPlan = 'team';
      else if (pType.includes('plus')) res.detectedPlan = 'plus';
      else if (pType.includes('free') && (!res.detectedPlan || res.detectedPlan === 'api')) {
        res.detectedPlan = 'free';
      }
      if (typeof payload.exp === 'number' && payload.exp > 0) {
        res.expireAt = new Date(payload.exp * 1000).toISOString().slice(0, 10);
      }
    } catch {
      // ignore non-standard JWT payload
    }
  } else if (!trimmed.startsWith('{') && !res.hasApiKey) {
    res.errorMessage = 'AccessToken 不是有效的 JWT (eyJ...) 或 Session JSON 格式';
  }

  return res;
}

export function inspectRtJson(rawJson: string): RtJsonInspectResult {
  const empty: RtJsonInspectResult = {
    isValidJson: false,
    errorMessage: '',
    formattedJson: '',
    extractedToken: '',
    extractedEmail: '',
    extractedTier: '',
    isBannedOrForbidden: false,
    banReason: '',
  };

  if (!rawJson || !rawJson.trim()) {
    return { ...empty, errorMessage: '内容为空' };
  }

  const trimmed = rawJson.trim();

  // Plain refresh token string e.g. 1//0g...
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    if (trimmed.startsWith('1//') || trimmed.length >= 24) {
      return {
        ...empty,
        isValidJson: true,
        formattedJson: JSON.stringify(
          {
            token: {
              refresh_token: trimmed,
            },
          },
          null,
          2
        ),
        extractedToken: trimmed,
      };
    }
    return { ...empty, errorMessage: '不是有效的 JSON 或 Refresh Token 格式' };
  }

  try {
    const obj = JSON.parse(trimmed);
    const formatted = JSON.stringify(obj, null, 2);

    const findStringByPriority = (
      node: any,
      orderedKeys: string[],
      validator?: (val: string) => boolean
    ): string => {
      const findForKey = (cur: any, keyLower: string): string => {
        if (!cur || typeof cur !== 'object') return '';
        for (const k of Object.keys(cur)) {
          if (
            k.toLowerCase() === keyLower &&
            typeof cur[k] === 'string' &&
            cur[k].trim() &&
            (!validator || validator(cur[k].trim()))
          ) {
            return cur[k].trim();
          }
        }
        for (const k of Object.keys(cur)) {
          if (typeof cur[k] === 'object' && cur[k] !== null) {
            const sub = findForKey(cur[k], keyLower);
            if (sub) return sub;
          }
        }
        return '';
      };

      for (const key of orderedKeys) {
        const hit = findForKey(node, key.toLowerCase());
        if (hit) return hit;
      }
      return '';
    };

    const token = findStringByPriority(obj, [
      'refresh_token',
      'refreshtoken',
      'oauth_refresh_token',
      'rt',
      'rt_token',
      'rttoken',
    ]);
    const email = findStringByPriority(
      obj,
      [
        'id_token_email',
        'idtokenemail',
        'email',
        'google_email',
        'googleemail',
        'gmail',
        'user_email',
        'useremail',
        'account',
        'username',
      ],
      (v) => EMAIL_REGEX.test(v)
    ).toLowerCase();
    const projectId = findStringByPriority(obj, [
      'project_id',
      'projectid',
      'gcp_project_id',
      'gcpprojectid',
    ]);
    const tier = findStringByPriority(obj, ['tier', 'plan', 'subscription_tier', 'subscription', 'level']);
    const statusStr = findStringByPriority(obj, [
      'status',
      'state',
      'error',
      'ban_reason',
      'disabled_reason',
      'last_error_message',
      'lastErrorMessage',
    ]);

    let isBanned = false;
    let isRegionUnsupported = false;
    let banReason = '';
    if (
      /UNSUPPORTED_LOCATION|REGION_NOT_SUPPORTED|COUNTRY_NOT_SUPPORTED|location\s+is\s+not\s+supported|country\s+is\s+not\s+supported|not\s+available\s+in\s+your\s+(?:country|location|region)/i.test(
        statusStr
      )
    ) {
      isRegionUnsupported = true;
      banReason = statusStr || 'UNSUPPORTED_LOCATION';
    } else if (
      obj.disabled === true ||
      obj.banned === true ||
      obj.forbidden === true ||
      obj.status_code === 403 ||
      obj.statusCode === 403 ||
      /403|forbidden|无权限|封禁|banned|suspended/i.test(statusStr)
    ) {
      isBanned = true;
      banReason = statusStr || '403 / 账号无权限';
    }

    return {
      isValidJson: true,
      errorMessage: '',
      formattedJson: formatted,
      extractedToken: token,
      extractedEmail: email,
      extractedTier: tier,
      extractedProjectId: projectId,
      isBannedOrForbidden: isBanned,
      isRegionUnsupported,
      banReason,
    };
  } catch (err: any) {
    return {
      ...empty,
      errorMessage: err.message || 'JSON 解析失败',
    };
  }
}

function getJsonStringProp(obj: Record<string, any>, ...names: string[]): string {
  for (const name of names) {
    const low = name.toLowerCase();
    for (const k of Object.keys(obj)) {
      if (k.toLowerCase() === low && typeof obj[k] === 'string' && obj[k].trim()) {
        return obj[k].trim();
      }
    }
  }
  return '';
}

function looksLikeDelimitedAccountLine(text: string): boolean {
  return (
    text.includes('----') ||
    text.includes('|') ||
    text.includes('\t') ||
    text.includes('---') ||
    text.includes(';') ||
    text.includes(',') ||
    (text.includes(':') && text.includes('@'))
  );
}

export function parseJsonObjectToImportItem(
  obj: Record<string, any>,
  rawJson: string,
  fileNameHint: string,
  cardCode: string,
  lineNumber: number,
  existingEmails = new Set<string>(),
  totpOffsetSeconds = 0,
  defaultPlatform = 'auto'
): ParsedImportItem {
  const normDefPlat = (defaultPlatform || 'auto').trim().toLowerCase();
  const forcedPlat =
    normDefPlat === 'google' || normDefPlat === 'chatgpt' || normDefPlat === 'claude' || normDefPlat === 'other'
      ? normDefPlat
      : '';

  const accountLine = getJsonStringProp(obj, 'account');
  let item: ParsedImportItem;

  if (accountLine && looksLikeDelimitedAccountLine(accountLine)) {
    item = parseSingleLine(accountLine, lineNumber, existingEmails, totpOffsetSeconds, defaultPlatform);
    item.rawLine = rawJson;
  } else {
    item = {
      lineNumber,
      rawLine: rawJson,
      detectedDelimiter: 'JSON',
      platform: forcedPlat || 'google',
      accountTitle: '',
      email: '',
      password: '',
      recoveryEmail: '',
      recoveryPassword: '',
      twoFaSecret: '',
      twoFaValid: false,
      previewTotp: '',
      regYear: '',
      region: '',
      openaiPlan: 'free',
      openaiAccessToken: '',
      openaiApiKey: '',
      notes: '',
      isValid: true,
      errorReason: '',
      existsInDb: false,
    };
    if (accountLine && EMAIL_REGEX.test(accountLine)) {
      item.email = accountLine.toLowerCase();
    }
  }

  if (!item.email) {
    for (const cand of [
      getJsonStringProp(obj, 'email', 'google_email', 'googleEmail', 'user_email', 'userEmail', 'gmail'),
    ]) {
      if (cand && EMAIL_REGEX.test(cand)) {
        item.email = cand.toLowerCase();
        break;
      }
    }
  }

  if (!item.email && fileNameHint) {
    const m = fileNameHint.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    if (m) item.email = m[0].toLowerCase();
  }

  if (!item.password) {
    const pwd = getJsonStringProp(obj, 'password', 'pwd', 'pass');
    if (pwd) item.password = pwd;
  }

  if (!item.recoveryEmail) {
    const rec = getJsonStringProp(obj, 'recovery_email', 'recoveryEmail', 'backup_email', 'backupEmail');
    if (rec && EMAIL_REGEX.test(rec)) item.recoveryEmail = rec.toLowerCase();
  }

  if (!item.recoveryPassword) {
    const recPwd = getJsonStringProp(obj, 'recovery_password', 'recoveryPassword');
    if (recPwd) item.recoveryPassword = recPwd;
  }

  if (!item.twoFaSecret) {
    const rawTwoFa = getJsonStringProp(
      obj,
      'two_fa_secret',
      'twoFaSecret',
      'two_fa',
      'twoFa',
      '2fa',
      'totp_secret',
      'totpSecret'
    );
    if (rawTwoFa) {
      const check = inspectTotpSecret(rawTwoFa, totpOffsetSeconds);
      if (check.isValid) {
        item.twoFaSecret = check.normalizedSecret;
        item.twoFaValid = true;
        item.previewTotp = check.currentCode;
      }
    }
  }

  if (!item.regYear) {
    const yr = getJsonStringProp(obj, 'reg_year', 'regYear');
    if (yr) item.regYear = yr;
  }

  if (!item.region) {
    const reg = getJsonStringProp(obj, 'region', 'country');
    if (reg) item.region = reg;
  }

  const rtInspect = inspectRtJson(rawJson);
  const clientId = getJsonStringProp(obj, 'client_id', 'clientId');
  const projectId = rtInspect.extractedProjectId || getJsonStringProp(obj, 'project_id', 'projectId');
  const hasGoogleOAuthShape = Boolean(
    rtInspect.extractedToken || clientId || projectId || Object.prototype.hasOwnProperty.call(obj, 'enable_credit')
  );

  if (hasGoogleOAuthShape) {
    item.rtJson = rtInspect.isValidJson && rtInspect.formattedJson ? rtInspect.formattedJson : rawJson;
    item.rtToken = rtInspect.extractedToken;
    item.rtEmailMatch = rtInspect.extractedEmail || item.email;
    item.rtTier = rtInspect.extractedTier;
    item.gcpProjectId = projectId;
    if (rtInspect.isRegionUnsupported || rtInspect.isBannedOrForbidden) {
      item.rtStatus = 'banned';
    } else if (item.rtToken) {
      item.rtStatus = 'valid';
    } else {
      item.rtStatus = 'none';
    }
  } else {
    const oaiInspect = inspectOpenAiCredential(
      rawJson,
      getJsonStringProp(obj, 'api_key', 'apiKey')
    );
    if (oaiInspect.isValid && (oaiInspect.detectedPlan !== 'free' || oaiInspect.extractedEmail)) {
      if (!item.email && oaiInspect.extractedEmail) item.email = oaiInspect.extractedEmail;
      if (oaiInspect.detectedPlan) item.openaiPlan = oaiInspect.detectedPlan;
      const accTok = getJsonStringProp(obj, 'accessToken', 'access_token');
      if (accTok) item.openaiAccessToken = accTok;
      if (!forcedPlat) {
        item.platform = accTok.toLowerCase().startsWith('sk-ant-') ? 'claude' : 'chatgpt';
      }
    }
  }

  if (forcedPlat) {
    item.platform = forcedPlat;
  } else if (!item.platform) {
    item.platform = 'google';
  }

  item.sourceFileName = fileNameHint;
  item.extractCode = (cardCode || '').trim();
  item.detectedDelimiter = item.extractCode ? 'ZIP+RT' : item.rtToken ? 'JSON+RT' : 'JSON';

  const jsonNotes = getJsonStringProp(obj, 'notes');
  if (jsonNotes) {
    item.notes = item.notes ? `${item.notes} | ${jsonNotes}` : jsonNotes;
  }
  if (item.extractCode) {
    const codeNote = `提取码: ${item.extractCode}`;
    if (!item.notes) item.notes = codeNote;
    else if (!item.notes.toLowerCase().includes(item.extractCode.toLowerCase())) {
      item.notes = `${item.notes} | ${codeNote}`;
    }
  }

  const pKey = `${(item.platform || 'google').toLowerCase()}:${item.email}`;
  item.existsInDb = Boolean(
    item.email &&
      (existingEmails.has(pKey) || (item.platform === 'google' && existingEmails.has(item.email)))
  );

  const hasOpenAiFallback =
    (item.platform === 'chatgpt' || item.platform === 'claude') &&
    Boolean(item.openaiApiKey || item.openaiAccessToken);
  const hasRtFallback = Boolean(item.rtToken || item.rtJson);

  if (!item.email) {
    item.isValid = false;
    item.errorReason = 'JSON 中未找到有效邮箱';
  } else if (!item.password && !hasOpenAiFallback && !hasRtFallback) {
    item.isValid = false;
    item.errorReason = '未解析到密码或有效 RT / Token';
  } else {
    item.isValid = true;
    item.errorReason = '';
  }

  return item;
}

export function tryParseJsonTextToImportItems(
  rawText: string,
  fileNameHint = '粘贴JSON',
  cardCode = '',
  existingEmails = new Set<string>(),
  totpOffsetSeconds = 0,
  defaultPlatform = 'auto',
  startLineNumber = 0
): { ok: boolean; items: ParsedImportItem[]; errorMessage: string; nextLineNumber: number } {
  const items: ParsedImportItem[] = [];
  let lineCounter = startLineNumber;

  if (!rawText || !rawText.trim()) {
    return { ok: false, items, errorMessage: 'JSON 内容为空', nextLineNumber: lineCounter };
  }

  try {
    const parsed = JSON.parse(rawText.trim());
    if (Array.isArray(parsed)) {
      parsed.forEach((el, i) => {
        if (el && typeof el === 'object' && !Array.isArray(el)) {
          lineCounter++;
          items.push(
            parseJsonObjectToImportItem(
              el,
              JSON.stringify(el, null, 2),
              `${fileNameHint}[${i + 1}]`,
              cardCode,
              lineCounter,
              existingEmails,
              totpOffsetSeconds,
              defaultPlatform
            )
          );
        }
      });
      return { ok: items.length > 0, items, errorMessage: items.length > 0 ? '' : 'JSON 数组内无有效对象', nextLineNumber: lineCounter };
    }

    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.accounts)) {
      parsed.accounts.forEach((el: any, i: number) => {
        if (el && typeof el === 'object' && !Array.isArray(el)) {
          lineCounter++;
          items.push(
            parseJsonObjectToImportItem(
              el,
              JSON.stringify(el, null, 2),
              `${fileNameHint}[${i + 1}]`,
              cardCode,
              lineCounter,
              existingEmails,
              totpOffsetSeconds,
              defaultPlatform
            )
          );
        }
      });
      return { ok: items.length > 0, items, errorMessage: items.length > 0 ? '' : 'accounts 数组内无有效对象', nextLineNumber: lineCounter };
    }

    if (parsed && typeof parsed === 'object') {
      lineCounter++;
      items.push(
        parseJsonObjectToImportItem(
          parsed,
          rawText,
          fileNameHint,
          cardCode,
          lineCounter,
          existingEmails,
          totpOffsetSeconds,
          defaultPlatform
        )
      );
      return { ok: true, items, errorMessage: '', nextLineNumber: lineCounter };
    }

    return { ok: false, items, errorMessage: 'JSON 根节点不是对象或数组', nextLineNumber: lineCounter };
  } catch (err: any) {
    return {
      ok: false,
      items,
      errorMessage: err?.message || 'JSON 解析失败',
      nextLineNumber: lineCounter,
    };
  }
}
