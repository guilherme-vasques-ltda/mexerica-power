// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export const WATCH_TEXT_MAX = 2_000
export const WATCH_PHASES = [
  'choose',
  'watching',
  'paused',
  'unavailable',
  'closed',
  'sleep',
  'expired',
  'stopped',
  'found',
] as const

export type WatchPhase = Exclude<(typeof WATCH_PHASES)[number], 'choose'>
export const watchActive = (phase: WatchPhase | 'choose') =>
  phase === 'watching' || phase === 'paused' || phase === 'unavailable' || phase === 'sleep'
export type WatchChoice = { id: number; app: string; title: string }
export type WatchFrame = {
  phase: WatchPhase | 'choose'
  condition: string
  choices?: WatchChoice[]
  selected?: number
  app?: string
  title?: string
  until?: number
  ai: boolean
}

export type WatchRequest =
  | { type: 'watchStart'; id: number; minutes: 15 | 30 | 60 }
  | { type: 'watchStop' | 'watchAgain' | 'watchResume' }

const record = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
const id = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v < 32
const label = (v: unknown, max = 160) => typeof v === 'string' && v.length <= max

export function isWatchFrame(v: unknown): v is WatchFrame {
  const r = record(v)

  return Boolean(
    r &&
    WATCH_PHASES.some((phase) => phase === r.phase) &&
    label(r.condition, 400) &&
    typeof r.ai === 'boolean' &&
    (r.selected === undefined || id(r.selected)) &&
    (r.app === undefined || label(r.app)) &&
    (r.title === undefined || label(r.title)) &&
    (r.until === undefined || (typeof r.until === 'number' && Number.isFinite(r.until))) &&
    (r.choices === undefined ||
      (Array.isArray(r.choices) &&
        r.choices.length <= 32 &&
        r.choices.every((v: unknown) => {
          const c = record(v)

          return c && id(c.id) && label(c.app) && label(c.title)
        }))),
  )
}

export function isWatchRequest(v: unknown): v is WatchRequest {
  const r = record(v)

  if (!r) return false
  if (r.type === 'watchStop' || r.type === 'watchAgain' || r.type === 'watchResume')
    return Object.keys(r).length === 1

  return (
    r.type === 'watchStart' &&
    Object.keys(r).length === 3 &&
    id(r.id) &&
    (r.minutes === 15 || r.minutes === 30 || r.minutes === 60)
  )
}

const SENSITIVE =
  /password|passcode|passphrase|secret|token|credential|verification|one.time|wi.fi|pin\b|otp\b|2fa|mfa|senha|palavra.passe|frase de recupera|c[oó]digo|codice|kode|chave|contrase[nñ]a|clave|verific|mot de passe|code|passwort|kennwort|schl[uü]ssel|has[łl]o|parol[ae]|wachtwoord|sandi|kata sandi|şifre|парол|код|密码|密碼|口令|验证码|驗證碼|パスワード|認証|暗証|コード|비밀번호|인증|รหัส|पासवर्ड|पासकोड|পাসওয়ার্ড|কোড|پاس ورڈ|کوڈ/iu
const NUMBER_CODE = /\b(?:[a-z]-)?\d(?:[\s-]?\d){3,}\b/iu
const CONTROL = /[\p{Cc}\p{Cf}]/u

export const isWatchLine = (line: string) =>
  Boolean(line.trim()) &&
  line.length <= WATCH_TEXT_MAX &&
  !SENSITIVE.test(line.normalize('NFKC')) &&
  !NUMBER_CODE.test(line.normalize('NFKC')) &&
  !CONTROL.test(line)
