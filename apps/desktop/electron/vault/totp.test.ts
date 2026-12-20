import assert from 'node:assert/strict'
import { test } from 'node:test'

import { decodeBase32, parseTotpUri, TotpError, totpCode } from './totp.ts'

import type { TotpKey } from './totp.ts'

// RFC 6238 appendix B: the ASCII seeds of 20, 32 and 64 bytes, 8 digits, period 30.
const SEEDS = {
  SHA1: Buffer.from('12345678901234567890'),
  SHA256: Buffer.from('12345678901234567890123456789012'),
  SHA512: Buffer.from('1234567890123456789012345678901234567890123456789012345678901234'),
} as const
const APPENDIX_B: [number, string, string, string][] = [
  [59, '94287082', '46119246', '90693936'],
  [1111111109, '07081804', '68084774', '25091201'],
  [1111111111, '14050471', '67062674', '99943326'],
  [1234567890, '89005924', '91819424', '93441116'],
  [2000000000, '69279037', '90698825', '38618901'],
  [20000000000, '65353130', '77737706', '47863826'],
]

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

/** Base32 without padding, written here for the tests from RFC 4648 §6. */
function base32(bytes: Buffer): string {
  let bits = 0
  let value = 0
  let out = ''

  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31]

  return out
}

const key = (algorithm: TotpKey['algorithm'], digits: 6 | 8 = 8, period = 30): TotpKey => ({
  algorithm,
  digits,
  period,
  key: Buffer.from(SEEDS[algorithm]),
})

const SECRET = base32(SEEDS.SHA1)
const uri = (query: string, label = 'Example:ana%40example.com') =>
  `otpauth://totp/${label}?${query}`

/** The fixed code a refused input throws, never its text. */
function refusedWith(run: () => unknown): string {
  try {
    run()
  } catch (error) {
    assert.ok(error instanceof TotpError)
    assert.equal(error.message, 'The one-time code setup link is not valid.')

    return error.code
  }
  assert.fail('expected a refusal')
}

test('reproduces the 18 results of RFC 6238 appendix B', () => {
  for (const [seconds, sha1, sha256, sha512] of APPENDIX_B) {
    assert.equal(totpCode(key('SHA1'), seconds * 1000), sha1)
    assert.equal(totpCode(key('SHA256'), seconds * 1000), sha256)
    assert.equal(totpCode(key('SHA512'), seconds * 1000), sha512)
  }
})

test('six digits are the low six of the same value, zeros kept on the left', () => {
  // 1111111109 gives 07081804 with 8 digits: 6 digits keep its leading zero-free tail.
  assert.equal(totpCode(key('SHA1', 6), 1111111109_000), '081804')
  // A value below 10^5 keeps its zeros: 07081804 with 8 digits starts with one.
  assert.equal(totpCode(key('SHA1', 8), 1111111109_000).length, 8)
  assert.match(totpCode(key('SHA1', 8), 1111111109_000), /^0/)
})

test('the counter changes exactly at the period boundary, for periods 15 and 120', () => {
  for (const period of [15, 120]) {
    const k = key('SHA1', 8, period)
    const edge = period * 1000 * 1000

    assert.equal(totpCode(k, edge - 1), totpCode(k, edge - period * 1000))
    assert.notEqual(totpCode(k, edge - 1), totpCode(k, edge))
    assert.equal(totpCode(k, edge), totpCode(k, edge + period * 1000 - 1))
  }
})

test('counts past 2038 and past 32 bits of counter', () => {
  const k = key('SHA1')

  // 2^31 seconds is 2038-01-19; 20000000000 s / 30 is counter 0x27BC86AA, and 2^32 * 30 s is past it.
  assert.equal(totpCode(k, 2 ** 31 * 1000), totpCode(k, 2 ** 31 * 1000 + 1))
  const beyond = 2 ** 32 * 30 * 1000

  assert.match(totpCode(k, beyond), /^\d{8}$/)
  assert.notEqual(totpCode(k, beyond), totpCode(k, beyond - 30_000))
})

test('refuses a time that is not a safe non-negative integer of milliseconds', () => {
  for (const now of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])
    assert.equal(
      refusedWith(() => totpCode(key('SHA1'), now)),
      'bad_time',
    )
})

test('reads a complete otpauth URI into the key and parameters only', () => {
  const parsed = parseTotpUri(
    uri(`secret=${SECRET}&issuer=Example&algorithm=sha256&digits=8&period=60`),
  )

  assert.deepEqual(Object.keys(parsed).sort(), ['algorithm', 'digits', 'key', 'period'])
  assert.equal(parsed.algorithm, 'SHA256')
  assert.equal(parsed.digits, 8)
  assert.equal(parsed.period, 60)
  assert.deepEqual(parsed.key, SEEDS.SHA1)
})

test('defaults to SHA1, six digits and 30 seconds only when absent', () => {
  const parsed = parseTotpUri(uri(`secret=${SECRET}`, 'ana'))

  assert.equal(parsed.algorithm, 'SHA1')
  assert.equal(parsed.digits, 6)
  assert.equal(parsed.period, 30)
  assert.equal(totpCode(parsed, 59_000), '287082')
})

test('accepts the right terminal padding and a lowercase secret', () => {
  const twenty = base32(SEEDS.SHA1)
  // 17 bytes is 28 characters unpadded, 4 padding characters to a multiple of 8.
  const seventeen = base32(Buffer.alloc(17, 7))

  assert.deepEqual(parseTotpUri(uri(`secret=${twenty.toLowerCase()}`)).key, SEEDS.SHA1)
  assert.deepEqual(decodeBase32(`${seventeen}====`), Buffer.alloc(17, 7))
  assert.deepEqual(decodeBase32(seventeen), Buffer.alloc(17, 7))
})

test('refuses each malformed Base32 secret', () => {
  const seventeen = base32(Buffer.alloc(17, 7))
  const cases: [string, string][] = [
    [`${seventeen}===`, 'bad_secret'],
    [`${seventeen}=====`, 'bad_secret'],
    [`${SECRET}========`, 'bad_secret'],
    [`${seventeen.slice(0, 10)}=${seventeen.slice(10)}`, 'bad_secret'],
    [`${SECRET}1`, 'bad_secret'],
    [SECRET.slice(0, -1), 'bad_secret'],
    [`${SECRET}é`, 'bad_secret'],
    ['', 'bad_secret'],
  ]

  for (const [secret, code] of cases)
    assert.equal(
      refusedWith(() => decodeBase32(secret)),
      code,
    )
  // 21 bytes end in one character carrying 3 bits that must be zero.
  const odd = base32(Buffer.alloc(21, 0xff))
  const last = ALPHABET.indexOf(odd.at(-1)!)

  assert.equal(
    refusedWith(() => decodeBase32(odd.slice(0, -1) + ALPHABET[last | 1])),
    'bad_secret',
  )
})

test('refuses a key shorter than 16 or longer than 128 bytes', () => {
  assert.equal(
    refusedWith(() => parseTotpUri(uri(`secret=${base32(Buffer.alloc(15, 1))}`))),
    'secret_size',
  )
  assert.equal(
    refusedWith(() => parseTotpUri(uri(`secret=${base32(Buffer.alloc(129, 1))}`))),
    'secret_size',
  )
  assert.equal(parseTotpUri(uri(`secret=${base32(Buffer.alloc(16, 1))}`)).key.length, 16)
  assert.equal(parseTotpUri(uri(`secret=${base32(Buffer.alloc(128, 1))}`)).key.length, 128)
})

test('refuses each malformed URI with a fixed code', () => {
  const s = `secret=${SECRET}`
  const cases: [string, string][] = [
    [`otpauth://hotp/ana?${s}&counter=1`, 'not_totp'],
    [`OTPAUTH://totp/ana?${s}`, 'not_totp'],
    [`otpauth://TOTP/ana?${s}`, 'not_totp'],
    [`otpauth://user@totp/ana?${s}`, 'not_totp'],
    [`otpauth://totp:443/ana?${s}`, 'not_totp'],
    [`https://totp/ana?${s}`, 'not_totp'],
    [SECRET, 'not_totp'],
    [`otpauth://totp/ana?${s}#frag`, 'bad_character'],
    [`otpauth://totp/an a?${s}`, 'bad_character'],
    [`otpauth://totp/an\\a?${s}`, 'bad_character'],
    [`otpauth://totp/ana\n?${s}`, 'bad_character'],
    [`otpauth://totp/ána?${s}`, 'bad_character'],
    [`otpauth://totp/?${s}`, 'bad_label'],
    [`otpauth://totp/a/b?${s}`, 'bad_label'],
    [`otpauth://totp/%0A?${s}`, 'bad_label'],
    [`otpauth://totp/Example:?${s}`, 'bad_label'],
    [`otpauth://totp/ana`, 'missing_secret'],
    [`otpauth://totp/ana?issuer=x`, 'missing_secret'],
    [`otpauth://totp/a%2?${s}`, 'bad_escape'],
    [`otpauth://totp/a%zz?${s}`, 'bad_escape'],
    [`otpauth://totp/a%C3%28?${s}`, 'bad_escape'],
    [`otpauth://totp/a%ED%A0%80?${s}`, 'bad_escape'],
    [`otpauth://totp/ana?${s}&${s}`, 'duplicate_parameter'],
    [`otpauth://totp/ana?${s}&s%65cret=${SECRET}`, 'duplicate_parameter'],
    [`otpauth://totp/ana?${s}&counter=0`, 'unknown_parameter'],
    [`otpauth://totp/ana?${s}&image=x`, 'unknown_parameter'],
    [`otpauth://totp/ana?${s}&`, 'bad_parameter'],
    [`otpauth://totp/ana?${s}&digits`, 'bad_parameter'],
    [`otpauth://totp/ana?=x&${s}`, 'bad_parameter'],
    [`otpauth://totp/ana?${s}&algorithm=MD5`, 'bad_algorithm'],
    [`otpauth://totp/ana?${s}&algorithm=`, 'bad_algorithm'],
    [`otpauth://totp/ana?${s}&digits=7`, 'bad_digits'],
    [`otpauth://totp/ana?${s}&digits=06`, 'bad_digits'],
    [`otpauth://totp/ana?${s}&digits=`, 'bad_digits'],
    [`otpauth://totp/ana?${s}&period=14`, 'bad_period'],
    [`otpauth://totp/ana?${s}&period=121`, 'bad_period'],
    [`otpauth://totp/ana?${s}&period=030`, 'bad_period'],
    [`otpauth://totp/ana?${s}&period=30.0`, 'bad_period'],
    [`otpauth://totp/ana?${s}&period=+30`, 'bad_period'],
    [`otpauth://totp/ana?${s}&period=3e1`, 'bad_period'],
    [`otpauth://totp/ana?${s}&period=`, 'bad_period'],
    [`otpauth://totp/Example:ana?${s}&issuer=Other`, 'issuer_mismatch'],
    [`otpauth://totp/ana?${s}&issuer=`, 'bad_parameter'],
    [`otpauth://totp/ana?secret=${SECRET}%20`, 'bad_secret'],
  ]

  for (const [input, code] of cases)
    assert.equal(
      refusedWith(() => parseTotpUri(input)),
      code,
      JSON.stringify(input),
    )
})

test('refuses input over 4096 bytes before reading it', () => {
  const long = uri(`secret=${SECRET}&issuer=${'x'.repeat(4096)}`)

  assert.equal(
    refusedWith(() => parseTotpUri(long)),
    'too_long',
  )
  assert.equal(
    refusedWith(() => parseTotpUri(42 as unknown as string)),
    'not_totp',
  )
})

test('a refusal carries no part of the input', () => {
  const marker = 'MARKERSECRETVALUE'

  try {
    parseTotpUri(`otpauth://totp/${marker}?secret=${marker}1&counter=${marker}`)
    assert.fail('expected a refusal')
  } catch (error) {
    assert.ok(error instanceof TotpError)
    assert.ok(!JSON.stringify({ ...error, m: error.message, s: error.stack }).includes(marker))
  }
})

test('matches an issuer equal to the label prefix, with or without a space after the colon', () => {
  assert.equal(parseTotpUri(uri(`secret=${SECRET}&issuer=Example`)).digits, 6)
  assert.equal(
    parseTotpUri(uri(`secret=${SECRET}&issuer=Example%20Co`, 'Example%20Co:%20ana')).digits,
    6,
  )
})
