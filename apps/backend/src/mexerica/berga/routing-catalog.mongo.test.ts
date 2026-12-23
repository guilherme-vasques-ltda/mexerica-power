import { describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { createBot } from '@/lib/agent/bots'
import { meetingRecallByokAccounts } from '@/lib/meetings/byok-store'

import { catalogBerga } from './routing'
import { routingSources } from './routing-candidates'
import { routePolicies } from './routing-policy'
import { now, routingTeam } from './routing-test-support'

import type { AgentConversation } from '@/lib/agent/db/shared'

const publicBots = config.mexericaPublicBots.enabled

describe.skipIf(!process.env.TEST_MONGODB_URI)('BERGA catalog in MongoDB', () => {
  const { teamId, mateId, scope, bot } = routingTeam()

  test('visual-only faces supply neither a job nor tags, keeping explicit routing signals', async () => {
    const neutral = await bot({ avatar: 'base' })
    const visual = await createBot(scope.userId, teamId, false, {
      source: { via: 'new_bot' },
      onboarding: true,
      avatar: 'pomarca',
      visualOnlyAvatar: true,
      agentRuntime: 'claude-code',
      runtimeId: 'cloud',
      credentialAccess: null,
    })
    const configured = await bot({
      avatar: 'pomarca',
      visualOnlyAvatar: true,
      credentialAccess: {
        personalCredentialIds: ['linear'],
      } as AgentConversation['credentialAccess'],
    })

    await routePolicies().insertOne({
      teamId,
      userId: scope.userId,
      botId: configured.sessionId,
      summary: 'Revisa contratos',
      capabilities: ['contratos'],
      revision: 1,
      updatedAt: now,
      updatedBy: scope.userId,
    })
    const entries = new Map((await catalogBerga(scope)).map((entry) => [entry.botId, entry]))

    expect(entries.get(visual.sessionId)?.summary).toBe(entries.get(neutral.sessionId)?.summary)
    expect(entries.get(visual.sessionId)?.capabilities).toEqual([])
    expect(entries.get(configured.sessionId)).toMatchObject({
      summary: 'Revisa contratos',
      capabilities: ['linear', 'contratos'],
    })
  })

  test('only an owned ready Bot gets a meeting chat destination, without returning key metadata', async () => {
    const own = await bot()
    const other = await bot({ userId: mateId, public: true })
    const old = config.meetings.newJoinsPaused
    const previous = config.mexericaPublicBots.enabled
    const bindings = meetingRecallByokAccounts()

    try {
      config.meetings.newJoinsPaused = false
      config.mexericaPublicBots.enabled = true
      await bindings.insertOne({ _id: 'fixture', teamId, last4: 'fixture-only' } as never)
      const entries = await catalogBerga(scope)

      expect(entries.find((entry) => entry.botId === own.sessionId)?.meetingJoin).toMatchObject({
        status: 'team',
      })
      expect(entries.find((entry) => entry.botId === other.sessionId)?.meetingJoin).toBeUndefined()
      expect(JSON.stringify(entries)).not.toContain('fixture-only')
      await bindings.updateOne({ teamId }, { $set: { keyRejectedAt: new Date() } })
      expect(
        (await catalogBerga(scope)).find((entry) => entry.botId === own.sessionId)?.meetingJoin,
      ).toEqual({ status: 'key_rejected' })
    } finally {
      config.meetings.newJoinsPaused = old
      config.mexericaPublicBots.enabled = previous
      await bindings.deleteMany({ teamId })
    }
  })

  test('the catalog lists own Bots, and public ones only while public Bots are on, without private data', async () => {
    let probed = 0

    routingSources.fetchRuntimeQuota = () => {
      probed++

      return Promise.reject(new Error('the catalog must not read quotas through routing'))
    }
    const own = await bot({
      title: 'Inbox',
      avatar: 'pomarca',
      credentialAccess: {
        githubInstallationIds: ['inst-123'],
        awsRoleIds: [],
        personalCredentialIds: ['linear'],
        mcpServerIds: ['srv-9'],
      } as unknown as AgentConversation['credentialAccess'],
      workspace: { kind: 'folder', path: '/Users/gui/secreto', runtimeId: 'cloud' },
    })
    const homeless = await bot({ title: 'Sem máquina', runtimeId: undefined })
    const pub = await bot({ userId: mateId, title: 'Público', public: true })
    const hidden = await bot({ userId: mateId, title: 'Privado do colega' })

    await routePolicies().insertOne({
      teamId,
      userId: mateId,
      botId: pub.sessionId,
      summary: 'Atende clientes',
      capabilities: ['atendimento'],
      runtimeIds: ['segredo-do-colega'],
      revision: 1,
      updatedAt: now,
      updatedBy: mateId,
    })
    const slack = await bot({ title: 'Do Slack', external: 'slack' })

    config.mexericaPublicBots.enabled = false
    expect((await catalogBerga(scope)).map((entry) => entry.botId)).not.toContain(pub.sessionId)
    config.mexericaPublicBots.enabled = true
    const catalog = await catalogBerga(scope).finally(() => {
      config.mexericaPublicBots.enabled = publicBots
    })
    const byId = new Map(catalog.map((entry) => [entry.botId, entry]))
    const text = JSON.stringify(catalog)

    expect(byId.get(own.sessionId)).toMatchObject({
      name: 'Inbox',
      access: 'delegate',
      owned: true,
      runtimeId: 'cloud',
      runtime: 'Nuvem do time',
      provider: 'claude-code',
      busy: false,
      rule: 'Sem regra: usa a máquina e o modelo do próprio Bot.',
    })
    expect(byId.get(own.sessionId)?.capabilities).toEqual(
      expect.arrayContaining(['pomarca', 'diretoria', 'github', 'linear', 'mcp', 'project-folder']),
    )
    expect(byId.get(own.sessionId)?.capabilities).not.toContain('aws')
    expect(byId.get(homeless.sessionId)).toMatchObject({
      ready: false,
      unavailable: 'runtime_missing',
    })
    expect(byId.get(pub.sessionId)).toMatchObject({
      access: 'group',
      owned: false,
      summary: 'Atende clientes',
    })
    expect(byId.get(pub.sessionId)?.capabilities).toContain('atendimento')
    expect(byId.get(pub.sessionId)).not.toHaveProperty('runtimeId')
    expect(byId.get(pub.sessionId)).not.toHaveProperty('rule')
    expect(byId.has(hidden.sessionId)).toBe(false)
    expect(byId.has(slack.sessionId)).toBe(false)
    for (const secret of ['SEGREDO', 'inst-123', 'srv-9', '/Users/gui', 'segredo-do-colega'])
      expect(text).not.toContain(secret)
    expect(probed).toBe(0)
  })
})
