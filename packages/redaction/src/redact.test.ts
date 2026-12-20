import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { REDACTION_CASES, UNCHANGED_TEXTS, caseProblems, fakeKey } from './cases.ts'
import { MAX_DEPTH, REDACTED, redactDeep, redactText } from './redact.ts'

const KEY = fakeKey('sk-ant-api03-', 40, 99)

/** Every string value inside `value`, so a check sees the text itself and not its JSON escaping. */
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (value instanceof Map || value instanceof Set) return [...value.values()].flatMap(strings)
  if (typeof value !== 'object' || value === null) return []

  return Object.values(value).flatMap(strings)
}

describe('redactText', () => {
  for (const c of REDACTION_CASES) {
    test(c.name, () => {
      assert.deepEqual(caseProblems(c, redactText(c.input)), [])
    })
  }

  for (const text of UNCHANGED_TEXTS) {
    test(`keeps ${text.slice(0, 40)}`, () => {
      assert.equal(redactText(text), text)
    })
  }

  test('running it twice changes nothing more', () => {
    for (const c of REDACTION_CASES) {
      const once = redactText(c.input)

      assert.equal(redactText(once), once, c.name)
    }
  })

  test('stays fast on long hostile input', () => {
    const hostile = [
      '/Users/' + 'a '.repeat(50_000),
      'https://' + 'a'.repeat(100_000),
      '?' + 'token'.repeat(20_000),
      'authorization' + ' '.repeat(100_000),
      '-----BEGIN RSA PRIVATE KEY-----' + 'A'.repeat(100_000),
    ]
    const started = performance.now()

    for (const text of hostile) redactText(text)
    assert.ok(performance.now() - started < 2_000)
  })
})

describe('redactDeep', () => {
  test('runs every case inside nested objects, arrays, maps and sets', () => {
    for (const c of REDACTION_CASES) {
      const out = redactDeep({
        a: [{ b: c.input }],
        m: new Map([['k', c.input]]),
        s: new Set([c.input]),
      })

      const texts = strings(out)

      assert.equal(texts.length, 3, c.name)
      for (const text of texts) assert.deepEqual(caseProblems(c, text), [], c.name)
    }
  })

  test('hides the whole value under a secret-looking key, but keeps counts', () => {
    const out = redactDeep({
      Authorization: 'whatever',
      headers: { cookie: ['a=1', 'b=2'], 'Set-Cookie': 'sid=1' },
      password: 'p',
      apiKey: 'k',
      client_secret: 's',
      refresh_token: 'r',
      input_tokens: 12,
      has_password: true,
      note: 'fine',
    })

    assert.deepEqual(out, {
      Authorization: REDACTED,
      headers: { cookie: REDACTED, 'Set-Cookie': REDACTED },
      password: REDACTED,
      apiKey: REDACTED,
      client_secret: REDACTED,
      refresh_token: REDACTED,
      input_tokens: 12,
      has_password: true,
      note: 'fine',
    })
  })

  test('cleans the keys too', () => {
    const out = redactDeep({ '/Users/ana/x.txt': 1 })

    assert.deepEqual(Object.keys(out), ['/Users/[user]/x.txt'])
  })

  test('cleans an Error, its stack, its cause and its own fields', () => {
    const cause = new Error(`inner /home/ana/x ${KEY}`)
    const error = Object.assign(new Error(`outer https://u:p4ss@h.example.com`, { cause }), {
      config: { headers: { Authorization: `Bearer ${KEY}` } },
    })

    error.stack = `Error: outer\n    at /Users/ana/app.js:1:1`
    const out = redactDeep(error)
    const all = JSON.stringify({
      m: out.message,
      s: out.stack,
      c: (out.cause as Error).message,
      f: out,
    })

    assert.ok(out instanceof Error)
    assert.equal(out.name, 'Error')
    for (const secret of [KEY, 'p4ss', '/home/ana', '/Users/ana'])
      assert.ok(!all.includes(secret), secret)
    assert.notEqual(out, error)
    assert.ok(error.message.includes('p4ss'), 'the original is left as it was')
  })

  test('stops at the depth limit without leaking what is below', () => {
    let nested: Record<string, unknown> = { leaf: `/Users/ana ${KEY}` }

    for (let i = 0; i < MAX_DEPTH + 5; i++) nested = { next: nested }
    const text = JSON.stringify(redactDeep(nested))

    assert.ok(!text.includes(KEY))
    assert.ok(!text.includes('/Users/ana'))
    assert.ok(text.includes('[too deep]'))
  })

  test('survives cycles and keeps shared references that are not cycles', () => {
    const shared = { path: '/home/ana/a' }
    const loop: Record<string, unknown> = { shared, again: shared }

    loop.self = loop
    const error = new Error('x') as Error & { cause?: unknown }

    error.cause = error
    const out = redactDeep(loop) as Record<string, unknown>

    assert.equal(out.self, '[circular]')
    assert.deepEqual(out.shared, { path: '/home/[user]/a' })
    assert.deepEqual(out.again, { path: '/home/[user]/a' })
    assert.doesNotThrow(() => redactDeep(error))
  })

  test('leaves primitives and dates alone', () => {
    const date = new Date(0)

    assert.equal(redactDeep(5), 5)
    assert.equal(redactDeep(null), null)
    assert.equal(redactDeep(undefined), undefined)
    assert.equal(redactDeep(true), true)
    assert.equal(redactDeep(date), date)
  })
})
