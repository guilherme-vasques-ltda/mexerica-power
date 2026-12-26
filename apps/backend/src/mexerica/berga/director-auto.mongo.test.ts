// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { toollessDeps } from '../toolless-answer'
import { runScheduledDiagnostic } from './autopilot-guards'
import { turnRunner } from '@/lib/agent/turn-runner'
import { closeDb, connectDb } from '@/lib/db'

import { settings as memorySettings, updatePreferences } from '../memory-control/settings'
import { BERGA_TEAM_DATA } from '../team-data/berga-data'

import { dismissAutopilot, sendAutopilotReply } from './autopilot'
import { fixedAutoReply } from './autopilot-auto-policy'
import * as gateway from './autopilot-gateway'
import { readAutopilotSettings, updateAutopilotSettings } from './autopilot-settings'
import { autopilotProposals } from './autopilot-store'
import { briefPreferences } from './brief-store'
import {
  readDirectorView,
  resetDirector,
  updateDirectorSettings,
  wakeDirectorNow,
} from './director'
import { readDirector, listDirectorLog } from './director-store'
import { withDirectorProgress } from './director-progress'
import { editDirectorLesson, removeDirectorLesson, teachDirectorLesson } from './director-lessons'
import { directorPreference } from './director-preference'

import type { AutopilotClassification } from './autopilot-store'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'

const scope = { teamId: new ObjectId().toHexString(), userId: new ObjectId().toHexString() }
const choice: AutopilotClassification = {
  verdict: 'nudge',
  reasonCode: 'awaiting_confirmation',
  confidence: 'high',
  summary: 'Os testes estão prontos.',
  suggestedReply: 'Rode os testes.',
}
const retry: AutopilotClassification = {
  ...choice,
  reasonCode: 'transient_failure',
  summary: 'Falha temporária.',
  suggestedReply: 'Tente de novo.',
}
const sent: string[] = []
const prompts: string[] = []
const routes: (string | undefined)[] = []
let answer: (text: string) => Promise<AutopilotClassification>
const setMode = async (mode: 'autonomous' | 'learning' | 'off') =>
  updateDirectorSettings(scope, {
    mode,
    locale: 'pt-BR',
    revision: (await readDirectorView(scope)).revision,
  })
const consent = () =>
  updateAutopilotSettings(scope, {
    revision: 0,
    scheduleEnabled: true,
    autonomousEnabled: true,
    locale: 'pt-BR',
  })
const wake = () => wakeDirectorNow(scope, { sweep: false })

async function chat(
  text: string,
  extra: Partial<AgentConversation> = {},
  owner = scope,
  question?: string,
) {
  const sessionId = randomUUID()
  const id = randomUUID()
  const turn = randomUUID()

  await agentConversations().insertOne({
    ...owner,
    sessionId,
    avatar: 'synthetic',
    metadata: { source: 'app' },
    generalAccess: 'none',
    claudeCodePreviewContext: { activeTurnKey: turn, ownerRequestId: id },
    ...extra,
  } as AgentConversation)
  const args = {
    ...owner,
    sessionId,
    signedIn: true,
    humanTurn: true,
    origin: 'user',
    actorUserId: owner.userId,
    run: { userId: owner.userId, channelIds: [], streamId: randomUUID() },
    messages: [
      {
        role: 'user',
        id,
        parts: [{ type: 'text', text }],
        metadata: {
          version: 1,
          source: 'nuphos',
          sentAt: new Date().toISOString(),
          sender: { type: 'user', id: owner.userId, displayName: 'Owner' },
        },
      },
    ],
  } as unknown as PreviewChatTurnArgs

  if (question) {
    const common = { sessionId, userId: owner.userId, createdAt: new Date(), updatedAt: new Date() }

    await agentMessages().insertMany([
      {
        ...common,
        role: 'assistant',
        messageId: randomUUID(),
        index: 0,
        parts: [{ type: 'text', text: question }],
      },
      { ...common, role: 'user', messageId: id, index: 1, parts: [{ type: 'text', text }] },
    ] as AgentMessage[])
  }

  return directorPreference(args, turn, 0)
}

async function stalled(
  project = 'app',
  question = 'Posso rodar os testes locais?',
  request = 'Rode os testes locais do projeto.',
  interrupted = false,
) {
  const now = new Date(Date.now() - 15 * 60000)
  const sessionId = randomUUID()

  await agentConversations().insertOne({
    ...scope,
    sessionId,
    title: request,
    firstMessage: request,
    generalAccess: 'none',
    metadata: { source: 'app' },
    messageCount: 2,
    mexericaProjectId: project,
    createdAt: now,
    lastActiveAt: now,
  } as AgentConversation)
  const common = { sessionId, userId: scope.userId, createdAt: now, updatedAt: now }

  await agentMessages().insertMany([
    {
      ...common,
      messageId: randomUUID(),
      role: 'user',
      index: 0,
      metadata: {
        version: 1,
        source: 'nuphos',
        sentAt: now.toISOString(),
        sender: { type: 'user', id: scope.userId, displayName: 'Owner' },
      },
      parts: [{ type: 'text', text: request }],
    },
    {
      ...common,
      messageId: randomUUID(),
      role: 'assistant',
      index: 1,
      parts: [
        { type: 'text', text: question },
        ...(interrupted ? [{ type: 'turn-interrupted', reason: 'timeout' }] : []),
      ],
    },
  ] as AgentMessage[])

  return sessionId
}
async function respond(action: 'accept' | 'edit' | 'dismiss' = 'accept', project = 'app') {
  const sessionId = await stalled(project)

  await wake()
  const proposal = await autopilotProposals().findOne({ ...scope, sessionId, status: 'open' })

  if (!proposal) throw new Error('Expected an open proposal')
  if (action === 'dismiss') await dismissAutopilot(scope, proposal._id)
  else await sendAutopilotReply(scope, proposal._id, action === 'edit' ? { reply: 'Espere.' } : {})
  sent.length = 0
}
describe.skipIf(!process.env.TEST_MONGODB_URI)('Director bounded replies', () => {
  let restore: () => void

  beforeAll(async () => {
    await connectDb()
    const model = spyOn(gateway, 'completeViaMexericaAi').mockImplementation(
      async (_s, _sys, text, _signal, options) => {
        routes.push(options?.routeId)
        prompts.push(text)

        return JSON.stringify(await answer(text))
      },
    )
    const runner = spyOn(turnRunner, 'runAgentForTrigger').mockImplementation((params) => {
      const message = params.messages.at(-1)!
      const first = message.parts[0]

      if (first?.type === 'text') sent.push(first.text)
      params.frameSink?.frame('data: {"type":"phase","phase":"connecting-model"}\n\n')

      return Promise.resolve({ status: 'completed' })
    })

    restore = () => {
      model.mockRestore()
      runner.mockRestore()
    }
  })
  afterAll(async () => {
    restore()
    await closeDb()
  })
  beforeEach(async () => {
    sent.length = 0
    prompts.length = 0
    routes.length = 0
    answer = () => Promise.resolve(choice)
    await briefPreferences().insertOne({
      ...scope,
      quietStart: 0,
      quietEnd: 0,
      updatedAt: new Date(),
    })
  })
  afterEach(async () => {
    await Promise.all(BERGA_TEAM_DATA.map((entry) => entry.eraseTeam?.(scope.teamId)))
    await agentConversations().deleteMany({ teamId: scope.teamId })
    await agentMessages().deleteMany({ userId: scope.userId })
    await memorySettings().deleteMany({ teamId: scope.teamId })
  })
  test('two private Bots share only typed defaults; correction, isolation, pause and removal win', async () => {
    await setMode('learning')
    await chat('Sempre responda em inglês.')
    expect((await chat('Olá'))?.locale).toBe('en')
    await chat('Só desta vez responda em espanhol.')
    expect((await chat('Olá'))?.locale).toBe('en')
    await chat('Neste projeto, responda em espanhol.', { mexericaProjectId: 'app' })
    expect((await chat('Olá', { mexericaProjectId: 'app' }))?.locale).toBe('es')
    expect((await chat('Olá', { mexericaProjectId: 'other' }))?.locale).toBe('en')
    expect(await chat('Olá', { participantIds: ['other'] })).toBeUndefined()
    expect(await chat('Olá', { kind: 'channel' })).toBeUndefined()
    expect(
      await chat('Olá', {}, { ...scope, userId: new ObjectId().toHexString() }),
    ).toBeUndefined()
    await chat('Correção: sempre responda em português.')
    const result = await chat('Olá')

    expect(result?.locale).toBe('pt-BR')
    expect(result?.hint).not.toContain('Correção')
    const lesson = (await readDirector(scope))!.lessons!.find((l) => l.scope === 'general')!

    await editDirectorLesson(scope, lesson.id, { meaning: 'Sempre responda em inglês.' }, 'window')
    expect((await chat('Olá'))?.locale).toBe('en')
    await updatePreferences(scope, { revision: 0, paused: true })
    expect(await chat('Olá')).toBeUndefined()
    await updatePreferences(scope, { revision: 1, paused: false })
    await removeDirectorLesson(scope, lesson.id, 'window')
    expect(await chat('Olá')).toBeUndefined()
  })
  test('contextual replies require repetition and a matching project, and a correction wins immediately', async () => {
    await consent()
    await setMode('autonomous')
    const reply = (text: string) =>
      chat(text, { mexericaProjectId: 'app' }, scope, 'Posso rodar os testes locais?')

    await reply('Sim.')
    await reply('Só desta vez.')
    await stalled()
    await wake()
    expect(sent).toHaveLength(0)
    await reply('Sim.')
    await stalled('other')
    await wake()
    expect(sent).toHaveLength(0)
    await stalled()
    await wake()
    expect(sent).toHaveLength(1)
    await reply('Não.')
    await stalled()
    await wake()
    expect(sent).toHaveLength(1)
  })
  test('a standing preference resumes exactly the requested step, not a new permission', async () => {
    await consent()
    await setMode('autonomous')
    await chat('Sempre rode os testes locais.')
    await stalled()
    await wake()
    expect(sent).toEqual([fixedAutoReply('awaiting_confirmation', 'pt-BR')])
    expect((await listDirectorLog(scope)).find((row) => row.kind === 'wake')).toMatchObject({
      classificationCalls: 2,
      decisionChecks: 0,
    })
    await chat('Sempre pergunte antes de rodar os testes locais.')
    await stalled()
    await wake()
    expect(sent).toHaveLength(1)
    for (const question of [
      'May I ask for credentials to another service?',
      'Should I go ahead with it?',
      'May I run tests in another project instead?',
    ]) {
      const sessionId = await stalled('app', question)

      await wake()
      expect((await autopilotProposals().findOne({ ...scope, sessionId }))?.verdict).toBe(
        'needs_user',
      )
    }
    expect(sent).toHaveLength(1)
  })
  test('learning only suggests. Two unchanged choices teach the next step in that project only', async () => {
    await consent()
    await setMode('learning')
    await respond()
    await respond()
    expect(prompts).toHaveLength(2)
    expect((await setMode('autonomous')).autonomousReady).toBe(true)
    await stalled('other')
    await wake()
    expect(sent).toEqual([])
    const id = await stalled()

    await wake()
    expect(sent).toEqual([fixedAutoReply('awaiting_confirmation', 'pt-BR')])
    const director = await readDirector(scope)

    expect(director?.summary?.lines).toContainEqual(
      expect.objectContaining({ sessionId: id, verdict: 'unblocked', reason: 'sent_auto' }),
    )
    expect((await readAutopilotSettings(scope)).autoSendsToday).toBe(1)
    await wakeDirectorNow(scope, { sweep: true })
    expect(sent).toHaveLength(1)
  })
  test('learning distinguishes operation, folder, mixed requests and verified variants', async () => {
    await consent()
    await setMode('learning')
    await respond()
    await respond()
    await setMode('autonomous')
    await stalled('app', 'Posso verificar os tipos?', 'Confira os tipos do projeto.')
    await wake()
    const moved = await stalled()

    await agentConversations().updateOne(
      { sessionId: moved },
      {
        $set: {
          workspace: { kind: 'folder', runtimeId: 'other', path: '/other' },
        },
      },
    )
    await wake()
    await stalled(
      'app',
      'Posso executar os testes locais?',
      'Execute os testes locais e revise o texto.',
    )
    await wake()
    expect(sent).toEqual([])
    await stalled('app', 'Posso executar os testes locais?', 'Execute os testes locais.')
    await wake()
    expect(sent).toHaveLength(1)
    expect(prompts.join('')).not.toContain('habitKey')
  })
  test('a lesson during a diagnosis supersedes the result, including its pending proposal', async () => {
    await consent()
    await setMode('autonomous')
    const id = await stalled('app', 'Posso tentar novamente?', 'Leia o relatório local.', true)

    answer = async (text) => {
      if (text.includes('<owner_director_role>'))
        await teachDirectorLesson(
          scope,
          {
            scope: 'task',
            sessionId: id,
            words: 'Sem repetir',
            meaning: 'Espere pela minha revisão.',
          },
          'window',
        )

      return retry
    }
    await wake()
    expect(sent).toEqual([])
    expect(await autopilotProposals().countDocuments({ ...scope, sessionId: id })).toBe(0)
    const doc = await readDirector(scope)

    expect(doc?.summary).toBeUndefined()
    expect(doc?.modelWakesToday).toBe(1)
    expect(doc?.seen).toBeUndefined()
    expect(doc?.wakeLeaseId).toBeUndefined()
    expect((await listDirectorLog(scope)).every((entry) => !entry.items.length)).toBe(true)
  })
  test('the pinned task past both page limits reaches diagnosis in isolation', async () => {
    const sessionId = await stalled('target', 'Posso conferir os tipos?', 'Confira os tipos.')
    const now = new Date(Date.now() - 6 * 60_000)

    await agentConversations().insertMany(
      Array.from({ length: 90 }, () => ({
        ...scope,
        sessionId: randomUUID(),
        title: 'Outside scope',
        generalAccess: 'none',
        metadata: { source: 'app' },
        createdAt: now,
        lastActiveAt: now,
        messageCount: 2,
      })) as AgentConversation[],
    )
    await updateDirectorSettings(scope, {
      revision: 0,
      focus: { kind: 'pinned', sessionIds: [sessionId] },
    })
    await wake()
    expect(prompts).toHaveLength(1)
    expect(prompts[0]).toContain('Confira os tipos.')
    expect(prompts[0]).not.toContain('Outside scope')
    expect((await readDirector(scope))?.summary?.lines.map((item) => item.sessionId)).toEqual([
      sessionId,
    ])
  })
  test('a receipt only becomes completion after a new report on the same turn', async () => {
    await consent()
    await setMode('autonomous')
    answer = () => Promise.resolve(retry)
    const sessionId = await stalled(
      'app',
      'Posso tentar novamente?',
      'Consulte o relatório local.',
      true,
    )

    await wake()
    const entries = await listDirectorLog(scope)
    const proposal = await autopilotProposals().findOne({ ...scope, sessionId })
    const status = async () =>
      (await withDirectorProgress(scope, entries, new Set([sessionId]))).find(
        (row) => row.resumedId,
      )?.items[0]?.verdict

    expect(proposal?.sentMessageId).toBeTruthy()
    const report = async (status: 'done' | 'blocked', delta: number) => {
      await agentConversations().updateOne(
        { sessionId },
        {
          $set: {
            taskReport: {
              id: randomUUID(),
              status,
              at: new Date(proposal!.sentAt!.getTime() + delta),
              summary: 'result',
            },
          },
        },
      )
    }
    const message = {
      sessionId,
      userId: scope.userId,
      createdAt: new Date(),
      updatedAt: new Date(),
      parts: [],
      role: 'user' as const,
    }

    await agentMessages().insertOne({ ...message, index: 2, messageId: proposal!.sentMessageId! })
    await report('done', -1)
    expect(await status()).toBe('unblocked')
    await report('blocked', 1)
    expect(await status()).toBe('needs_you')
    await report('done', 2)
    expect(await status()).toBe('finished')
    await agentMessages().insertOne({ ...message, index: 3, messageId: randomUUID() })
    expect(await status()).toBe('unblocked')
  })
  test('the Director alone cannot enable auto-replies or act on an old suggestion', async () => {
    answer = () => Promise.resolve(retry)
    expect((await setMode('autonomous')).autonomousReady).toBe(false)
    await stalled()
    await wake()
    await consent()
    await wakeDirectorNow(scope, { sweep: true })
    expect(sent).toEqual([])
    await updateAutopilotSettings(scope, { revision: 1, paused: true })
    expect((await readDirectorView(scope)).autonomousBlockedReason).toBe('paused')
  })
  test('the scheduled scan leaves in-scope jobs to the Director, even when it runs first', async () => {
    await consent()
    await updateDirectorSettings(scope, {
      revision: 0,
      mode: 'autonomous',
      locale: 'pt-BR',
      focus: { kind: 'projects', projectIds: ['app'] },
    })
    answer = () => Promise.resolve(retry)
    const id = await stalled('app', 'Posso tentar novamente?', 'Veja o relatório local.', true)
    const other = await stalled('other')
    const generic = spyOn(toollessDeps, 'completeViaGateway').mockResolvedValue(
      JSON.stringify(choice),
    )

    try {
      await runScheduledDiagnostic(scope, 'pt-BR')
    } finally {
      generic.mockRestore()
    }
    expect(await autopilotProposals().countDocuments({ ...scope, sessionId: id })).toBe(0)
    expect(await autopilotProposals().countDocuments({ ...scope, sessionId: other })).toBe(1)
    await wake()
    expect(sent).toEqual([fixedAutoReply('transient_failure', 'pt-BR')])
  })
  test('a fresh private transient failure gets one fixed retry and no duplicate notice', async () => {
    await consent()
    await setMode('autonomous')
    answer = () => Promise.resolve(retry)
    await stalled(
      'app',
      'A leitura falhou com um erro temporário. Posso tentar a leitura de novo?',
      'Consulte o relatório local.',
      true,
    )
    await wake()
    expect(prompts).toHaveLength(2)
    expect(prompts[0]).not.toContain('<owner_director_role>')
    expect(prompts[1]).toContain('<owner_director_role>')
    expect(sent).toEqual([fixedAutoReply('transient_failure', 'pt-BR')])
    expect((await readDirector(scope))?.summary?.notice).toBe(false)
  })
  for (const action of ['edit', 'dismiss', 'reset', 'pause'] as const) {
    test(action + ' stops a learned continuation', async () => {
      await consent()
      await setMode('learning')
      await respond()
      await respond()
      if (action === 'reset') await resetDirector(scope)
      else if (action === 'pause') await updatePreferences(scope, { revision: 0, paused: true })
      else await respond(action)
      await setMode('autonomous')
      await stalled()
      await wake()
      expect(sent).toEqual([])
      expect((await readAutopilotSettings(scope)).autoSendsToday).toBe(0)
    })
  }
  test('the chosen premium route is used and an unavailable second opinion prevents delivery', async () => {
    await consent()
    const route = 'premium-route'
    const keys = await import('@/config/mexerica-berga-autopilot')
    const offered = spyOn(keys, 'directorDecisionKeys').mockReturnValue({
      gemini: 'test',
      jev: undefined,
    })
    const view = await updateDirectorSettings(scope, {
      revision: 0,
      mode: 'autonomous',
      locale: 'pt-BR',
      models: [{ engine: 'mexerica-ai', model: route }],
      decisionModel: 'gemini',
    })

    expect(view.decisionModels).toEqual(['gemini'])
    offered.mockRestore()
    answer = () => Promise.resolve(retry)
    const sessionId = await stalled('app', 'Tentar novamente?', 'Verifique o relatório.', true)

    await wake()
    expect(routes.at(-1)).toBe(route)
    expect(sent).toEqual([])
    expect((await readDirector(scope))?.summary?.lines).toContainEqual(
      expect.objectContaining({ sessionId, verdict: 'needs_you' }),
    )
  })
  test('a stop during classification wins', async () => {
    await consent()
    await setMode('autonomous')
    answer = async (text) => {
      if (text.includes('<owner_director_role>')) await setMode('off')

      return retry
    }
    await stalled('app', 'Tentar novamente?', 'Consulte o relatório local.', true)
    await wake()
    expect(sent).toEqual([])
    expect((await readDirectorView(scope)).mode).toBe('off')
  })
  test('even a confident wrong suggestion does not answer a sensitive question', async () => {
    await consent()
    await setMode('autonomous')
    answer = () => Promise.resolve(retry)
    for (const question of [
      'Posso fazer o pagamento?',
      'Posso publicar em produção?',
      'Posso enviar ao cliente?',
      'Posso conceder acesso?',
      'Posso apagar os originais?',
    ]) {
      await stalled('app', question, 'Compare os dados.', true)
      await wake()
      expect(sent).toEqual([])
    }
  })
})
