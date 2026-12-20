import assert from 'node:assert/strict'
import test from 'node:test'

import {
  parseElicitationCard,
  parseElicitationListResponse,
  parseExpandedPrompt,
  parseMcpPromptsResponse,
  validateHttpsUrl,
  validatePromptArgs,
} from '../../../shared/mexerica/mcp-extras.ts'
import { buildValidatedFormPayload } from './formValidation.ts'

test('validateHttpsUrl accepts public https and rejects http, javascript, file, and credentials', () => {
  assert.deepEqual(validateHttpsUrl('https://auth.example.com/oauth?s=1'), {
    ok: true,
    url: 'https://auth.example.com/oauth?s=1',
    host: 'auth.example.com',
  })
  assert.equal(validateHttpsUrl('http://auth.example.com/oauth').ok, false)
  assert.equal(validateHttpsUrl(['java', 'script:alert(1)'].join('')).ok, false)
  assert.equal(validateHttpsUrl('file:///etc/passwd').ok, false)
  assert.equal(validateHttpsUrl('https://user:pass@auth.example.com/oauth').ok, false)
  assert.equal(validateHttpsUrl(`https://example.com/${'a'.repeat(2040)}`).ok, false)
})

test('parseElicitationCard parses form and url cards and drops invalid URL cards', () => {
  const form = parseElicitationCard({
    id: 'elic-1',
    version: 1,
    mode: 'form',
    serverId: 'a'.repeat(24),
    serverName: 'github',
    message: 'Enter branch',
    fields: [{ key: 'branch', type: 'string', label: 'Branch', description: '', required: true }],
    revision: 1,
    createdAt: '2026-12-16T00:00:00.000Z',
    expiresAt: '2026-12-16T00:05:00.000Z',
  })

  assert.equal(form?.mode, 'form')

  const badUrl = parseElicitationCard({
    id: 'elic-2',
    version: 1,
    mode: 'url',
    serverId: 'a'.repeat(24),
    serverName: 'github',
    message: 'Authorize',
    url: 'http://insecure.example.com',
    host: 'insecure.example.com',
    revision: 1,
    createdAt: '2026-12-16T00:00:00.000Z',
    expiresAt: '2026-12-16T00:05:00.000Z',
  })

  assert.equal(badUrl, null)
  assert.equal(parseElicitationListResponse({ version: 1, items: [form, badUrl] })?.length, 1)
})

test('parseMcpPromptsResponse, parseExpandedPrompt, and validatePromptArgs enforce boundaries', () => {
  const parsed = parseMcpPromptsResponse({
    version: 1,
    prompts: [
      {
        serverId: 'b'.repeat(24),
        serverName: 'linear',
        name: 'triage',
        arguments: [{ name: 'issue', required: true }],
      },
    ],
    warnings: [],
  })

  assert.equal(parsed?.prompts.length, 1)
  const prompt = parsed!.prompts[0]!

  assert.deepEqual(validatePromptArgs(prompt, { issue: '' }), {
    ok: false,
    missing: ['issue'],
    tooLong: [],
  })
  assert.deepEqual(validatePromptArgs(prompt, { issue: 'x'.repeat(2001) }), {
    ok: false,
    missing: [],
    tooLong: ['issue'],
  })
  assert.deepEqual(validatePromptArgs(prompt, { issue: 'MEP-897' }), {
    ok: true,
    args: { issue: 'MEP-897' },
  })
  assert.deepEqual(parseExpandedPrompt({ text: 'Hello', omitted: 1, truncated: false }), {
    text: 'Hello',
    omitted: 1,
    truncated: false,
  })
})

test('buildValidatedFormPayload converts date-time values to ISO RFC3339 and rejects invalid dates', () => {
  const fields = [
    {
      key: 'when',
      type: 'string' as const,
      format: 'date-time' as const,
      label: 'When',
      description: '',
      required: true,
    },
  ]
  const stubCopy = {
    requiredFieldError: 'req',
    invalidNumberError: 'num',
    invalidOptionError: 'opt',
    invalidDateTimeError: 'dt',
  } as never

  assert.deepEqual(buildValidatedFormPayload(fields, { when: 'not-a-date' }, stubCopy), {
    ok: false,
    error: 'dt',
  })
  assert.deepEqual(buildValidatedFormPayload(fields, { when: '2026-12-17T10:30' }, stubCopy), {
    ok: true,
    content: { when: new Date('2026-12-17T10:30').toISOString() },
  })
})
