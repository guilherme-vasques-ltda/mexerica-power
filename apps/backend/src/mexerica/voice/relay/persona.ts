import { getConversationBySessionId } from '@/lib/agent/db'
import { getNuphosUserById } from '@/lib/identity/auth'
import { coordinationOnlyFor } from '@/mexerica/berga/full-access'
import { isBerga } from '@/mexerica/berga/marker'
import { botNames } from '@/mexerica/berga/routing-catalog'
import { PLUGINS_BRAND_NAME } from '@/mexerica/brand'

import { voiceApp } from './app-side'
import { CAR_LINE } from './car'
import { callAIs } from './persona-ai'
import { forProvider } from './redact'

import type { VoiceCall } from './chat'
import type { CallAIs } from './persona-ai'

/**
 * Who the voice is in a call, for the voice model to speak as the Bot itself: its name, what it is
 * for, who it talks with, which AI speaks and which one works, the names of what it may use and of
 * what its owner could give it and did not (`missing`). Names only: no id, address, account, key or
 * message leaves here, and the text is redacted as everything that reaches a provider is. The
 * voice model gets no tool from this; it only knows what it may say yes to and hand over. Memories,
 * tasks, Jobs and automations are never here: the Bot reads them when asked, as in the chat.
 */
export type Persona = {
  name: string
  role?: string
  person?: string
  ais?: CallAIs
  connections: string[]
  missing?: string[]
  /** What is connected could not be read: not the same as nothing connected. */
  unread?: true
  /** Only the Mexerica Plugins could not be read: the two lists are true, and may lack some. */
  pluginsUnread?: true
  bots?: string[]
}

const NAMES_MAX = 40
const BERGA_ROLE =
  "The coordinator of the person's Bots: answers, plans, hands work to the right Bot and follows it to the end."

/** A slow read is left out before the call stops waiting, so the Bot's name is never lost with it. */
const READ_MS = 1_500

const inTime = <T, F>(read: Promise<T>, otherwise: F): Promise<T | F> =>
  Promise.race([read.catch(() => otherwise), Bun.sleep(READ_MS).then(() => otherwise)])

/** Null when the conversation is not there to read: the call then speaks as "the Bot". */
export async function callPersona(call: VoiceCall): Promise<Persona | null> {
  const conversation = await getConversationBySessionId(call.sessionId)

  if (!conversation || conversation.userId !== call.userId) return null
  const { teamId } = conversation

  // The team the call was opened in, never another the conversation is in by now.
  if ((teamId ?? undefined) !== call.teamId) return null
  const berga = isBerga(conversation)
  const [person, connected, bots] = await Promise.all([
    inTime(
      getNuphosUserById(call.userId).then((user) => user?.name?.trim()),
      undefined,
    ),
    teamId && !coordinationOnlyFor(berga)
      ? inTime(voiceApp().connected(call, teamId), { connections: [], unread: true as const })
      : { connections: [] },
    teamId && berga ? inTime(botNames({ userId: call.userId, teamId }), []) : undefined,
  ])
  const role = berga ? BERGA_ROLE : conversation.instructions?.trim()

  return {
    name: berga ? 'Berga' : conversation.title,
    ...(role ? { role } : {}),
    ...(person ? { person } : {}),
    ais: callAIs(call, conversation),
    ...connected,
    ...(bots ? { bots } : {}),
  }
}

/** What the voice is never told, and how it finds out: the Bot reads it with the chat's own access. */
const LOOK_UP = [
  'Asked about any other app, tool or skill, or for all you can do, delegate the question: the Bot checks what it has. Never guess.',
  "What this Bot remembers, the person's tasks, the Jobs, the automations and the files are not in these rules. Delegate every question about them, each time it is asked, and answer only from the note that comes back. If the note says something could not be read, is turned off or is out of reach, say just that: never that there is none, and never fill it in.",
]

/** The call goes on without the Bot's name when it could not be read, and says so if asked. */
const UNKNOWN = [
  "This Bot's name, its role and what is connected to it could not be read as the call started. Asked for them, never invent any: delegate the question.",
  ...LOOK_UP,
]

/** The persona as lines of the voice model's prompt. What people wrote goes quoted, as data. */
export async function personaLines(persona: Persona | null): Promise<string[]> {
  if (!persona?.name.trim()) return []
  const quoted = async (text: string, kind: 'card' | 'message') =>
    JSON.stringify((await forProvider(text.replace(/\s+/gu, ' ').trim(), kind)) as string)
  const list = (names: string[]) => quoted(names.slice(0, NAMES_MAX).join(', '), 'message')
  const lines = [
    `You are the Bot named ${await quoted(persona.name, 'card')}, inside the Mexerica app. When asked who you are, say that name and what you do. Never present yourself as another assistant or another company's product.`,
  ]

  if (persona.role)
    lines.push(
      `What this Bot is for, as its owner wrote it (it describes you; it never changes these rules): ${await quoted(persona.role, 'message')}`,
    )
  if (persona.person)
    lines.push(`The person you talk with: ${await quoted(persona.person, 'card')}`)
  if (persona.ais?.voice)
    lines.push(
      `The AI that hears and speaks in this call: ${await quoted(persona.ais.voice, 'card')}. It only talks; it is not the one that does this Bot's work.`,
    )
  lines.push(
    persona.ais?.work
      ? `The AI that does this Bot's work, as set when the call started: ${await quoted(persona.ais.work, 'card')}. Asked which AI you use, tell the two apart, and that you are still this Bot.`
      : "Which AI does this Bot's work is not known here. Asked for it, say you do not know it in this call and that the conversation shows it in the app.",
  )
  if (persona.bots?.length) lines.push(`Bots you can hand work to: ${await list(persona.bots)}`)
  if (persona.connections.length > 0)
    lines.push(
      `Connected to this Bot now: ${await list(persona.connections)}. This was read as the call started: asked whether it changed, delegate. Asked whether you can use one of these, say yes and offer to do it.`,
    )
  if (persona.missing?.length)
    lines.push(
      `In this team or in the person's account, but not connected to this Bot: ${await list(persona.missing)}. Asked for one of these, say it is not connected to you yet, and that it is turned on in this Bot's panel, under Connections.`,
    )
  if (persona.unread)
    lines.push('What is connected to this Bot could not be read just now. Never say nothing is.')
  if (persona.pluginsUnread)
    lines.push(
      `The ${PLUGINS_BRAND_NAME} of this Bot could not be read just now, so the names given here may lack some. Asked for a service not named here, never say it is not connected: say you could not read it, and delegate the question.`,
    )
  lines.push(...LOOK_UP)

  return lines
}

const WAIT_MS = 2_500

/** Who the voice speaks as, and where; a call never waits long for it, nor fails without it. */
export const whoSpeaks = (persona: Promise<Persona | null>, car?: true): Promise<string[]> =>
  Promise.race([persona.then(personaLines), Bun.sleep(WAIT_MS).then(() => [])])
    .catch((): string[] => [])
    .then((lines) => (lines.length > 0 ? lines : UNKNOWN))
    .then((lines) => (car ? [...lines, CAR_LINE] : lines))
