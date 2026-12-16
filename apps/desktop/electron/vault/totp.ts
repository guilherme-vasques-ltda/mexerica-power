// Time-based one-time codes for a login in the Vault (MEP-804), in the main process only: the
// renderer, the runtime and the agent's tools never import this file. Written from the public
// specifications: the otpauth key URI format, RFC 4648 (Base32) and RFC 6238 (TOTP over HOTP).
//
// A setup link is read once, when the person enters it, into a key and its parameters; the link,
// its label and issuer are dropped. A code is computed only when a fill was approved. Every
// refusal throws the same message with a fixed code, never a part of the input.
import { createHmac, getHashes } from 'node:crypto'

export type TotpAlgorithm = 'SHA1' | 'SHA256' | 'SHA512'
export type TotpParams = { algorithm: TotpAlgorithm; digits: 6 | 8; period: number }
export type TotpKey = TotpParams & { key: Buffer }

export type TotpErrorCode =
  | 'too_long'
  | 'not_totp'
  | 'bad_character'
  | 'bad_escape'
  | 'bad_label'
  | 'bad_parameter'
  | 'duplicate_parameter'
  | 'unknown_parameter'
  | 'missing_secret'
  | 'bad_secret'
  | 'secret_size'
  | 'bad_algorithm'
  | 'bad_digits'
  | 'bad_period'
  | 'issuer_mismatch'
  | 'bad_time'

export class TotpError extends Error {
  readonly code: TotpErrorCode

  constructor(code: TotpErrorCode) {
    super('The one-time code setup link is not valid.')
    this.name = 'TotpError'
    this.code = code
  }
}

const refuse = (code: TotpErrorCode): never => {
  throw new TotpError(code)
}

export const MAX_URI_BYTES = 4096
/** The product's bounds: shorter keys and other periods stay with the person's own app. */
export const MIN_KEY_BYTES = 16
export const MAX_KEY_BYTES = 128
export const MIN_PERIOD = 15
export const MAX_PERIOD = 120

const PREFIX = 'otpauth://totp/'
/** Printable ASCII (0x21-0x7E) without `#` (0x23) and `\` (0x5C): anything else is refused raw. */
const RAW = /^[\x21\x22\x24-\x5B\x5D-\x7E]*$/u
const HEX = /^[0-9A-Fa-f]{2}$/u
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001F\u007F-\u009F]/u
const CANONICAL_INT = /^[1-9]\d*$/u
const HASHES: Record<TotpAlgorithm, string> = { SHA1: 'sha1', SHA256: 'sha256', SHA512: 'sha512' }
const KNOWN = new Set(['secret', 'issuer', 'algorithm', 'digits', 'period'])
const strictUtf8 = new TextDecoder('utf-8', { fatal: true })

/** Percent-decodes once, as strict UTF-8; `+` stays a plus sign. */
function unescape(raw: string): string {
  const bytes: number[] = []

  for (let i = 0; i < raw.length; i++) {
    if (raw[i] !== '%') {
      bytes.push(raw.charCodeAt(i))
      continue
    }
    const hex = raw.slice(i + 1, i + 3)

    if (!HEX.test(hex)) refuse('bad_escape')
    bytes.push(Number.parseInt(hex, 16))
    i += 2
  }
  try {
    return strictUtf8.decode(Uint8Array.from(bytes))
  } catch {
    return refuse('bad_escape')
  }
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
/** Unpadded lengths modulo 8 that RFC 4648 can produce, with the padding each one takes. */
const PADDING: Partial<Record<number, number>> = { 0: 0, 2: 6, 4: 4, 5: 3, 7: 1 }

/** RFC 4648 §6 Base32: no padding or exactly the right terminal padding, unused bits zero. */
export function decodeBase32(text: string): Buffer {
  if (!/^[\x21-\x7E]+$/u.test(text)) refuse('bad_secret')
  const upper = text.toUpperCase()
  let end = upper.length

  while (end > 0 && upper[end - 1] === '=') end--
  const body = upper.slice(0, end)
  const pad = upper.length - end
  const expected = PADDING[body.length % 8]

  if (expected === undefined || (pad !== 0 && pad !== expected)) refuse('bad_secret')
  let value = 0
  let bits = 0
  const out: number[] = []

  for (const char of body) {
    const digit = BASE32.indexOf(char)

    if (digit < 0) refuse('bad_secret')
    value = ((value << 5) | digit) & 0xffff
    bits += 5
    if (bits >= 8) {
      bits -= 8
      out.push((value >>> bits) & 0xff)
    }
  }
  if ((value & ((1 << bits) - 1)) !== 0) refuse('bad_secret')
  const key = Buffer.from(out)

  out.fill(0)

  return key
}

function readLabel(raw: string): { issuer: string | null } {
  if (raw.length === 0 || raw.includes('/')) refuse('bad_label')
  const label = unescape(raw)
  const colon = label.indexOf(':')
  const account = colon < 0 ? label : label.slice(colon + 1).trimStart()

  if (CONTROL.test(label) || account.trim().length === 0) refuse('bad_label')

  return { issuer: colon < 0 ? null : label.slice(0, colon) }
}

function readQuery(raw: string): Map<string, string> {
  const params = new Map<string, string>()

  for (const pair of raw.split('&')) {
    const equals = pair.indexOf('=')

    if (equals <= 0) refuse('bad_parameter')
    const name = unescape(pair.slice(0, equals))
    const value = unescape(pair.slice(equals + 1))

    if (params.has(name)) refuse('duplicate_parameter')
    if (!KNOWN.has(name)) refuse('unknown_parameter')
    params.set(name, value)
  }

  return params
}

/** An issuer is optional; when the label names one too, both must be the same. */
function checkIssuer(issuer: string | undefined, prefix: string | null): void {
  if (issuer === undefined) return
  if (issuer.length === 0 || CONTROL.test(issuer)) refuse('bad_parameter')
  if (prefix !== null && issuer !== prefix) refuse('issuer_mismatch')
}

function readAlgorithm(value: string | undefined): TotpAlgorithm {
  if (value === undefined) return 'SHA1'
  const upper = value.toUpperCase()

  if (!(upper in HASHES)) return refuse('bad_algorithm')
  const algorithm = upper as TotpAlgorithm

  return getHashes().includes(HASHES[algorithm]) ? algorithm : refuse('bad_algorithm')
}

function readDigits(value: string | undefined): 6 | 8 {
  if (value === undefined) return 6

  return value === '6' || value === '8' ? (Number(value) as 6 | 8) : refuse('bad_digits')
}

function readPeriod(value: string | undefined): number {
  if (value === undefined) return 30
  const period = CANONICAL_INT.test(value) ? Number(value) : 0

  return period >= MIN_PERIOD && period <= MAX_PERIOD ? period : refuse('bad_period')
}

/**
 * Reads an `otpauth://totp/` link into its key and parameters. The raw text is checked before
 * any URL parser sees it, and decoded once. The label and issuer are checked, then dropped: a
 * site is never inferred from them.
 */
export function parseTotpUri(input: string): TotpKey {
  if (typeof input !== 'string') return refuse('not_totp')
  if (Buffer.byteLength(input, 'utf8') > MAX_URI_BYTES) refuse('too_long')
  if (!input.startsWith(PREFIX)) refuse('not_totp')
  if (!RAW.test(input)) refuse('bad_character')
  const rest = input.slice(PREFIX.length)
  const question = rest.indexOf('?')

  if (question < 0) refuse(rest.length === 0 ? 'bad_label' : 'missing_secret')
  const { issuer: prefix } = readLabel(rest.slice(0, question))
  const params = readQuery(rest.slice(question + 1))

  checkIssuer(params.get('issuer'), prefix)
  const secret = params.get('secret')

  if (secret === undefined) return refuse('missing_secret')
  const algorithm = readAlgorithm(params.get('algorithm'))
  const digits = readDigits(params.get('digits'))
  const period = readPeriod(params.get('period'))
  const key = decodeBase32(secret)

  if (key.length < MIN_KEY_BYTES || key.length > MAX_KEY_BYTES) {
    key.fill(0)
    refuse('secret_size')
  }

  return { algorithm, digits, period, key }
}

/** The RFC 6238 time step for `nowMs` (T0 = 0). */
export function counterAt(nowMs: number, period: number): bigint {
  if (!Number.isSafeInteger(nowMs) || nowMs < 0) refuse('bad_time')

  return BigInt(Math.floor(Math.floor(nowMs / 1000) / period))
}

/** The code for `nowMs`, by RFC 4226 dynamic truncation of HMAC(key, counter). */
export function totpCode(secret: TotpKey, nowMs: number): string {
  const message = Buffer.alloc(8)

  message.writeBigUInt64BE(counterAt(nowMs, secret.period))
  const digest = createHmac(HASHES[secret.algorithm], secret.key).update(message).digest()

  try {
    const offset = digest[digest.length - 1] & 0x0f
    const binary = digest.readUInt32BE(offset) & 0x7fffffff

    return String(binary % 10 ** secret.digits).padStart(secret.digits, '0')
  } finally {
    digest.fill(0)
    message.fill(0)
  }
}
