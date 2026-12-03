export interface AccountDto {
  id: number;
  platform: 'google' | 'chatgpt' | 'claude' | 'other' | string;
  accountTitle: string;
  groupName: string;
  email: string;
  password: string;
  recoveryEmail: string;
  recoveryPassword: string;
  twoFaSecret: string;
  backupCodes: string;

  // OpenAI / ChatGPT / Claude account fields
  openaiPlan: 'free' | 'plus' | 'pro' | 'max' | 'team' | 'api' | 'banned' | string;
  openaiAuthType: 'password' | 'google_sso' | 'microsoft_sso' | 'apple_sso' | 'email_magic' | 'session_key' | string;
  openaiAccessToken: string;
  openaiApiKey: string;
  openaiPlanExpireAt: string;
  openaiNotes: string;

  // Account / Google subscription plan (e.g. 6/12/24m Pixel, 18m Jio, 12m student free, Ultra)
  subscriptionPlan: string;

  regYear: string;
  region: string;
  phone: string;
  batchTag: string;
  tags: string;
  notes: string;

  securityStatus: 'unmodified' | 'partial' | 'secured' | string;
  secPwdChanged: boolean;
  secRecoveryChanged: boolean;
  sec2faReset: boolean;
  secDevicesCleared: boolean;
  securityUpdatedAt: string;

  rtStatus: 'none' | 'valid' | 'expired' | 'banned' | string;
  rtTier: string;
  rtJson: string;
  rtToken: string;
  rtEmailMatch: string;
  rtUpdatedAt: string;

  // Account & Game issue marking ("有些游戏是有问题的有些被封了，有些被盗了，现在没办法标记")
  accountStatus: 'normal' | 'banned' | 'stolen' | 'game_issue' | 'risk' | string;
  gameTags: string;
  issueNotes: string;

  gcpStatus:
    | 'none'
    | 'console_only'
    | 'normal'
    | 'trial_300'
    | 'card_failed'
    | 'billing_suspended'
    | 'project_suspended'
    | 'quota_limited'
    | 'region_unsupported'
    | 'other_issue'
    | string;
  gcpProjectId: string;
  gcpExpiryDate: string;
  gcpNotes: string;

  saleStatus: 'in_stock' | 'warming' | 'self_use' | 'sold' | 'disabled' | string;
  saleType: string;
  buyerInfo: string;
  costPrice: number | null;
  salePrice: number | null;
  soldAt: string;
  saleNotes: string;
  deliverySnapshot: string;

  browserProxy: string;
  browserLang: string;
  googleProxyEnabled?: boolean;
  browserLastOpenedAt: string;
  browserOpenCount: number;
  fingerprintJson?: string;
  fingerprint?: BrowserFingerprintDto;

  createdAt: string;
  updatedAt: string;

  currentTotp: string;
  nextTotp: string;
  historyCount: number;
  browserRunning: boolean;
  browserProfileExists: boolean;
  gcpChecking?: boolean;
}

export interface CredentialHistoryDto {
  id: number;
  accountId: number;
  fieldName: string;
  oldValue: string;
  newValue: string;
  changeNote: string;
  changedAt: string;
}

export interface ParsedImportItem {
  lineNumber: number;
  rawLine: string;
  detectedDelimiter: string;
  platform?: string;
  accountTitle?: string;
  email: string;
  password: string;
  recoveryEmail: string;
  recoveryPassword: string;
  twoFaSecret: string;
  previewTotp: string;
  twoFaValid: boolean;
  regYear: string;
  region: string;
  openaiPlan?: string;
  openaiAccessToken?: string;
  openaiApiKey?: string;
  rtJson?: string;
  rtToken?: string;
  rtStatus?: string;
  rtTier?: string;
  rtEmailMatch?: string;
  gcpProjectId?: string;
  extractCode?: string;
  sourceFileName?: string;
  notes: string;
  isValid: boolean;
  errorReason: string;
  existsInDb: boolean;
}

export interface ArchiveFilePayload {
  fileName: string;
  base64Content: string;
}

export interface ArchiveImportPreviewResult {
  items: ParsedImportItem[];
  archiveNames: string[];
  extractedAtRaw: string;
  extractedAtLocal: string;
  extractedAtInput: string;
  readmeSuccessCount: number | null;
  readmeFailedCount: number | null;
  jsonFileCount: number;
  rtCount: number;
  extractCodeCount: number;
  warnings: string[];
}

export interface BatchImportRequest {
  items: ParsedImportItem[];
  duplicateStrategy: 'skip' | 'fill_empty' | 'overwrite';
  defaultPlatform?: string;
  groupName?: string;
  batchTag: string;
  defaultCostPrice: number | null;
  defaultSalePrice?: number | null;
  initialSaleStatus?: string;
  defaultNotes?: string;
  customCreatedAt?: string;
}

export interface AdvancedBatchUpdateRequest {
  ids: number[];

  updateGroupName?: boolean;
  groupName?: string;

  updateBatchTag?: boolean;
  batchTag?: string;

  updateCreatedAt?: boolean;
  createdAt?: string;

  updateCostPrice?: boolean;
  costPrice?: number | null;

  updateSalePrice?: boolean;
  salePrice?: number | null;

  updateNotes?: boolean;
  notesMode?: 'append' | 'overwrite' | 'clear';
  notes?: string;

  updateProxy?: boolean;
  proxyMode?: 'uniform' | 'list_1to1' | 'list_round_robin' | 'clear';
  proxyText?: string;

  updateBrowserLang?: boolean;
  browserLang?: string;

  updateRegion?: boolean;
  region?: string;

  updateRegYear?: boolean;
  regYear?: string;

  updateSaleStatus?: boolean;
  saleStatus?: string;

  updateBuyerInfo?: boolean;
  buyerInfo?: string;

  updateSecurityStatus?: boolean;
  securityStatus?: string;

  updateAccountStatus?: boolean;
  accountStatus?: string;
  issueNotes?: string;

  updateGameTags?: boolean;
  gameTagsMode?: 'append' | 'overwrite' | 'clear';
  gameTags?: string;

  updatePlatform?: boolean;
  platform?: string;

  updateOpenaiPlan?: boolean;
  openaiPlan?: string;

  updateGcpStatus?: boolean;
  gcpStatus?: string;

  updateRtStatus?: boolean;
  rtStatus?: string;

  updateSubscriptionPlan?: boolean;
  subscriptionPlan?: string;

  updatePassword?: boolean;
  password?: string;

  updateRecoveryEmail?: boolean;
  recoveryEmail?: string;

  updateRecoveryPassword?: boolean;
  recoveryPassword?: string;
}

export interface AccountGroupDto {
  name: string;
  color: string;
}

export interface OpenAiInspectResult {
  isValid: boolean;
  errorMessage: string;
  extractedEmail: string;
  detectedPlan: string;
  expireAt: string;
  hasAccessToken: boolean;
  hasApiKey: boolean;
  apiKeyValid: boolean;
  apiStatusNote: string;
  updatedAccount?: AccountDto;
}

export interface BatchImportResult {
  inserted: number;
  updated: number;
  skipped: number;
  failed: number;
  warnings: string[];
  rtAttachedAccountIds?: number[];
}

export type MultiAccountSeparatorStyle = 'blank_line' | 'numbered_blank' | 'divider' | 'compact';

export interface QuickSaleRequest {
  accountIds: number[];
  saleType: string;
  buyerInfo: string;
  salePrice: number | null;
  saleNotes: string;
  exportTemplate: string;
  markAsSold: boolean;
  multiAccountStyle?: MultiAccountSeparatorStyle;
}

export interface QuickSaleResult {
  updatedCount: number;
  exportText: string;
}

export interface RtJsonInspectResult {
  isValidJson: boolean;
  errorMessage: string;
  formattedJson: string;
  extractedToken: string;
  extractedEmail: string;
  extractedTier: string;
  extractedProjectId?: string;
  isBannedOrForbidden?: boolean;
  isRegionUnsupported?: boolean;
  banReason?: string;
}

export interface RtBatchImportResult {
  matchedCount: number;
  unmatchedCount: number;
  sourceDescription?: string;
  unmatchedItems: string[];
  matchedAccountIds?: number[];
}

export interface TotpBatchItem {
  id: number;
  currentTotp: string;
  nextTotp: string;
  browserRunning: boolean;
}

export interface TotpRefreshPayload {
  remainingSeconds: number;
  serverUnixSeconds: number;
  codes: TotpBatchItem[];
  runningBrowserIds: number[];
  gcpCheckingIds?: number[];
}

export interface KernelEngineStatusDto {
  installed: boolean;
  path: string;
  majorVersion: number;
  dir?: string;
  configuredInvalid?: boolean;
}

export interface BrowserKernelsStatusMap {
  chrome: KernelEngineStatusDto;
  edge: KernelEngineStatusDto;
  fp_chromium: KernelEngineStatusDto;
  camoufox: KernelEngineStatusDto;
}

export interface AppSettingsDto {
  authMode: 'dpapi' | 'password';
  isUnlocked: boolean;
  totpOffsetSeconds: number;
  defaultExportTemplate: string;
  smartTotpCopy: boolean;
  maskSensitiveFields: boolean;
  maskEmailAccount?: boolean;
  dataDirectory: string;
  dbFilePath: string;

  preferredBrowser: 'auto' | 'builtin_fp' | 'camoufox' | 'fp_chromium' | 'edge' | 'chrome' | 'custom' | string;
  customBrowserPath: string;
  camoufoxPath?: string;
  defaultStartUrl: string;
  defaultBrowserLang: string;
  detectedChromePath: string;
  detectedEdgePath: string;
  detectedCamoufoxPath?: string;
  detectedFpChromiumPath?: string;
  kernelStatus?: BrowserKernelsStatusMap;
  autoCheckGcpOnWarmup: boolean;
  urlInterceptionEnabled?: boolean;
  enableGoogleQrSmsHelper?: boolean;
  googleQrSmsHelperDir?: string;
  googleProxyEnabled?: boolean;
  autoProbeGeoOnLaunch?: boolean;

  oauthClientId: string;
  oauthClientSecret: string;
  oauthScopes: string;

  customGroups?: AccountGroupDto[];
  customSubscriptions?: SubscriptionPlanPreset[];
}

export interface BackupFileInfoDto {
  fileName: string;
  fullPath: string;
  sizeBytes: number;
  createdAt: string;
}

export interface BrowserFingerprintDto {
  enabled: boolean;
  seed: string;
  os: string;
  platformVersion: string;
  uaBuildPatch: string;
  webglVendor: string;
  webglRenderer: string;
  gpuShortLabel: string;
  cpuCores: number;
  memoryGb: number;
  screenWidth: number;
  screenHeight: number;
  timezoneMode: 'auto_proxy' | 'match_region' | 'custom' | string;
  timezone: string;
  locale: string;
  canvasNoise: boolean;
  webglNoise: boolean;
  audioNoise: boolean;
  clientRectsNoise: boolean;
  webrtcPolicy: 'proxy_only' | 'disable' | 'default' | string;
  lastExitIp: string;
  kernelMode?: 'default' | 'chrome' | 'camoufox' | 'fp_chromium' | string;
}

export interface GpuPresetItem {
  vendor: string;
  renderer: string;
  shortLabel: string;
}

export interface BrowserLaunchResult {
  accountId: number;
  email: string;
  browserExe: string;
  engineUsed?: string;
  fingerprintSummary?: string;
  profileDir: string;
  targetUrl: string;
  proxyUsed: string;
  updatedAccount?: AccountDto;
}

export interface BrowserProfileStatsDto {
  accountId: number;
  profileDir: string;
  exists: boolean;
  isRunning: boolean;
  sizeBytes: number;
  hasLegacyChromeCookies?: boolean;
  hasFpWebViewProfile?: boolean;
  hasCamoufoxProfile?: boolean;
  camoufoxProfileDir?: string;
}

export interface BuiltInOAuthResult {
  success: boolean;
  canceled?: boolean;
  errorMessage: string;
  rawTokenJson: string;
  authorizedEmail?: string;
  updatedAccount?: AccountDto;
}

export interface OAuthAutoStatusEvent {
  accountId: number;
  email: string;
  message: string;
  isWarning?: boolean;
}

export interface FetchAccountRegionResult {
  accountId: number;
  email: string;
  success: boolean;
  canceled?: boolean;
  loginRequired?: boolean;
  needsManualVerification?: boolean;
  detectedRegion: string;
  isUnsupportedAntigravityRegion?: boolean;
  canonicalUnsupportedRegion?: string;
  errorMessage: string;
  updatedAccount?: AccountDto;
}

export interface RegionAutoStatusEvent {
  accountId: number;
  email: string;
  message: string;
  isWarning?: boolean;
}

export interface GcpInspectResult {
  accountId: number;
  email: string;
  success: boolean;
  loginRequired: boolean;
  skippedBecauseRunning: boolean;
  detectedStatus: string;
  detectedProjectId: string;
  detectedBillingId: string;
  detectedExpiryDate: string;
  detectedRtStatus?: string;
  detectedRtTier?: string;
  detectedRegion?: string;
  summaryNote: string;
  errorMessage: string;
  autoTriggered: boolean;
  updatedAccount?: AccountDto;
}

export interface BatchGcpInspectResult {
  totalRequested: number;
  successCount: number;
  loginRequiredCount: number;
  failedCount: number;
  timeoutCount?: number;
  results: GcpInspectResult[];
}

export interface TotpPreviewResult {
  normalizedSecret: string;
  isValid: boolean;
  currentTotp: string;
  nextTotp: string;
  remainingSeconds: number;
  errorMessage: string;
}

export interface StatusMeta {
  label: string;
  shortLabel?: string;
  badgeClass: string;
  dotClass: string;
}

export interface SubscriptionPlanPreset {
  key: string;
  label: string;
  shortLabel: string;
  badgeClass: string;
  dotClass: string;
  icon?: string;
  color?: string;
  isCustom?: boolean;
}

export interface GroupColorStyle {
  label: string;
  pill: string;
  active: string;
  dot: string;
}

export interface FormattedStockInTime {
  shortText: string;
  dateOnly: string;
  ageDays: number;
  ageBadge: string;
  isToday: boolean;
  targetDays: number;
  isScanQrWarming: boolean;
  isMature: boolean;
  remainingDays: number;
  remainingHours: number;
  remainingText: string;
  passedHours: number;
  isMature7d: boolean;
  remainingTo7d: number;
  fullTitle: string;
}

export type PlatformFilter = 'all' | 'google' | 'chatgpt' | 'claude' | 'other';
export type InventoryBucket = 'in_stock' | 'warming' | 'self_use' | 'sold' | 'off_shelf';
export type InventoryFilter = InventoryBucket[]; // [] = 全部库存
export type GroupFilter = string[]; // [] = 全部组; '_ungrouped' or groupName
export type SecurityFilterValue = 'unmodified' | 'partial' | 'secured';
export type SecurityFilter = SecurityFilterValue[]; // [] = 全部安全状态
export type HealthFilterValue = 'normal' | 'any_issue' | 'banned' | 'stolen' | 'game_issue' | 'risk';
export type HealthFilter = HealthFilterValue[]; // [] = 全部健康状态
export type GoogleCapFilterValue =
  | 'rt_valid_200'
  | 'gcp_trial_300'
  | 'rt_valid'
  | 'pending_403_test'
  | 'validation_required'
  | 'region_unsupported'
  | 'restricted_403'
  | 'timeout'
  | 'no_rt';
export type GoogleCapFilter = GoogleCapFilterValue[]; // [] = 全部 Google 状态
export type ChatGptCapFilterValue =
  | 'plus'
  | 'pro'
  | 'max'
  | 'team'
  | 'has_apikey'
  | 'has_token'
  | 'free'
  | 'banned';
export type ChatGptCapFilter = ChatGptCapFilterValue[]; // [] = 全部 GPT / Claude 状态
export type TimeFilter =
  | 'all'
  | 'under_7d'
  | 'over_7d'
  | 'today'
  | '3d'
  | '7d'
  | '30d'
  | 'older_30d';

export type SubscriptionFilterValue =
  | 'has_sub'
  | 'no_sub'
  | 'pixel_any'
  | 'pixel_6m'
  | 'pixel_12m'
  | 'pixel_24m'
  | 'jio_18m'
  | 'student_12m'
  | 'ultra'
  | 'google_one'
  | string;
export type SubscriptionFilter = SubscriptionFilterValue[]; // [] = 全部订阅
export type SortOption =
  | 'newest'
  | 'oldest'
  | 'updated_desc'
  | 'sold_desc'
  | 'reg_year_asc'
  | 'reg_year_desc'
  | 'running_first'
  | 'recent_open'
  | 'least_recent_open'
  | 'open_count_desc'
  | 'open_count_asc'
  | 'cost_desc'
  | 'cost_asc'
  | 'sale_desc'
  | 'sale_asc'
  | 'profit_desc'
  | 'rt_gcp_tier'
  | 'ai_plan_desc'
  | 'plan_expire_asc'
  | 'twofa_first'
  | 'health_issue_first'
  | 'health_normal_first'
  | 'security_asc'
  | 'security_desc'
  | 'group_asc'
  | 'batch_asc'
  | 'region_asc'
  | 'email_asc'
  | 'email_desc'
  | 'email_domain_asc';
export type ViewMode = 'table' | 'cards';
