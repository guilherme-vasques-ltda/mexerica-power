// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { readFileSync } from 'node:fs'

import { expect, test } from 'bun:test'

import { systemSender } from '@/lib/agent/message-system-sender'
import { queueHead } from '@/lib/agent/pending-queue'
import { hiddenSkills } from '@/lib/claude-code-preview/hidden-skills'
import { resourceInstructions } from '@/lib/agent/resource-instructions'

import { ERROR_COPY } from '../error-copy'

import { Ambiguous, Blocked, Mismatch, Rejected } from './adapter'
import { operation, providers } from './contract'
import { requirePerson } from './routes'
import { attestedDirect } from './runtime'
import { connectQuota, tooFast, verificationError } from './verification'

test('management and approval require a signed-in human session', () => {
  expect(() => requirePerson({ sessionId: 'human' })).not.toThrow()
  for (const auth of [
    {},
    { sessionId: 's', agentRun: true as const },
    { sessionId: 's', cliToken: {} as never },
  ]) {
    expect(() => requirePerson(auth)).toThrow()
  }
})

test('direct access is bound to the exact signed-in post and live stream', () => {
  const stamp = { streamId: 'current', messageId: 'signed' }

  expect(attestedDirect('signed', stamp, 'current')).toBe(true)
  expect(attestedDirect('signed', undefined, 'current')).toBe(false)
  expect(attestedDirect('signed', { ...stamp, channelId: 'shared' }, 'current')).toBe(false)
  expect(attestedDirect('forged', stamp, 'current')).toBe(false)
  expect(attestedDirect('signed', stamp, 'stale')).toBe(false)
  expect(resourceInstructions('mexerica:plugins')).toContain('assigned local steps')
  expect(resourceInstructions('mexerica:plugins')).not.toContain('GitHub')
})

test('rejects forged identities, unspecified services, raw tool and approval payloads', () => {
  for (const op of [
    { kind: 'list', userId: 'other' },
    { kind: 'list', sessionId: '__proto__' },
    { kind: 'list', teamId: 'other' },
    { kind: 'tools/call', name: 't3_thread_launch' },
    { kind: 'confirm', id: crypto.randomUUID(), revision: crypto.randomUUID(), steps: [] },
    {
      kind: 'connect',
      name: 'X',
      target: { provider: 'external', project: 'p' },
      token: 'fake',
      grants: {},
    },
    {
      kind: 'connect',
      name: 'X',
      target: { provider: 'capy', project: 'p' },
      token: 'fake',
      grants: { bot: 'admin' },
    },
  ])
    expect(operation.safeParse(op).success).toBe(false)
})

test('built-in skills follow the supported providers and native tool contract', () => {
  const read = (name: string) =>
    readFileSync(
      new URL(`../../lib/agent/builtin-skills/skills/${name}/SKILL.md`, import.meta.url),
      'utf8',
    )
  const orchestration = read('coding-plugins')

  for (const tool of [
    'plugin_destinations',
    'plugin_propose',
    'plugin_status',
    'plugin_result',
    'plugin_local_finish',
  ])
    expect(orchestration).toContain(tool)
  for (const provider of providers) {
    const skill = read(`plugin-${provider}`)

    expect(skill).toContain(`name: plugin-${provider}`)
    expect(skill).toContain('plugin_destinations')
    expect(skill).toContain('plugin_propose')
    expect(skill).toContain('human confirmation')
  }
  expect(read('composio-catalog')).toContain('coding-plugins')
})

test('the private plugin wake is isolated even in a backlog', () => {
  const other = {
    source: 'agent.resource',
    id: 'a',
    renderedText: 'a',
    receivedAt: new Date().toISOString(),
  }
  const wake = {
    ...other,
    id: 'plugins-local',
    metadata: systemSender('mexerica:plugins', 'Mexerica Plugins'),
  }

  expect(queueHead([other, wake, other], 'u')).toEqual([other])
  expect(queueHead([wake, other], 'u')).toEqual([wake])
})

test('development skill discovery depends on the Bot grants, never on a generic MCP connection', () => {
  const none = hiddenSkills([{ provider: 'capy', id: 'connector' }])

  expect(none).toContain('coding-plugins')
  for (const provider of providers) expect(none).toContain('plugin-' + provider)
  const one = hiddenSkills([], ['capy'])

  expect(one).not.toContain('coding-plugins')
  expect(one).not.toContain('plugin-capy')
  expect(one).toContain('plugin-devin')
})

test('a refused verification keeps a stable code and a translated text, never the service words', () => {
  const cases: [unknown, string, 403 | 422][] = [
    [new Rejected('HTTP 401 secret detail', 401), 'plugin_credential_rejected', 422],
    [new Rejected('HTTP 403', 403), 'plugin_permission_denied', 403],
    [new Rejected('HTTP 400 invalid_token', 400, true), 'plugin_credential_rejected', 422],
    [new Rejected('HTTP 404', 404), 'plugin_target_not_found', 422],
    [new Mismatch('Captain não pertence ao projeto.'), 'plugin_target_mismatch', 422],
    [new Ambiguous('Mais de um projeto corresponde.', 404), 'plugin_target_ambiguous', 422],
    [new Blocked('Endereço do serviço bloqueado.'), 'plugin_endpoint_blocked', 422],
    [new Rejected('Configuração ou entrada inválida do plugin.'), 'plugin_target_invalid', 422],
    [new Rejected('HTTP 429', 429), 'plugin_verification', 422],
    [new Error('Serviço indisponível; resultado da operação incerto.'), 'plugin_verification', 422],
  ]

  for (const [error, code, status] of cases) {
    const refused = verificationError(error)

    expect(refused.status).toBe(status)
    expect(refused.code).toBe(code)
    expect(refused.message).not.toContain('HTTP')
    expect(ERROR_COPY[code]?.en).toBe(refused.message)
    expect(ERROR_COPY[code]?.['pt-BR']).toBeTruthy()
  }
})

test('connect attempts are limited to ten a minute per person in a team', async () => {
  const scope = { teamId: `team-${crypto.randomUUID()}`, userId: `user-${crypto.randomUUID()}` }
  const answers: string[] = []

  for (let i = 0; i < 11; i++) answers.push(await connectQuota(scope))
  expect(answers.slice(0, 10).every((a) => a === 'allowed')).toBe(true)
  expect(answers[10]).toBe('limited')
  expect(await connectQuota({ ...scope, teamId: `team-${crypto.randomUUID()}` })).toBe('allowed')
  const refused = tooFast()

  expect(refused.status).toBe(429)
  expect(ERROR_COPY[refused.code]?.en).toBe(refused.message)
})
