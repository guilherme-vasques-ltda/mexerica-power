/* eslint-disable sonarjs/no-hardcoded-ip -- synthetic IPv4/IPv6 test fixtures */
import assert from 'node:assert/strict'
import test from 'node:test'

import { findBroadcastRanges, hasBroadcastMatch, scanBroadcastWindow } from './broadcastPatterns.ts'
import {
  compileBroadcastTerms,
  MAX_BROADCAST_TERMS,
  MAX_BROADCAST_TERM_LENGTH,
  parseBroadcastTerms,
} from './broadcastTerms.ts'

test('custom terms trim and deduplicate lines without changing the saved spelling', () => {
  assert.deepEqual(parseBroadcastTerms('  Ágata & Co.\r\n\r\nágata & co.\n AB \n'), [
    'Ágata & Co.',
    'AB',
  ])
  assert.deepEqual(parseBroadcastTerms(' \r\n '), [])
  const astralTerm = '🌱'.repeat(MAX_BROADCAST_TERM_LENGTH)

  assert.deepEqual(parseBroadcastTerms(astralTerm), [astralTerm])
  assert.equal(parseBroadcastTerms('x'.repeat(MAX_BROADCAST_TERM_LENGTH + 1)), null)
  assert.equal(
    parseBroadcastTerms(
      Array.from({ length: MAX_BROADCAST_TERMS + 1 }, (_, i) => `${i}`).join('\n'),
    ),
    null,
  )
})

test('matches literal custom terms without case sensitivity and respects short words and numbers', () => {
  const terms = compileBroadcastTerms(['Ágata & Co.', '[A+B]*', 'AB', '3420', '純喫茶', '華為'])
  const text = 'ÁGATA & CO. [a+b]* (AB) caféAB ABó 3420 13420 純喫茶店 華為客戶 [ab]'

  assert.deepEqual(
    findBroadcastRanges(text, terms).map(({ start, end }) => text.slice(start, end)),
    ['ÁGATA & CO.', '[a+b]*', 'AB', '3420', '純喫茶', '華為', 'ab'],
  )
})

test('overlapping custom terms cover the whole match, including across scan windows', () => {
  const terms = compileBroadcastTerms(['Aster North', 'North HQ', 'HQ Room'])
  const privateText = 'ASTER North HQ Room'
  const text = `${' '.repeat(49_150)}${privateText}${' '.repeat(65_536)}`
  const first = scanBroadcastWindow(text, 0, terms)
  const second = scanBroadcastWindow(text, first.next, terms)

  assert.deepEqual(
    first.ranges.map(({ start, end }) => text.slice(start, end)),
    [privateText],
  )
  assert.deepEqual(second.ranges, [])
})

test('a custom term matches however its spaces and accents are written', () => {
  const terms = compileBroadcastTerms(['Casa Sol', 'José Álvares', 'Ana'])
  const found = (text: string) =>
    findBroadcastRanges(text, terms).map(({ start, end }) => text.slice(start, end))
  const decomposed = 'José Álvares'.normalize('NFD')

  for (const name of ['Casa\nSol', 'Casa\u00A0Sol', 'Casa  Sol', 'Casa\u00AD Sol', decomposed])
    assert.deepEqual(found(`com ${name} hoje`), [name])
  assert.deepEqual(found('ana_contrato.pdf'), ['ana'])
  assert.deepEqual(found('casasol, banana e Ana2'), [])
})

function matched(text: string): string[] {
  return findBroadcastRanges(text).map((r) => text.slice(r.start, r.end))
}

function assertSortedNonOverlapping(text: string) {
  const ranges = findBroadcastRanges(text)

  for (let i = 0; i < ranges.length; i += 1) {
    assert.ok(ranges[i].start >= 0 && ranges[i].end > ranges[i].start)
    assert.ok(ranges[i].end <= text.length)
    if (i > 0) {
      assert.ok(ranges[i].start >= ranges[i - 1].end, `overlapping ranges at index ${i}`)
    }
  }
}

test('detects emails', () => {
  const text = 'Contact alice@example.com or bob.smith+tag@sub.domain.co.uk today.'

  assert.deepEqual(matched(text), ['alice@example.com', 'bob.smith+tag@sub.domain.co.uk'])
  assertSortedNonOverlapping(text)
})

test('detects plausible IPv4 and rejects semver and invalid octets', () => {
  assert.deepEqual(matched('Host 192.168.1.10 and 10.0.0.1. are up'), ['192.168.1.10', '10.0.0.1'])
  assert.deepEqual(matched('Invalid 999.999.999.999 and 256.1.1.1'), [])
  assert.deepEqual(matched('Version 1.2.3 and v1.2.3.4 and 1.2.3.4-beta and 1.2.3.4.5'), [])
  assert.deepEqual(matched('Leading zero 192.168.01.1'), [])
  assert.deepEqual(matched('Package lodash@4.17.21 installed'), [])
})

test('detects plausible IPv6 and rejects timestamps', () => {
  assert.deepEqual(matched('Addr 2001:0db8:85a3:0000:0000:8a2e:0370:7334 ok'), [
    '2001:0db8:85a3:0000:0000:8a2e:0370:7334',
  ])
  assert.deepEqual(matched('Loopback ::1 and compressed fe80::1'), ['::1', 'fe80::1'])
  assert.deepEqual(matched('Meeting at 12:34:56 or 09:15:00 sharp'), [])
  assert.deepEqual(matched('Just colons a:b:c or ::80'), [])
})

test('detects API keys, tokens, JWTs, auth headers, and secret assignments', () => {
  const fakeSk = 'sk-proj-1234567890abcdefghij'
  const fakeAnt = 'sk-ant-api03-1234567890abcdefghij'
  const fakeGh = 'ghp_1234567890abcdefghijklmnop'
  const fakeGhp = 'github_pat_1234567890abcdefghijklmnopqrstuv'
  const fakeGl = 'glpat-1234567890abcdefghij'
  const fakeSlack = 'xoxb-1234567890-abcdefghij'
  const fakeGoogle = 'AIzaSyA12345678901234567890123456789012'
  const fakeAws = 'AKIAIOSFODNN7EXAMPLE'
  const fakeNpm = 'npm_1234567890abcdefghij'
  const fakeHf = 'hf_1234567890abcdefghijklmnop'
  const fakePhc = 'phc_1234567890abcdefghij'
  const fakeNup = 'nup_1234567890ab'
  const fakeNus = 'nus_1234567890ab'
  const fakeJwt =
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c'

  for (const token of [
    fakeSk,
    fakeAnt,
    fakeGh,
    fakeGhp,
    fakeGl,
    fakeSlack,
    fakeGoogle,
    fakeAws,
    fakeNpm,
    fakeHf,
    fakePhc,
    fakeNup,
    fakeNus,
    fakeJwt,
  ]) {
    assert.deepEqual(matched(`value=${token}`), [token], `failed to detect ${token.slice(0, 10)}`)
  }

  assert.deepEqual(matched('Authorization: Bearer secret_token_value_123'), [
    'secret_token_value_123',
  ])
  assert.deepEqual(matched('Authorization: Basic dXNlcjpwYXNz'), ['dXNlcjpwYXNz'])
  assert.deepEqual(matched('Basic configuration steps and Bearer authentication flow'), [])
  assert.deepEqual(matched('api_key="my-secret-value"'), ['my-secret-value'])
  assert.deepEqual(matched("password: 'correct-horse-battery'"), ['correct-horse-battery'])
  assert.deepEqual(matched('client_secret=abc123def456'), ['abc123def456'])
  assert.deepEqual(matched('DATABASE_PASSWORD=hunter2'), ['hunter2'])
  assert.deepEqual(matched('GITHUB_TOKEN=abc123xyz'), ['abc123xyz'])
  assert.deepEqual(matched('X-Api-Key: abc123'), ['abc123'])
  assert.deepEqual(matched('Password: keep it safe'), [])
})

test('detects monetary values and ignores shell vars and plain numbers', () => {
  assert.deepEqual(matched('Price is R$ 1.234,56 or US$ 49.99'), ['R$ 1.234,56', 'US$ 49.99'])
  assert.deepEqual(matched('Total €99.50, £1,200, ¥5000'), ['€99.50', '£1,200', '¥5000'])
  assert.deepEqual(matched('Invoice: 250.00 USD or 1000 BRL or 40 EUR or 20 GBP'), [
    '250.00 USD',
    '1000 BRL',
    '40 EUR',
    '20 GBP',
  ])
  assert.deepEqual(matched('Shell $HOME and ${PATH} and $1 and /home/cloudroom-agent'), [])
  assert.deepEqual(matched('Plain number 42 and count 1000'), [])
  assert.equal(hasBroadcastMatch('Nothing sensitive here'), false)
  assert.equal(hasBroadcastMatch('Email a@b.co'), true)
})

test('merges overlapping ranges deterministically', () => {
  const text = 'api_key="sk-proj-1234567890abcdefghij" and user@example.com'

  assertSortedNonOverlapping(text)
  assert.deepEqual(matched(text), ['sk-proj-1234567890abcdefghij', 'user@example.com'])
})

test('stays linear on long comma-separated numeric runs', () => {
  const start = performance.now()
  const ranges = findBroadcastRanges('100,'.repeat(5000))

  assert.equal(ranges.length, 0)
  assert.ok(performance.now() - start < 200, 'pattern scan should remain linear')
})

/** Reads a long text window by window, as the masking engine does. */
function windowed(text: string) {
  const mask = new Uint8Array(text.length)
  let from = 0

  while (from < text.length) {
    const { ranges, next } = scanBroadcastWindow(text, from)

    assert.ok(next > from)
    for (const { start, end } of ranges) mask.fill(1, start, end)
    from = next
  }

  return mask
}

test('windows find a match at every position around their edges', () => {
  const cases = ['ana@example.com', 'token="abc def ghi"', 'v1.2.3.4', '192.168.10.20', 'US$ 12.50']

  for (const sample of cases) {
    const whole = findBroadcastRanges(sample)[0] ?? { start: 0, end: 0 }

    for (const edge of [49_152, 50_176, 65_536]) {
      for (let at = edge - 30; at < edge + 30; at += 1) {
        const mask = windowed(`${'\n'.repeat(at)}${sample}${'\n'.repeat(70_000 - at)}`)
        const label = `${sample} at ${String(at)}`
        const start = whole.end > 0 ? at + whole.start : -1

        assert.equal(mask.indexOf(1), start, label)
        assert.equal(mask.lastIndexOf(1), whole.end > 0 ? at + whole.end - 1 : -1, label)
      }
    }
  }
})

test('a value longer than a window stays masked to its end', () => {
  const value = 'word '.repeat(40_000)
  const text = `${'\n'.repeat(40_000)}password="${value}"\nplain text`
  const mask = windowed(text)
  const start = text.indexOf('"') + 1

  assert.equal(mask.indexOf(1), start)
  assert.ok(mask.subarray(start, start + value.length).every((cell) => cell === 1))
  assert.equal(mask[text.length - 1], 0)
})

test('many chained field names are read in linear time', () => {
  const started = performance.now()

  assert.equal(findBroadcastRanges('token:'.repeat(20_000)).length, 1)
  assert.ok(performance.now() - started < 2000)
})
