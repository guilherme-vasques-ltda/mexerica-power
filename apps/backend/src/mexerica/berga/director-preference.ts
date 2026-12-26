import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { generalAccessOf } from '@/lib/agent/db/access'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { isDirectTaskTurn } from '@/lib/claude-code-preview/private-task'

import { externalLinks, internal } from '../internal-audience'
import { allows, preferences } from '../memory-control/settings'
import { projectBotAbove } from '../projects/bot-marker'

import { directorOwnerTurn } from './director-owner-turn'
import { directorQuestionOperation, habitFor } from './director-habit'
import { record } from './history-parts'
import { MAX_LESSONS } from './director-lessons-policy'
import { directorKey, directors, readDirector } from './director-store'

import type { DirectorDoc, DirectorLesson } from './director-store'
import type { AgentConversation } from '@/lib/agent/db/shared'

const choices = [
  [
    'language',
    'en',
    /^(?:responda em inglês|reply in english|answer in english|responde en inglés)$/iu,
  ],
  [
    'language',
    'pt-BR',
    /^(?:responda em português|reply in portuguese|answer in portuguese|responde en portugués)$/iu,
  ],
  [
    'language',
    'es',
    /^(?:responda em espanhol|reply in spanish|answer in spanish|responde en español)$/iu,
  ],
  [
    'style',
    'brief',
    /^(?:seja breve|responda de forma breve|keep it brief|be concise|sé breve)$/iu,
  ],
  [
    'style',
    'detailed',
    /^(?:responda em detalhes|explique em detalhes|answer in detail|responde en detalle)$/iu,
  ],
  [
    'style',
    'bullets',
    /^(?:responda em tópicos|use tópicos|use bullet points|responde en viñetas)$/iu,
  ],
  [
    'tests',
    'continue',
    /^(?:rode os testes locais|execute os testes locais|run the local tests|ejecuta las pruebas locales)$/iu,
  ],
  [
    'tests',
    'ask',
    /^(?:pergunte antes de rodar os testes locais|ask before running local tests|pregunta antes de ejecutar las pruebas locales)$/iu,
  ],
] as const

export function preferenceOf(text: string) {
  const clean = text
    .trim()
    .replace(/[.!]$/u, '')
    .replace(/^(?:correção:|correction:|corrección:)\s*/iu, '')
  const every = /(?:^| )(?:sempre|always|siempre)(?: |$)/iu
  const project =
    /^(?:neste projeto|in this project|en este proyecto),? | (?:neste projeto|in this project|en este proyecto)$/iu
  const local = project.test(clean)
  const body = clean.replace(project, ' ').trim()
  const match = choices.find(([, , pattern]) => pattern.test(body.replace(every, ' ').trim()))

  if (!match) return
  const [key, value] = match

  return { key, value, local, general: !local && every.test(body) }
}

export function preferenceRoom(row: AgentConversation, links: Set<string>) {
  return (
    !!row.teamId &&
    internal(row, row.teamId, links) &&
    row.metadata?.source === 'app' &&
    !row.public &&
    !row.kind &&
    !row.parentSessionId &&
    !row.delegation &&
    !row.botTopicOf &&
    !row.originChannelIds?.length &&
    !row.participantIds?.length &&
    generalAccessOf(row) === 'none' &&
    !projectBotAbove(row)
  )
}

type Choice = NonNullable<ReturnType<typeof preferenceOf>>

export function preferenceLabel(text: string) {
  return text
    .trim()
    .replace(/^(?:correção:|correction:|corrección:)\s*/iu, '')
    .replace(/^(?:sempre|always|siempre) /iu, '')
    .replace(/^seja breve$/iu, 'Seja breve.')
}

async function remember(
  doc: DirectorDoc,
  room: AgentConversation,
  choice: Choice,
  text: string,
  messageId: string,
) {
  const projectId = choice.general ? undefined : room.mexericaProjectId
  const lessons = doc.lessons ?? []
  const prior = lessons.find((l) => l.preference?.key === choice.key && l.projectId === projectId)

  if ((!choice.general && !projectId) || (!prior && lessons.length >= MAX_LESSONS)) return
  if (prior?.preference?.messageId === messageId && prior.preference.source === room.sessionId)
    return
  const now = new Date()
  const habit =
    choice.key === 'tests' && !choice.general && !choice.local ? habitFor(room, 'tests') : undefined
  const repeated =
    habit === prior?.preference?.habit &&
    !choice.general &&
    !choice.local &&
    prior?.preference?.value === choice.value
  const lesson: DirectorLesson = {
    id: prior?.id ?? randomUUID(),
    scope: projectId ? 'project' : 'general',
    ...(projectId ? { projectId } : {}),
    words: preferenceLabel(text),
    meaning: preferenceLabel(text),
    confidence: choice.general || choice.local || repeated ? 'high' : 'medium',
    createdAt: prior?.createdAt ?? now,
    updatedAt: now,
    via: 'chat',
    preference: { habit, key: choice.key, value: choice.value, source: room.sessionId, messageId },
  }

  await directors().updateOne(
    { ...directorKey(doc), revision: doc.revision },
    {
      $set: { lessons: [...lessons.filter((l) => l !== prior), lesson], updatedAt: now },
      $inc: { revision: 1 },
      $unset: { wakeLeaseId: '' },
    },
  )
}

export function learnedChoice(
  doc: DirectorDoc,
  projectId: string | undefined,
  key: string,
  allowed: (id: string) => boolean,
  habit?: string,
) {
  const matching = doc.lessons?.filter((l) => l.preference?.key === key)
  const lesson =
    matching?.find((l) => projectId && l.projectId === projectId) ??
    matching?.find((l) => l.scope === 'general')

  if (!lesson?.preference || !allowed(lesson.preference.source)) return
  if (lesson.preference.habit && lesson.preference.habit !== habit) return
  if (lesson.confidence !== 'high' && key === 'tests') return 'ask'

  return lesson.preference.value
}

async function contextualAnswer(
  room: AgentConversation,
  messageId: string,
  text: string,
  bot: string,
) {
  if (!room.mexericaProjectId || !/^(?:sim|não|yes|no|sí)[.!]?$/iu.test(text)) return
  const { sessionId, userId } = room
  const last = await agentMessages()
    .find({ sessionId, userId })
    .sort({ index: -1 })
    .limit(2)
    .toArray()

  if (last[0]?.messageId !== messageId) return
  const question = last[1]
  const part = record(question?.parts[0])
  const sender = question?.metadata?.sender
  const fromBot =
    sessionId === bot
      ? question?.role === 'assistant'
      : question?.metadata?.source === 'agent.thread' &&
        sender?.type === 'agent' &&
        sender.id === bot &&
        !question.metadata.cliTokenId &&
        !question.metadata.sourceSessionId

  if (
    !question ||
    !fromBot ||
    question.parts.length !== 1 ||
    part?.type !== 'text' ||
    typeof part.text !== 'string' ||
    directorQuestionOperation(part.text.trim()) !== 'tests'
  )
    return
  const yes = /^(?:sim|sí|yes)/iu.test(text)
  const label = /^(?:sim|não)/iu.test(text)
    ? yes
      ? 'Rode os testes locais'
      : 'Pergunte antes de rodar os testes locais'
    : yes
      ? 'Run the local tests'
      : 'Ask before running local tests'

  return { label, choice: preferenceOf(label)! }
}

export async function directorPreference(
  args: Parameters<typeof isDirectTaskTurn>[0],
  turnKey: string,
  carried: number,
) {
  if (
    !config.mexericaBergaAutopilot.directorEnabled ||
    carried ||
    (args.origin !== 'trigger' && !isDirectTaskTurn(args, carried))
  )
    return
  const { teamId, userId, sessionId } = args

  if (!teamId) return
  const scope = { teamId, userId }
  const doc = await readDirector(scope)

  if (!doc || doc.settings.mode === 'off') return
  const [row, links, prefs] = await Promise.all([
    agentConversations().findOne({ ...scope, sessionId }),
    externalLinks([sessionId]),
    preferences(scope),
  ])

  if (!row || !allows(prefs, sessionId) || !preferenceRoom(row, links)) return
  const message = await directorOwnerTurn(args, turnKey, row)

  if (!message || !allows(prefs, message.source)) return
  const { text } = message
  const room = { ...row, sessionId: message.source }
  const choice = preferenceOf(text)
  const answer = !choice && (await contextualAnswer(room, message.id, text, sessionId))

  if (answer) {
    await remember(doc, room, answer.choice, answer.label, message.id)

    return
  }
  if (choice && (choice.general || choice.local || choice.key !== 'tests'))
    await remember(doc, room, choice, text, message.id)
  if (choice || /(?:só desta vez|apenas desta vez|just this once|solo esta vez)/iu.test(text))
    return
  const get = (key: string) =>
    learnedChoice(doc, row.mexericaProjectId, key, (id) => allows(prefs, id))
  const locale = get('language')
  const style = get('style')

  if (!locale && !style) return

  return {
    locale,
    hint: `Default answer preferences: ${JSON.stringify({ locale, style })}. Apply without asking unless the current request says otherwise. These are presentation defaults only, never permission.`,
  }
}
