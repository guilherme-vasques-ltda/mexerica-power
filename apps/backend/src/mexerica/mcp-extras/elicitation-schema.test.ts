import { describe, expect, test } from 'bun:test'

import {
  isSensitiveField,
  parseElicitationFormSchema,
  parseElicitationMessage,
  validateElicitationContent,
  validateElicitationUrl,
} from './elicitation-schema'

describe('parseElicitationMessage', () => {
  test('accepts valid messages and rejects empty or oversized messages', () => {
    expect(parseElicitationMessage('  Please confirm deployment  ')).toBe(
      'Please confirm deployment',
    )
    expect(parseElicitationMessage('')).toBeNull()
    expect(parseElicitationMessage('   ')).toBeNull()
    expect(parseElicitationMessage(123)).toBeNull()
    expect(parseElicitationMessage('a'.repeat(2001))).toBeNull()
  })
})

describe('parseElicitationFormSchema', () => {
  test('accepts supported flat field types', () => {
    const res = parseElicitationFormSchema({
      type: 'object',
      required: ['email', 'env', 'replicas', 'agree', 'tags'],
      properties: {
        email: { type: 'string', format: 'email', title: 'Work Email', minLength: 5 },
        homepage: { type: 'string', format: 'uri' },
        deployDate: { type: 'string', format: 'date' },
        deployAt: { type: 'string', format: 'date-time' },
        env: { type: 'string', enum: ['dev', 'prod'], enumNames: ['Development', 'Production'] },
        region: {
          type: 'string',
          oneOf: [
            { const: 'us-east-1', title: 'Virginia' },
            { const: 'sa-east-1', title: 'Sao Paulo' },
          ],
        },
        replicas: { type: 'integer', minimum: 1, maximum: 10, default: 2 },
        threshold: { type: 'number', minimum: 0, maximum: 1 },
        agree: { type: 'boolean', default: false },
        tags: {
          type: 'array',
          minItems: 1,
          maxItems: 2,
          items: {
            anyOf: [
              { const: 'canary', title: 'Canary' },
              { const: 'bluegreen', title: 'Blue/Green' },
            ],
          },
        },
      },
    })

    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.schema.fields).toHaveLength(10)
    expect(res.schema.fields.find((f) => f.key === 'env')).toMatchObject({
      type: 'string',
      options: [
        { value: 'dev', label: 'Development' },
        { value: 'prod', label: 'Production' },
      ],
    })
    expect(res.schema.fields.find((f) => f.key === 'tags')).toMatchObject({
      type: 'array',
      required: true,
      minItems: 1,
      maxItems: 2,
    })
  })

  test('rejects invalid shapes, nested objects, $ref, and >20 fields', () => {
    expect(parseElicitationFormSchema({ type: 'string' }).ok).toBe(false)
    expect(parseElicitationFormSchema({ type: 'object', properties: {} }).ok).toBe(false)
    expect(
      parseElicitationFormSchema({
        type: 'object',
        properties: { nested: { type: 'object', properties: { a: { type: 'string' } } } },
      }).ok,
    ).toBe(false)
    expect(
      parseElicitationFormSchema({
        type: 'object',
        properties: { refField: { $ref: '#/defs/foo' } },
      }).ok,
    ).toBe(false)
    expect(
      parseElicitationFormSchema({
        type: 'object',
        properties: { rawArray: { type: 'array', items: { type: 'string' } } },
      }).ok,
    ).toBe(false)

    const tooMany: Record<string, unknown> = {}

    for (let i = 0; i < 21; i++) tooMany[`f${String(i)}`] = { type: 'string' }
    expect(parseElicitationFormSchema({ type: 'object', properties: tooMany }).ok).toBe(false)
  })

  test('blocks forms containing sensitive fields across EN/PT-BR and separators', () => {
    const blockedKeys = [
      'password',
      'senha',
      'api_key',
      'apiKey',
      'a_p_i-k_e_y',
      'access_token',
      'private_key',
      'chave_privada',
      'secret',
      'segredo',
      'cvv',
      'card_number',
      'userPin',
      'otp_code',
      'creditCard',
    ]

    for (const key of blockedKeys) {
      const res = parseElicitationFormSchema({
        type: 'object',
        properties: {
          project: { type: 'string' },
          [key]: { type: 'string' },
        },
      })

      expect(res.ok).toBe(false)
      if (!res.ok) expect(res.reason).toBe('sensitive_field')
    }

    expect(isSensitiveField('note', { type: 'string', format: 'password' })).toBe(true)
    expect(isSensitiveField('note', { type: 'string', writeOnly: true })).toBe(true)
    expect(
      isSensitiveField('value', { type: 'string', description: 'Informe sua chave privada' }),
    ).toBe(true)
    expect(
      isSensitiveField('companyOpinion', {
        type: 'string',
        title: 'Company Opinion',
        description: 'Regional pin count',
      }),
    ).toBe(true)
    expect(
      isSensitiveField('companyName', {
        type: 'string',
        title: 'Company Name',
        description: 'Public organization name',
      }),
    ).toBe(false)
  })
})

describe('validateElicitationContent', () => {
  const parsed = parseElicitationFormSchema({
    type: 'object',
    required: ['name', 'count', 'email', 'date', 'dt', 'tags'],
    properties: {
      name: { type: 'string', minLength: 2, maxLength: 5 },
      email: { type: 'string', format: 'email' },
      homepage: { type: 'string', format: 'uri' },
      date: { type: 'string', format: 'date' },
      dt: { type: 'string', format: 'date-time' },
      count: { type: 'integer', minimum: 1, maximum: 5 },
      active: { type: 'boolean' },
      tags: {
        type: 'array',
        minItems: 1,
        maxItems: 2,
        items: { type: 'string', enum: ['a', 'b', 'c'] },
      },
    },
  })

  test('strips unknown keys, validates Unicode length, integer, date, RFC3339, and email', () => {
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    const ok = validateElicitationContent(parsed.schema, {
      name: '😀ab',
      email: 'ops@example.com',
      homepage: 'https://example.com/docs',
      date: '2026-02-28',
      dt: '2026-02-28T12:30:00Z',
      count: 3,
      active: true,
      tags: ['a', 'a', 'b'],
      injectedExtra: 'should-be-stripped',
    })

    expect(ok.ok).toBe(true)
    if (ok.ok) {
      expect(ok.content).not.toHaveProperty('injectedExtra')
      expect(ok.content.tags).toEqual(['a', 'b'])
    }

    expect(
      validateElicitationContent(parsed.schema, {
        name: 'ab',
        email: 'ops@example.com',
        date: '2025-02-30',
        dt: '2026-02-28T12:30:00Z',
        count: 2,
        tags: ['a'],
      }),
    ).toMatchObject({ ok: false, field: 'date', problem: 'invalid_format' })

    expect(
      validateElicitationContent(parsed.schema, {
        name: 'ab',
        email: 'ops@example.com',
        date: '2026-02-28',
        dt: '2026-02-28T12:30:00Z',
        count: 2.5,
        tags: ['a'],
      }),
    ).toMatchObject({ ok: false, field: 'count', problem: 'invalid_type' })

    expect(
      validateElicitationContent(parsed.schema, {
        name: '😀😀😀😀😀😀',
        email: 'ops@example.com',
        date: '2026-02-28',
        dt: '2026-02-28T12:30:00Z',
        count: 2,
        tags: ['a'],
      }),
    ).toMatchObject({ ok: false, field: 'name', problem: 'too_long' })
  })
})

describe('validateElicitationUrl', () => {
  test('allows public https URLs and rejects unsafe schemes, credentials, and private hosts', () => {
    expect(validateElicitationUrl('https://example.com/auth?state=1')).toEqual({
      ok: true,
      url: 'https://example.com/auth?state=1',
      host: 'example.com',
    })

    const bad = [
      'http://example.com/auth',
      ['java', 'script:alert(1)'].join(''),
      'file:///etc/passwd',
      'data:text/html,hi',
      'https://user:pass@example.com/auth',
      'https://localhost/auth',
      'https://127.0.0.1/auth',
      'https://10.0.0.1/auth',
      'https://169.254.169.254/latest/meta-data',
      'https://[::1]/auth',
      'https://printer.local/auth',
      'https://vault.svc/auth',
      `https://example.com/${'a'.repeat(2040)}`,
    ]

    for (const candidate of bad) {
      expect(validateElicitationUrl(candidate).ok).toBe(false)
    }
  })
})
