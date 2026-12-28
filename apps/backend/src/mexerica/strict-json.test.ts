import { describe, expect, test } from 'bun:test'

import { readUniqueMcpMessages } from './connection-policy-mcp'
import { hasDuplicateKeys, readStrictJsonObject } from './strict-json'

const bytes = (text: string) => new TextEncoder().encode(text)
const read = (text: string) => readStrictJsonObject(bytes(text), { maxBytes: 1024, maxDepth: 3 })

describe('hasDuplicateKeys', () => {
  test('finds a repeated key at any depth, also when one spelling is escaped', () => {
    expect(hasDuplicateKeys('{"a":1,"a":2}')).toBe(true)
    expect(hasDuplicateKeys('{"x":{"a":1,"\\u0061":2}}')).toBe(true)
    expect(hasDuplicateKeys('[{"a":1},{"a":2}]')).toBe(false)
    expect(hasDuplicateKeys('{"a":"{\\"a\\":1}","b":{"a":1}}')).toBe(false)
  })

  test('ends on text that is not valid JSON', () => {
    for (const text of ['{"a', '"', '{"a\\', '{"a":"b', '{"a":1,"'])
      expect(hasDuplicateKeys(text)).toBe(false)
  })

  test('the MCP reader still refuses a body that repeats a key', () => {
    expect(readUniqueMcpMessages(bytes('{"method":"a","method":"b"}'))).toBeNull()
    expect(readUniqueMcpMessages(bytes('[{"method":"a"}]'))).toEqual({
      messages: [{ method: 'a' }],
      batch: true,
    })
  })
})

describe('readStrictJsonObject', () => {
  test('reads one plain object', () => {
    expect(read('{"a":{"b":"c"}}')).toEqual({ ok: true, value: { a: { b: 'c' } } })
  })

  test('refuses a body over the byte limit before parsing it', () => {
    const big = new Uint8Array(1025).fill(0x20)

    expect(readStrictJsonObject(big, { maxBytes: 1024, maxDepth: 3 })).toEqual({
      ok: false,
      reason: 'too_large',
    })
  })

  test('refuses invalid UTF-8, a byte order mark, malformed JSON and trailing values', () => {
    expect(
      readStrictJsonObject(new Uint8Array([0x7b, 0xff, 0x7d]), { maxBytes: 9, maxDepth: 3 }),
    ).toEqual({ ok: false, reason: 'not_utf8' })
    expect(read('\uFEFF{}')).toEqual({ ok: false, reason: 'not_json' })
    expect(read('{"a":1')).toEqual({ ok: false, reason: 'not_json' })
    expect(read('{"a":1}{"a":2}')).toEqual({ ok: false, reason: 'not_json' })
  })

  test('refuses batches, arrays and scalars anywhere', () => {
    expect(read('[{"a":1}]')).toEqual({ ok: false, reason: 'not_object' })
    expect(read('"text"')).toEqual({ ok: false, reason: 'not_object' })
    expect(read('null')).toEqual({ ok: false, reason: 'not_object' })
    expect(read('{"a":[1]}')).toEqual({ ok: false, reason: 'array' })
  })

  test('refuses repeated keys, raw and escaped', () => {
    expect(read('{"a":1,"a":1}')).toEqual({ ok: false, reason: 'duplicate_key' })
    expect(read('{"edit":{"body":"x","b\\u006fdy":"y"}}')).toEqual({
      ok: false,
      reason: 'duplicate_key',
    })
  })

  test('refuses prototype keys at any level, in any spelling', () => {
    for (const text of [
      '{"__proto__":{"x":1}}',
      '{"a":{"constructor":1}}',
      '{"a":{"b":{"prototype":1}}}',
      '{"\\u005f_proto__":{}}',
      '{"\\u0063onstructor":"x"}',
    ]) {
      expect(read(text)).toEqual({ ok: false, reason: 'forbidden_key' })
    }
  })

  test('refuses nesting past the allowed depth', () => {
    expect(read('{"a":{"b":{"c":1}}}')).toEqual({ ok: true, value: { a: { b: { c: 1 } } } })
    expect(read('{"a":{"b":{"c":{"d":1}}}}')).toEqual({ ok: false, reason: 'too_deep' })
  })

  test('returns objects with the plain prototype and own data properties only', () => {
    const result = read('{"a":{"b":"c"}}')

    if (!result.ok) throw new Error('expected a value')
    const value = result.value as { a: object }

    expect(Object.getPrototypeOf(value)).toBe(Object.prototype)
    expect(Object.getPrototypeOf(value.a)).toBe(Object.prototype)
  })
})
