import { AccountDto, createEmptyAccount } from '../types';
import { getCurrentAndNextCode } from './totpService';

// Comprehensive realistic name datasets for plausible personas
const FIRST_NAMES_MALE_EN = [
  'Liam', 'Noah', 'Oliver', 'James', 'Elijah', 'William', 'Henry', 'Lucas', 'Benjamin', 'Theodore',
  'Mateo', 'Levi', 'Sebastian', 'Daniel', 'Jack', 'Michael', 'Alexander', 'Owen', 'Asher', 'Samuel',
  'Ethan', 'Leo', 'Jackson', 'Mason', 'Ezra', 'John', 'Hudson', 'Luca', 'David', 'Joseph',
  'Wyatt', 'Carter', 'Julian', 'Luke', 'Grayson', 'Isaac', 'Jayden', 'Gabriel', 'Anthony', 'Dylan',
  'Thomas', 'Charles', 'Christopher', 'Jaxon', 'Maverick', 'Josiah', 'Isaiah', 'Andrew', 'Elias', 'Joshua',
  'Nathan', 'Caleb', 'Ryan', 'Adrian', 'Miles', 'Eli', 'Nolan', 'Christian', 'Aaron', 'Cameron',
  'Colton', 'Luca', 'Landon', 'Hunter', 'Jonathan', 'Connor', 'Santiago', 'Jeremiah', 'Ezekiel', 'Angel'
];

const FIRST_NAMES_FEMALE_EN = [
  'Olivia', 'Emma', 'Charlotte', 'Amelia', 'Sophia', 'Isabella', 'Ava', 'Mia', 'Evelyn', 'Harper',
  'Luna', 'Camila', 'Gianna', 'Elizabeth', 'Eleanor', 'Ella', 'Abigail', 'Sofia', 'Avery', 'Hazel',
  'Emily', 'Chloe', 'Layla', 'Penelope', 'Nora', 'Lily', 'Grace', 'Violet', 'Aurora', 'Riley',
  'Zoey', 'Stella', 'Victoria', 'Hannah', 'Maya', 'Leah', 'Daisy', 'Audrey', 'Lillian', 'Ellie',
  'Claire', 'Lucy', 'Anna', 'Paisley', 'Skylar', 'Naomi', 'Sadie', 'Caroline', 'Genesis', 'Kennedy',
  'Samantha', 'Allison', 'Maya', 'Sarah', 'Madelyn', 'Serenity', 'Autumn', 'Elena', 'Hailey', 'Eva'
];

const LAST_NAMES_EN = [
  'Smith', 'Johnson', 'Williams', 'Brown', 'Jones', 'Garcia', 'Miller', 'Davis', 'Rodriguez', 'Martinez',
  'Hernandez', 'Lopez', 'Gonzalez', 'Wilson', 'Anderson', 'Thomas', 'Taylor', 'Moore', 'Jackson', 'Martin',
  'Lee', 'Perez', 'Thompson', 'White', 'Harris', 'Sanchez', 'Clark', 'Ramirez', 'Lewis', 'Robinson',
  'Walker', 'Young', 'Allen', 'King', 'Wright', 'Scott', 'Torres', 'Nguyen', 'Hill', 'Flores',
  'Green', 'Adams', 'Nelson', 'Baker', 'Hall', 'Rivera', 'Campbell', 'Mitchell', 'Carter', 'Roberts',
  'Gomez', 'Phillips', 'Evans', 'Turner', 'Diaz', 'Parker', 'Cruz', 'Edwards', 'Collins', 'Reyes',
  'Stewart', 'Morris', 'Morales', 'Murphy', 'Cook', 'Rogers', 'Gutierrez', 'Ortiz', 'Morgan', 'Cooper'
];

const FIRST_NAMES_JP = [
  'Haruto', 'Riku', 'Souta', 'Ren', 'Minato', 'Yuto', 'Hinata', 'Yuma', 'Kaito', 'Taiga',
  'Yua', 'Hina', 'Yui', 'Aoi', 'Mio', 'Koharu', 'Rin', 'Sakura', 'Akari', 'Nanami'
];

const LAST_NAMES_JP = [
  'Sato', 'Suzuki', 'Takahashi', 'Tanaka', 'Watanabe', 'Ito', 'Yamamoto', 'Nakamura', 'Kobayashi', 'Kato',
  'Yoshida', 'Yamada', 'Sasaki', 'Yamaguchi', 'Saito', 'Matsumoto', 'Inoue', 'Kimura', 'Hayashi', 'Shimizu'
];

const FIRST_NAMES_DE = [
  'Ben', 'Paul', 'Jonas', 'Leon', 'Finn', 'Noah', 'Elias', 'Luis', 'Lukas', 'Felix',
  'Mia', 'Emma', 'Hanna', 'Sofia', 'Lina', 'Ella', 'Marie', 'Mila', 'Clara', 'Lea'
];

const LAST_NAMES_DE = [
  'Mueller', 'Schmidt', 'Schneider', 'Fischer', 'Weber', 'Meyer', 'Wagner', 'Becker', 'Schulz', 'Hoffmann',
  'Schaefer', 'Koch', 'Bauer', 'Richter', 'Klein', 'Wolf', 'Schroeder', 'Neumann', 'Schwarz', 'Zimmermann'
];

const BASE32_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

// Cryptographically secure or high-entropy random integer [min, max] inclusive
function getRandomInt(min: number, max: number): number {
  if (typeof window !== 'undefined' && window.crypto && window.crypto.getRandomValues) {
    const range = max - min + 1;
    const array = new Uint32Array(1);
    window.crypto.getRandomValues(array);
    return min + (array[0] % range);
  }
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function getRandomItem<T>(items: T[]): T {
  return items[getRandomInt(0, items.length - 1)];
}

export function generateRandomBase32Secret(length: 16 | 32 = 16): string {
  let result = '';
  for (let i = 0; i < length; i++) {
    result += BASE32_CHARS[getRandomInt(0, BASE32_CHARS.length - 1)];
  }
  return result;
}

export function generateCleanRandomUsername(baseNameOrEmail?: string): string {
  let baseName = '';
  if (baseNameOrEmail) {
    let clean = baseNameOrEmail.trim().toLowerCase();
    const at = clean.indexOf('@');
    if (at > 0) clean = clean.slice(0, at);
    clean = clean.replace(/[^a-z]/g, '');
    if (clean.length >= 3 && clean.length <= 14) {
      baseName = clean;
    }
  }

  if (!baseName) {
    const fn = getRandomItem(FIRST_NAMES_MALE_EN.concat(FIRST_NAMES_FEMALE_EN)).toLowerCase();
    const ln = getRandomItem(LAST_NAMES_EN).toLowerCase();
    const style = getRandomInt(0, 2);
    baseName = style === 0 ? `${fn}${ln}` : style === 1 ? `${fn[0]}${ln}` : `${fn}${ln.slice(0, 3)}`;
  }

  const num = getRandomInt(10000, 99999);
  return `${baseName}${num}`;
}

export function generateStrongPassword(
  length = 14,
  includeSymbols = true
): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // Exclude ambiguous I, O
  const lower = 'abcdefghijkmnopqrstuvwxyz'; // Exclude ambiguous l
  const digits = '23456789'; // Exclude ambiguous 0, 1
  const symbols = '!@#$%&*+?='; // Exclude hyphen '-' and underscore '_' to prevent customer/Google signup issues

  // Ensure at least one from each required set
  const pwdChars = [
    upper[getRandomInt(0, upper.length - 1)],
    lower[getRandomInt(0, lower.length - 1)],
    lower[getRandomInt(0, lower.length - 1)],
    digits[getRandomInt(0, digits.length - 1)],
    digits[getRandomInt(0, digits.length - 1)],
  ];

  if (includeSymbols) {
    pwdChars.push(symbols[getRandomInt(0, symbols.length - 1)]);
  }

  const allAvailable = upper + lower + digits + (includeSymbols ? symbols : '');
  while (pwdChars.length < length) {
    pwdChars.push(allAvailable[getRandomInt(0, allAvailable.length - 1)]);
  }

  // Shuffle Fisher-Yates
  for (let i = pwdChars.length - 1; i > 0; i--) {
    const j = getRandomInt(0, i);
    [pwdChars[i], pwdChars[j]] = [pwdChars[j], pwdChars[i]];
  }

  return pwdChars.join('');
}

export interface GeneratorOptions {
  platform?: 'google' | 'chatgpt' | 'claude' | 'other';
  region?: string; // 'US' | 'UK' | 'JP' | 'DE' | ...
  count?: number;
  domain?: string; // '@gmail.com' | '@outlook.com' | ...
  usernamePattern?: 'natural' | 'dot' | 'underscore' | 'compact' | 'custom_prefix';
  customPrefix?: string;
  passwordLength?: number;
  includeSymbols?: boolean;
  generateTwoFa?: boolean;
  twoFaLength?: 16 | 32;
  generateRecoveryEmail?: boolean;
  recoveryDomain?: string;
  groupName?: string;
  batchTag?: string;
  proxy?: string;
  saleStatus?: 'in_stock' | 'warming' | 'self_use';
  genderPreference?: 'any' | 'male' | 'female';
  browserLang?: string;
}

export interface GeneratedAccountResult {
  account: AccountDto;
  firstName: string;
  lastName: string;
  birthYear: number;
  birthMonth: number;
  birthDay: number;
  birthDateStr: string;
  gender: 'male' | 'female' | 'unspecified';
  genderLabel: string;
  currentTotp: string;
  nextTotp: string;
  remainingSeconds: number;
}

export function generateAccountPersona(opts: GeneratorOptions = {}): GeneratedAccountResult {
  const platform = opts.platform || 'google';
  const region = (opts.region || 'US').toUpperCase();
  const domain = opts.domain || '@gmail.com';
  const usernamePattern = opts.usernamePattern || 'natural';
  const passwordLength = opts.passwordLength || 14;
  const includeSymbols = opts.includeSymbols !== false;
  // 2FA must be issued by Google during registration, so default to false
  const generateTwoFa = opts.generateTwoFa === true;
  const twoFaLength = opts.twoFaLength || 16;
  const generateRecoveryEmail = opts.generateRecoveryEmail === true;
  const recoveryDomain = opts.recoveryDomain || '@outlook.com';
  const genderPref = opts.genderPreference || 'any';

  // Pick gender
  const isFemale =
    genderPref === 'female' ? true : genderPref === 'male' ? false : getRandomInt(0, 1) === 1;
  const gender: 'male' | 'female' = isFemale ? 'female' : 'male';
  const genderLabel = isFemale ? '女 (Female)' : '男 (Male)';

  // Pick names based on region
  let firstName = '';
  let lastName = '';
  if (region === 'JP' || region === 'JAPAN') {
    firstName = getRandomItem(FIRST_NAMES_JP);
    lastName = getRandomItem(LAST_NAMES_JP);
  } else if (region === 'DE' || region === 'GERMANY') {
    firstName = getRandomItem(FIRST_NAMES_DE);
    lastName = getRandomItem(LAST_NAMES_DE);
  } else {
    firstName = isFemale ? getRandomItem(FIRST_NAMES_FEMALE_EN) : getRandomItem(FIRST_NAMES_MALE_EN);
    lastName = getRandomItem(LAST_NAMES_EN);
  }

  // Construct email username
  const fnLower = firstName.toLowerCase();
  const lnLower = lastName.toLowerCase();
  const randomNum2 = getRandomInt(10, 99);
  const randomNum3 = getRandomInt(100, 999);
  const randomNum4 = getRandomInt(1000, 9999);

  let usernamePrefix = '';
  switch (usernamePattern) {
    case 'compact':
      usernamePrefix = `${fnLower[0]}${lnLower}${getRandomInt(10000, 99999)}`;
      break;
    case 'custom_prefix': {
      const pfx = (opts.customPrefix || 'warm').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
      usernamePrefix = `${pfx}${randomNum4}${fnLower}`;
      break;
    }
    case 'dot':
    case 'underscore':
    case 'natural':
    default: {
      const randomNum5 = getRandomInt(10000, 99999);
      // Clean letters and numbers only — strictly NO symbols (. or _) to prevent Google rejection
      const styles = [
        `${fnLower}${lnLower}${randomNum4}`,
        `${fnLower[0]}${lnLower}${randomNum5}`,
        `${fnLower}${lnLower}${randomNum5}`,
        `${fnLower}${randomNum4}${lnLower.slice(0, 3)}`,
        `${fnLower.slice(0, 3)}${lnLower}${randomNum4}`,
      ];
      usernamePrefix = getRandomItem(styles);
      break;
    }
  }

  const cleanDomain = domain.startsWith('@') ? domain : `@${domain}`;
  const email = `${usernamePrefix}${cleanDomain}`;

  // Strong password
  const password = generateStrongPassword(passwordLength, includeSymbols);

  // 2FA TOTP Base32 secret
  const twoFaSecret = generateTwoFa ? generateRandomBase32Secret(twoFaLength) : '';

  // Calculate live TOTP code preview if 2FA generated
  let currentTotp = '';
  let nextTotp = '';
  let remainingSeconds = 30;
  if (twoFaSecret) {
    try {
      const live = getCurrentAndNextCode(twoFaSecret, 0);
      currentTotp = live.current;
      nextTotp = live.next;
      remainingSeconds = live.remainingSeconds;
    } catch {
      // Ignore
    }
  }

  // Realistic adult birthday: 20-35 years old (e.g. 1991-2005)
  const currentYear = new Date().getFullYear();
  const birthYear = getRandomInt(currentYear - 34, currentYear - 20);
  const birthMonth = getRandomInt(1, 12);
  const birthDay = getRandomInt(1, 28);
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];
  const birthDateStr = `${birthYear}-${String(birthMonth).padStart(2, '0')}-${String(birthDay).padStart(2, '0')} (${monthNames[birthMonth - 1]} ${birthDay}, ${birthYear})`;

  // Recovery email
  let recoveryEmail = '';
  if (generateRecoveryEmail) {
    const recDomain = recoveryDomain.startsWith('@') ? recoveryDomain : `@${recoveryDomain}`;
    recoveryEmail = `${fnLower}.${lnLower}.rec${randomNum2}${recDomain}`;
  }

  // Current date string for tags
  const now = new Date();
  const dateTag = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const defaultBatchTag = opts.batchTag?.trim() || `自建养号_${dateTag}`;
  const defaultGroupName = opts.groupName?.trim() || '自建养号';

  // Notes containing registration info for instant reference during registration!
  const finalNotes = `[资料] 姓名: ${firstName} ${lastName} | 性别: ${genderLabel} | 生日: ${birthDateStr}`;

  const acc = createEmptyAccount(platform);
  acc.accountTitle = '';
  acc.email = email;
  acc.password = password;
  acc.twoFaSecret = twoFaSecret;
  acc.recoveryEmail = recoveryEmail;
  acc.region = region;
  acc.groupName = defaultGroupName;
  acc.batchTag = defaultBatchTag;
  acc.tags = '自建,养号中,纯净原生';
  acc.notes = finalNotes;
  acc.securityStatus = 'unmodified'; // Initial virgin state
  acc.accountStatus = 'normal';
  acc.saleStatus = opts.saleStatus || 'self_use'; // Self-use by default for warming accounts
  acc.browserProxy = opts.proxy?.trim() || '';
  acc.browserLang = opts.browserLang || 'match_region';
  acc.regYear = String(now.getFullYear());

  return {
    account: acc,
    firstName,
    lastName,
    birthYear,
    birthMonth,
    birthDay,
    birthDateStr,
    gender,
    genderLabel,
    currentTotp,
    nextTotp,
    remainingSeconds,
  };
}

export function generateAccountBatch(
  count: number,
  opts: GeneratorOptions = {}
): GeneratedAccountResult[] {
  const safeCount = Math.max(1, Math.min(count, 100));
  const results: GeneratedAccountResult[] = [];
  const existingEmails = new Set<string>();

  for (let i = 0; i < safeCount; i++) {
    let persona = generateAccountPersona(opts);
    let attempts = 0;
    while (existingEmails.has(persona.account.email) && attempts < 10) {
      persona = generateAccountPersona(opts);
      attempts++;
    }
    existingEmails.add(persona.account.email);
    results.push(persona);
  }

  return results;
}
