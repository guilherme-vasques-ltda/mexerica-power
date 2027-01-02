// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { Collection, ObjectId } from 'mongodb'

import { removeTestTeam, seedActiveTeam } from '@/lib/test/team-membership-fixture'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { systemSender } from '@/lib/agent/message-metadata'
import { closeDb, connectDb, mongo } from '@/lib/db'

import { collectQuotes, verifiedQuotes } from '../memory-control/evidence'
import { digest, preferences, settings, updatePreferences } from '../memory-control/settings'
import { BERGA_TEAM_DATA } from '../team-data/berga-data'

import { runAutopilotDiagnostic } from './autopilot'
import { setupAutopilotAudit } from './autopilot-audit'
import { runAutonomousNudges } from './autopilot-auto'
import { fixedAutoReply } from './autopilot-auto-policy'
import { classifyCandidate } from './autopilot-classifier'
import { deliverAutopilotReply } from './autopilot-deliver'
import { answerAutopilotRule, listAutopilotRules, suggestAutopilotRules } from './autopilot-rules'
import { autopilotRuleId, CLOSED_RULE_TTL_MS, toRuleEvidenceDoc } from './autopilot-rules-policy'
import {
  autopilotRulesCollection as rules,
  findAutopilotRuleDoc,
  listAutopilotRuleDocs,
  setupAutopilotRules,
  upsertSuggestedAutopilotRule,
} from './autopilot-rules-store'
import { setupAutopilotSettings, updateAutopilotSettings } from './autopilot-settings'
import { setupAutopilot } from './autopilot-store'
import { briefPreferences } from './brief-store'

import type { DeliverDeps } from './autopilot-deliver'
import type { AutopilotRulesDeps } from './autopilot-rules'
import type { AutopilotRuleDoc, PromptAutopilotRule } from './autopilot-rules-policy'
import type { Scope } from './proposal-store'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'
import type { CommandStartedEvent } from 'mongodb'

const oid = () => new ObjectId().toHexString()
const scope = { teamId: oid(), userId: oid() }
const teammate = { ...scope, userId: oid() }
const elsewhere = { ...scope, teamId: oid() }
const padded = {
  teamId: ` ${scope.teamId.toUpperCase()}`,
  userId: `${scope.userId.toUpperCase()} `,
}
const idle = new Date(Date.now() - 15 * 60_000)
const paused = { status: 409, code: 'berga_autopilot_memory_paused' }
const stale = { status: 409, code: 'berga_autopilot_rule_evidence_stale' }
const draft: PromptAutopilotRule = {
  kind: 'nudge_preference',
  title: 'Short drafts',
  instruction: 'Keep assisted replies short and clear.',
}
const preference = 'I prefer short replies for stalled tasks.'
const enable = (id: string, revision = 1, deps?: Partial<AutopilotRulesDeps>) =>
  answerAutopilotRule(scope, id, { revision, decision: 'enable' }, deps)
const pause = () => updatePreferences(scope, { revision: 0, paused: true })

function message(sessionId: string, text: string, index = 0): AgentMessage {
  return {
    _id: new ObjectId(),
    messageId: randomUUID(),
    sessionId,
    userId: scope.userId,
    index,
    role: 'user',
    parts: [{ type: 'text', text }],
    metadata: {
      version: 1,
      source: 'nuphos',
      sentAt: idle.toISOString(),
      sender: { type: 'user', id: scope.userId, displayName: 'Owner' },
    },
    createdAt: idle,
    updatedAt: idle,
  }
}

async function task(text = preference, extra: Partial<AgentConversation> = {}) {
  const sessionId = randomUUID()
  const row = message(sessionId, text)

  await agentConversations().insertOne({
    ...scope,
    sessionId,
    title: 'Check tests',
    firstMessage: text,
    messageCount: 1,
    metadata: { source: 'app' },
    generalAccess: 'none',
    createdAt: idle,
    lastActiveAt: idle,
    ...extra,
  })
  await agentMessages().insertOne(row)

  return toRuleEvidenceDoc({
    pointer: { id: row._id!, hash: digest(row.messageId, sessionId, idle, text) },
    sessionId,
    at: idle,
    text,
  })
}

const mine = (refs = [0], rule = draft, overrides: Partial<AutopilotRulesDeps> = {}) =>
  suggestAutopilotRules(padded, 'en', {
    suggestCooldownMs: 0,
    completeViaGateway: () => Promise.resolve(JSON.stringify({ rules: [{ ...rule, refs }] })),
    ...overrides,
  })

async function seed(status: AutopilotRuleDoc['status'], index: number, owner: Scope = scope) {
  const evidence = await task(`Prefer short replies for task ${String(index)}`)
  const title = `Style ${String(index)}`
  const _id = autopilotRuleId(owner, draft.kind, title, draft.instruction)
  const now = new Date()

  await rules().insertOne({
    ...owner,
    ...draft,
    _id,
    title,
    status,
    evidence: [evidence],
    revision: 1,
    createdAt: now,
    updatedAt: now,
    ...(status === 'enabled' ? { enabledAt: now } : {}),
  })

  return _id
}

const monitoring = mongo.options.monitorCommands
const touched = new Set<string>()

function recordCommand({ command, commandName }: CommandStartedEvent) {
  const collection: unknown = command[commandName]

  if (typeof collection === 'string') touched.add(collection)
}

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'Berga operational rules on a MongoDB replica set',
  () => {
    beforeAll(async () => {
      mongo.options.monitorCommands = true
      mongo.on('commandStarted', recordCommand)
      await connectDb()
      await seedActiveTeam(scope.teamId, scope.userId, teammate.userId)
      await setupAutopilotRules()
      await setupAutopilot()
      await setupAutopilotAudit()
      await setupAutopilotSettings()
    })
    afterAll(async () => {
      mongo.off('commandStarted', recordCommand)
      mongo.options.monitorCommands = monitoring
      await removeTestTeam(scope.teamId)
      await closeDb()
    })
    afterEach(async () => {
      await Promise.all(BERGA_TEAM_DATA.map((entry) => entry.eraseTeam?.(scope.teamId)))
      await rules().deleteMany(elsewhere)
      await settings().deleteMany({ teamId: { $in: [scope.teamId, elsewhere.teamId] } })
      await agentMessages().deleteMany({ userId: { $in: [scope.userId, teammate.userId] } })
      await agentConversations().deleteMany({ teamId: scope.teamId })
      expect(touched.has('agent_memories')).toBe(false)
      touched.clear()
    })

    test('uses only operational storage, installs scoped and TTL indexes and erases by team or account', async () => {
      expect(rules().collectionName).toBe('mexerica_berga_autopilot_rules')
      const indexes = await rules().indexes()

      expect(indexes.map((i) => i.key)).toContainEqual({
        teamId: 1,
        userId: 1,
        status: 1,
        updatedAt: -1,
      })
      expect(indexes.map((i) => i.key)).toContainEqual({
        teamId: 1,
        userId: 1,
        kind: 1,
        evidenceKey: 1,
      })
      expect(indexes.find((i) => i.key.purgeAt === 1)?.expireAfterSeconds).toBe(0)
      const entry = BERGA_TEAM_DATA.find((e) => e.collection === rules().collectionName)!

      await task()
      const {
        rules: [item],
      } = await mine()

      await enable(item!.id)
      expect(await findAutopilotRuleDoc(padded, item!.id)).not.toHaveProperty('purgeAt')
      await answerAutopilotRule(padded, item!.id, { decision: 'revoke', revision: 1 })
      expect((await findAutopilotRuleDoc(scope, item!.id))?.purgeAt).toBeInstanceOf(Date)
      expect(touched).toContain('agent_messages')
      expect(touched).toContain('mexerica_memory_controls')
      expect(touched).toContain(rules().collectionName)
      await seed('enabled', 1, teammate)
      await seed('suggested', 2, elsewhere)
      await entry.eraseTeam!(scope.teamId)
      expect(await rules().countDocuments({ teamId: scope.teamId })).toBe(0)
      expect(await rules().countDocuments(elsewhere)).toBe(1)
      await seed('enabled', 3, teammate)
      await entry.eraseAccount!(scope.userId)
      expect(await rules().countDocuments(elsewhere)).toBe(0)
      expect(await rules().countDocuments(teammate)).toBe(1)
    })

    test('mines only attested private owner text, excluding delegated, shared, ignored, temporary, synthetic and sensitive sources', async () => {
      await task('Shared statement', { participantIds: [teammate.userId] })
      await task('Delegated statement', {
        delegation: { requestId: randomUUID(), promptHash: 'digest' },
      })
      const ignored = await task('Ignored statement')
      const temporary = await task('Temporary statement')
      const clean = await task()

      await updatePreferences(scope, {
        revision: 0,
        ignoreSource: { id: ignored.sessionId, enabled: true },
        temporaryTask: { id: temporary.sessionId, enabled: true },
      })
      const { sessionId } = clean
      const synthetic = ['auto', 'assisted'].map((mode, i) => ({
        ...message(sessionId, `Synthetic reply ${mode}`, i + 1),
        metadata: systemSender(`berga-autopilot:${mode}`, 'Berga Autopilot'),
      }))

      await agentMessages().insertMany([
        ...synthetic,
        { ...message(sessionId, 'Someone else wrote this', 3), userId: teammate.userId },
        {
          ...message(sessionId, 'Wrong sender identity', 4),
          metadata: {
            ...message(sessionId, 'ignored').metadata!,
            sender: { type: 'user', id: teammate.userId, displayName: 'Other' },
          },
        },
        ...[
          'Reach me at human@example.com',
          'Meu CPF é 123.456.789-10',
          'My password is sensitive',
          'Keep ghp_1234567890abcdefghijklmnopqrstuvwxyz safe',
          'My ｐａｓｓｗｏｒｄ is private',
          'Contact owner＠example.com',
          'Call me at +1 (202) 555-0142',
          'My card is 4111 1111 1111 1111',
          'My pass\u034fword is private',
        ].map((text, i) => message(sessionId, text, i + 5)),
      ])
      const quotes = await collectQuotes(scope, await preferences(scope), [])

      expect(quotes.map(toRuleEvidenceDoc)).toEqual([clean])
      let prompt = ''
      const result = await mine([0], draft, {
        completeViaGateway: (_owner, _system, input) => {
          prompt = input

          return Promise.resolve(null)
        },
      })

      expect(prompt.split('\n')[2]).toBe(JSON.stringify([{ ref: 0, text: preference }]))
      expect(result.suggested).toBe(1)
      expect(result.rules[0]?.evidence).toEqual([
        { sessionId, at: idle.toISOString(), text: preference },
      ])
      expect((await rules().findOne(scope))?.evidence).toEqual([clean])
    })

    test('a pause before collection rejects learning and enabling without calling the model', async () => {
      const id = await seed('suggested', 1)

      await pause()
      let calls = 0

      await expect(
        mine([0], draft, {
          completeViaGateway: () => {
            calls++

            return Promise.resolve(null)
          },
        }),
      ).rejects.toMatchObject(paused)
      await expect(enable(id)).rejects.toMatchObject(paused)
      expect(calls).toBe(0)
      expect(await listAutopilotRules(scope)).toMatchObject({
        memoryPaused: true,
        rules: [{ id, status: 'suggested', revision: 1 }],
      })
    })

    for (const phase of ['collection', 'model', 'before insert', 'before enable'] as const) {
      test(`a pause during ${phase} prevents unauthorized writes`, async () => {
        await task()
        const id = phase === 'before enable' ? (await mine()).rules[0]!.id : undefined
        let calls = 0
        const deps: Partial<AutopilotRulesDeps> = {
          collectQuotes: async (...args) => {
            const quotes = await collectQuotes(...args)

            if (phase === 'collection') await pause()

            return quotes
          },
          completeViaGateway: async () => {
            calls++
            if (phase === 'model') await pause()

            return null
          },
          verifiedQuotes: async (...args) => {
            const quotes = await verifiedQuotes(...args)

            if (!args[3] && ((phase === 'before insert' && calls > 0) || phase === 'before enable'))
              await pause()

            return quotes
          },
        }

        await expect(id ? enable(id, 1, deps) : mine([0], draft, deps)).rejects.toMatchObject(
          paused,
        )
        expect(calls).toBe(phase === 'collection' || id ? 0 : 1)
        expect(await rules().countDocuments(scope)).toBe(id ? 1 : 0)
        if (id)
          expect(await findAutopilotRuleDoc(scope, id)).toMatchObject({
            status: 'suggested',
            revision: 1,
          })
      })
    }

    for (const action of ['mine', 'enable'] as const) {
      test(`a pause winning the write conflict forces ${action} to retry against paused controls`, async () => {
        await task()
        const pending = action === 'enable' ? (await mine()).rules[0] : undefined
        const write = Object.getOwnPropertyDescriptor(Collection.prototype, 'updateOne')!
          .value as Collection['updateOne']
        let raced = false

        // Interleave after the transaction's snapshot read but before its lock write.
        using lock = spyOn(Collection.prototype, 'updateOne').mockImplementation(async function (
          this: Collection,
          ...args: Parameters<typeof write>
        ) {
          if (
            !raced &&
            this.collectionName === settings().collectionName &&
            args[2]?.session?.inTransaction()
          ) {
            raced = true
            await pause()
          }

          return write.apply(this, args)
        })

        await expect(pending ? enable(pending.id) : mine()).rejects.toMatchObject(paused)
        expect(lock).toHaveBeenCalled()
        expect(raced).toBe(true)
        expect(await rules().countDocuments(scope)).toBe(pending ? 1 : 0)
        expect(await rules().countDocuments({ ...scope, status: 'enabled' })).toBe(0)
        expect((await settings().findOne(scope))?.writeSeq ?? 0).toBe(pending ? 1 : 0)
      })
    }

    for (const change of ['deleted', 'shared', 'ignored', 'temporary', 'edited'] as const) {
      test(`${change} evidence hides suggestions while active rules stay visible and revocable`, async () => {
        const { sessionId } = await task()
        const pending = (await mine()).rules[0]!
        const active = (
          await mine([0], { ...draft, kind: 'boundary', title: 'Review drafts' })
        ).rules.find((r) => r.id !== pending.id)!

        await enable(active.id)
        if (change === 'deleted') await agentConversations().deleteOne({ sessionId })
        if (change === 'shared')
          await agentConversations().updateOne(
            { sessionId },
            { $set: { participantIds: [teammate.userId] } },
          )
        if (change === 'edited')
          await agentMessages().updateOne(
            { sessionId },
            { $set: { parts: [{ type: 'text', text: 'Different preference' }] } },
          )
        if (change === 'ignored' || change === 'temporary')
          await updatePreferences(scope, {
            revision: 0,
            [change === 'ignored' ? 'ignoreSource' : 'temporaryTask']: {
              id: sessionId,
              enabled: true,
            },
          })
        expect((await listAutopilotRules(scope)).rules).toMatchObject([
          { id: active.id, status: 'enabled', evidence: [] },
        ])
        await expect(enable(pending.id)).rejects.toMatchObject(stale)
        expect(
          (await answerAutopilotRule(scope, active.id, { revision: 1, decision: 'revoke' })).rule
            .status,
        ).toBe('revoked')
        expect((await listAutopilotRules(scope)).rules).toEqual([])
      })
    }

    test('a message deleted between verification and insert cannot be stored as a quote', async () => {
      await task()
      let reads = 0
      const result = await mine([0], draft, {
        verifiedQuotes: async (...args) => {
          const quotes = await verifiedQuotes(...args)

          if (++reads === 2) await agentMessages().deleteOne({ _id: args[2][0]!.id })

          return quotes
        },
      })

      expect(result.suggested).toBe(0)
      expect(await rules().countDocuments(scope)).toBe(0)
    })

    test('sharing a task during collection prevents disclosure to the model', async () => {
      const { sessionId } = await task()
      let calls = 0
      const result = await mine([0], draft, {
        collectQuotes: async (...args) => {
          const quotes = await collectQuotes(...args)

          await agentConversations().updateOne(
            { sessionId },
            { $set: { participantIds: [teammate.userId] } },
          )

          return quotes
        },
        completeViaGateway: () => {
          calls++

          return Promise.resolve(null)
        },
      })

      expect(result.suggested).toBe(0)
      expect(calls).toBe(0)
    })

    test('a source excluded during collection never reaches the model', async () => {
      const { sessionId } = await task()
      let calls = 0
      const result = await mine([0], draft, {
        collectQuotes: async (...args) => {
          const quotes = await collectQuotes(...args)

          await updatePreferences(scope, {
            revision: 0,
            ignoreSource: { id: sessionId, enabled: true },
          })

          return quotes
        },
        completeViaGateway: () => {
          calls++

          return Promise.resolve(null)
        },
      })

      expect(result.suggested).toBe(0)
      expect(calls).toBe(0)
    })

    test('partly stale suggestions cannot be enabled and must not invite review', async () => {
      const first = await task()

      await task('Keep drafts concise in support tasks.')
      const item = (await mine([0, 1])).rules[0]!

      expect(item.evidence).toHaveLength(2)
      await agentMessages().deleteMany({ sessionId: first.sessionId })
      await expect(enable(item.id)).rejects.toMatchObject(stale)
      expect((await listAutopilotRules(scope)).rules).toEqual([])
    })

    test('the locked enable re-verifies message contents in the transaction after preflight', async () => {
      const id = await seed('suggested', 1)
      let inTransaction = false

      await expect(
        enable(id, 1, {
          verifiedQuotes: async (owner, prefs, refs, session) => {
            const result = await verifiedQuotes(owner, prefs, refs, session)

            if (session) inTransaction = session.inTransaction()
            else await agentMessages().deleteOne({ _id: refs[0]!.id })

            return result
          },
        }),
      ).rejects.toMatchObject(stale)
      expect(inTransaction).toBe(true)
      expect(await findAutopilotRuleDoc(scope, id)).toMatchObject({
        revision: 1,
        status: 'suggested',
      })
      expect(await settings().findOne(scope)).toBeNull()
    })

    for (const decision of ['dismiss', 'revoke'] as const) {
      test(`${decision} blocks rewrites, overlapping evidence and refresh through another suggestion`, async () => {
        await task()
        await task('I prefer brief answers for routine work.')
        const first = (await mine([0])).rules[0]!

        if (decision === 'revoke') await enable(first.id)
        await answerAutopilotRule(scope, first.id, { revision: 1, decision })
        const rewrite = {
          ...draft,
          title: 'Concise style',
          instruction: 'Use brief phrases for assisted drafts.',
        }

        for (const refs of [[0], [1, 0]]) {
          const result = await mine(refs, rewrite)

          expect(result.rules).toEqual([])
          expect(result.suggested).toBe(0)
        }
        const unrelated = (await mine([1], rewrite)).rules[0]!
        const retry = await mine([0], rewrite)

        expect(retry.rules).toEqual([unrelated])
      })
    }

    test('a change of category cannot reintroduce a dismissed quote', async () => {
      await task()
      const first = (await mine()).rules[0]!

      await answerAutopilotRule(scope, first.id, { revision: 1, decision: 'dismiss' })
      const retry = await mine([0], {
        kind: 'boundary',
        title: 'Limit length',
        instruction: 'Avoid long answers in assisted drafts.',
      })

      expect(retry.rules).toEqual([])
    })

    test('old messages stop being mined by the time the closed rule TTL expires', async () => {
      await task()
      const first = (await mine()).rules[0]!

      await answerAutopilotRule(scope, first.id, { revision: 1, decision: 'dismiss' })
      const closed = await findAutopilotRuleDoc(scope, first.id)

      expect(closed?.purgeAt?.getTime()).toBe(closed!.updatedAt.getTime() + CLOSED_RULE_TTL_MS)
      // Emulate the TTL monitor without sleeping or changing the server clock.
      await rules().deleteOne({ ...scope, _id: first.id })
      const retry = await mine([0], draft, { now: () => closed!.purgeAt! })

      expect(retry.suggested).toBe(0)
      expect(await rules().countDocuments(scope)).toBe(0)
    })

    test('refresh invalidates old approvals and mixed case aliases do not cross users or teams', async () => {
      await task()
      const item = (await mine()).rules[0]!
      const refreshed = await mine()

      expect(refreshed.suggested).toBe(0)
      expect(refreshed.rules[0]).toMatchObject({ id: item.id, revision: 2 })
      await expect(enable(item.id)).rejects.toMatchObject({ status: 409, code: 'conflict' })
      for (const other of [teammate, elsewhere]) {
        expect(await listAutopilotRuleDocs(other)).toEqual([])
        expect(await findAutopilotRuleDoc(other, item.id)).toBeNull()
        for (const decision of ['enable', 'dismiss', 'revoke'] as const) {
          await expect(
            answerAutopilotRule(other, item.id, { decision, revision: 2 }),
          ).rejects.toMatchObject({ status: 404, code: 'not_found' })
        }
      }
      await enable(item.id, 2)
      expect(await rules().findOne(scope)).toMatchObject({
        _id: item.id,
        status: 'enabled',
        revision: 3,
      })
    })

    test('four simultaneous approvals for the final slot admit exactly one, then stale revokes converge', async () => {
      for (let i = 0; i < 11; i++) await seed('enabled', i)
      const ids = await Promise.all([11, 12, 13, 14].map((i) => seed('suggested', i)))
      const results = await Promise.allSettled(ids.map((id) => enable(id)))
      const wins = results.filter((result) => result.status === 'fulfilled')

      expect(wins).toHaveLength(1)
      const failures = results.filter((result) => result.status === 'rejected')

      expect(failures).toHaveLength(3)
      for (const result of failures)
        expect(result.reason).toMatchObject({ status: 409, code: 'berga_autopilot_rules_limit' })
      expect(await rules().countDocuments({ ...scope, status: 'enabled' })).toBe(12)
      const id = wins[0]!.value.rule.id
      const revoked = await Promise.all(
        [1, 1, 1, 1].map((revision) =>
          answerAutopilotRule(padded, id, { decision: 'revoke', revision }),
        ),
      )

      for (const result of revoked) {
        expect(result.rule).toEqual(revoked[0]!.rule)
        expect(result.rule).toMatchObject({ status: 'revoked', revision: 3, evidence: [] })
      }
      expect(await rules().countDocuments({ ...scope, status: 'enabled' })).toBe(11)
      expect(await findAutopilotRuleDoc(scope, id)).toMatchObject({
        status: 'revoked',
        revision: 3,
      })
    })

    test('a burst at a cold scope caps suggestions at eight and lists every one of twelve active rules', async () => {
      const active = await Promise.all(Array.from({ length: 12 }, (_, i) => seed('enabled', i)))
      const quotes = await Promise.all(
        Array.from({ length: 16 }, (_, i) => task(`Use concise replies for topic ${String(i)}`)),
      )
      const outcomes = await Promise.all(
        quotes.map((quote, i) =>
          upsertSuggestedAutopilotRule(i % 2 ? padded : scope, {
            ...draft,
            title: `Topic ${String(i)}`,
            evidence: [quote],
          }),
        ),
      )

      expect(outcomes.filter((result) => result === 'created')).toHaveLength(8)
      expect(await rules().countDocuments({ ...scope, status: 'suggested' })).toBe(8)
      const docs = await listAutopilotRuleDocs(padded)

      expect(docs.filter((d) => d.status === 'suggested')).toHaveLength(8)
      expect(new Set(docs.filter((d) => d.status === 'enabled').map((d) => d._id))).toEqual(
        new Set(active),
      )
      expect((await listAutopilotRules(scope)).rules).toHaveLength(20)
    }, 15000)

    const nudge = {
      verdict: 'nudge',
      reasonCode: 'awaiting_confirmation',
      confidence: 'high',
      summary: 'Ready to test.',
      suggestedReply: 'Run the tests please.',
    }

    for (const [scenario, baseline, expected, sent, refused] of [
      ['safe draft', nudge, { reasonCode: 'awaiting_confirmation' }, 1, 0],
      [
        'human decision',
        { ...nudge, verdict: 'needs_user', reasonCode: 'needs_decision' },
        { verdict: 'needs_user' },
        0,
        0,
      ],
      ['low confidence', { ...nudge, confidence: 'low' }, { confidence: 'low' }, 0, 1],
      ['ineligible reason', { ...nudge, reasonCode: 'unclear' }, { reasonCode: 'unclear' }, 0, 1],
      [
        'unsafe draft',
        { ...nudge, suggestedReply: 'Deploy to production.' },
        { confidence: 'medium' },
        0,
        1,
      ],
      [
        'unsafe summary',
        { ...nudge, summary: 'Ready to delete files.' },
        { confidence: 'medium' },
        0,
        1,
      ],
    ] as const) {
      test(`autonomous delivery with a style preference and ${scenario}`, async () => {
        await briefPreferences().insertOne({
          ...scope,
          quietStart: 0,
          quietEnd: 0,
          updatedAt: idle,
        })
        await updateAutopilotSettings(
          scope,
          { revision: 0, scheduleEnabled: true, autonomousEnabled: true },
          idle,
        )
        await task()
        await enable((await mine()).rules[0]!.id)
        await seed('revoked', 1)
        await seed('dismissed', 2)
        await seed('suggested', 3)
        const { sessionId } = await task('Run the unit tests after patching.')

        await agentMessages().insertOne({
          sessionId,
          userId: scope.userId,
          messageId: randomUUID(),
          index: 1,
          role: 'assistant',
          parts: [{ type: 'text', text: 'Should I run the tests?' }],
          createdAt: idle,
          updatedAt: idle,
        })
        const prompts: string[] = []
        const created: string[] = []
        const diagnostic = await runAutopilotDiagnostic(scope, 'en', {
          onCreated: (id) => created.push(id),
          classify: (owner, candidate, locale, options) =>
            classifyCandidate(owner, candidate, locale, {
              ...options,
              completeViaGateway: (_owner, _system, prompt) => {
                prompts.push(prompt)

                return Promise.resolve(
                  JSON.stringify(
                    prompts.length === 1
                      ? baseline
                      : {
                          ...nudge,
                          reasonCode: 'transient_failure',
                          suggestedReply: 'Custom assisted wording.',
                        },
                  ),
                )
              },
            }),
        })

        expect(diagnostic).toMatchObject({ checked: 1, created: 1, failed: 0 })
        expect(diagnostic.proposals[0]).toMatchObject({ sessionId, ...expected })
        expect(prompts[0]).not.toContain('<owner_operational_rules>')
        expect(prompts).toHaveLength(baseline.verdict === 'nudge' ? 2 : 1)
        if (prompts[1])
          expect(prompts[1]).toContain(
            [
              '<owner_operational_rules>',
              JSON.stringify([draft]),
              '</owner_operational_rules>',
            ].join('\n'),
          )
        const turns: Parameters<DeliverDeps['runTurn']>[0][] = []
        const result = await runAutonomousNudges(scope, created, 'en', {
          deliver: (actor, id, input) =>
            deliverAutopilotReply(actor, id, input, {
              signToken: () => 'test',
              runTurn: (params) => {
                turns.push(params)
                params.frameSink?.frame('data: {"type":"phase","phase":"connecting-model"}\n\n')

                return Promise.resolve({ status: 'completed' })
              },
            }),
        })

        expect(result).toEqual({ sent, refused })
        expect(turns).toHaveLength(sent)
        if (sent)
          expect(turns[0]?.messages.at(-1)).toMatchObject({
            parts: [{ type: 'text', text: fixedAutoReply('awaiting_confirmation', 'en') }],
            metadata: { source: 'agent.resource', sender: { id: 'berga-autopilot:auto' } },
          })
      })
    }
  },
)
