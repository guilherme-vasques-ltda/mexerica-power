import { describe, expect, test } from 'bun:test'

import { contactPayload, contactOperations } from './contact'
import { directoryOperations } from './directory'
import { emailChange } from './email-change'
import { publicModel, modelInfo } from './provider-labels'

const person = { id: '0123456789abcdef01234567', email: 'pessoa@example.test' }

describe('people directory', () => {
  test('all unmasked lookups and writes require the respective people grants', () => {
    expect(Object.keys(directoryOperations(() => 'term'))).toHaveLength(3)
    for (const op of Object.values(directoryOperations(() => 'term')))
      expect(op.capability).toBe('people.read')
    for (const op of Object.values(contactOperations)) expect(op.capability).toBe('people.act')
  })

  test('a confirmation belongs to the person, address, action and message', () => {
    const payload = { ...person, action: 'message', value: 'Olá' }
    const first = contactPayload(payload)

    expect(first).toBeTruthy()
    for (const patch of [
      { value: 'Outra mensagem' },
      { action: 'password-code', value: '' },
      { email: 'other@example.test' },
      { id: '0123456789abcdef01234568' },
    ]) {
      expect(contactPayload({ ...payload, ...patch })?.content).not.toEqual(first?.content)
    }
  })

  test('malformed requests stop before a challenge', () => {
    for (const patch of [
      { action: 'unknown' },
      { action: 'message', value: '   ' },
      { action: 'message', value: 'x'.repeat(3001) },
      { action: 'change-email', value: 'pessoa@example.test' },
      { action: 'change-email', value: 'invalid' },
      { action: 'change-email', value: 'a@example.test\nb@example.test' },
    ])
      expect(contactPayload({ ...person, ...patch })).toBeNull()
  })

  test('model maker, gateway and hosting are independent', () => {
    expect(modelInfo('openrouter', 'anthropic/claude-sonnet-4')).toEqual({
      vendor: 'Anthropic',
      hosting: 'cloud',
    })
    expect(modelInfo('ollama-local', 'llama-3').hosting).toBe('self')
    expect(modelInfo('custom', null)).toEqual({ vendor: null, hosting: null })
    expect(publicModel('https://example.test/private?token=123')).toBeNull()
    expect(publicModel('sk-test-private')).toBeNull()
    expect(publicModel('openai/cliente-interno')).toBeNull()
    expect(publicModel('openai/gpt-4.1-sala-privada')).toBeNull()
    expect(publicModel('openai/gpt-4.1')).toBe('openai/gpt-4.1')
  })
})

describe('forms for the account holder', () => {
  for (const path of ['/', '/password']) {
    test(`GET is inert and the forms reject cross-site submissions at ${path}`, async () => {
      const view = await emailChange.request(`https://example.test${path}`)

      expect(view.status).toBe(200)
      expect(view.headers.get('Cache-Control')).toContain('no-store')
      expect(view.headers.get('Content-Security-Policy')).toContain("form-action 'self'")
      const html = await view.text()

      expect(html).toContain('method="post"')
      const rejected = await emailChange.request(`https://example.test${path}`, {
        method: 'POST',
        headers: { 'sec-fetch-site': 'cross-site' },
      })

      expect(rejected.status).toBe(400)
    })
  }
})
