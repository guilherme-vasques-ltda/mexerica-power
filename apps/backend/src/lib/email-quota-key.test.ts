import { describe, expect, test } from 'bun:test'

import { quotaEmailKey } from './email-quota-key'

describe('quotaEmailKey', () => {
  test('lowercases and drops a +tag on any domain', () => {
    expect(quotaEmailKey('Name+news@Example.com')).toBe('name@example.com')
  })

  test('drops dots in a Gmail local part and treats googlemail.com as gmail.com', () => {
    expect(quotaEmailKey('a.b.c+x@gmail.com')).toBe('abc@gmail.com')
    expect(quotaEmailKey('a.b@googlemail.com')).toBe('ab@gmail.com')
  })

  test('keeps dots on other providers', () => {
    expect(quotaEmailKey('a.b@example.com')).toBe('a.b@example.com')
  })

  test('leaves an address with nothing before the tag as written', () => {
    expect(quotaEmailKey('+tag@example.com')).toBe('+tag@example.com')
    expect(quotaEmailKey('nobody')).toBe('nobody')
  })
})
