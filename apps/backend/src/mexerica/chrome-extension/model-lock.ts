// A conversation that read the person's Chrome, or was given that content by another Agent, answers
// only on models that do not use what they receive to improve or train. The mark is set as the content
// comes in, never by looking at older conversations, and it stays.
import {
  modelAllowed,
  runsOwnModels,
} from '../../../../../packages/model-policy/src/model-policy.ts'

import { agentConversations, agentMessages, liveAttachment } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { OpenAbRpcError } from '@/lib/claude-code-preview/openab-acp-errors'
import { parseSessionConfigOptions } from '@/lib/claude-code-preview/session-config-options'
import { AppError } from '@/lib/errors'
import { SESSION_BUSY, SESSION_NOT_RUNNING } from '@/mexerica/bot-topics/model'
import { wokenBy } from '@/mexerica/own-request/woken-by'

import { chromeAiRefused, chromeModelRefused, chromeSearchRefused } from './model-refusal'
import { asksFirst, bringsSearch, canAsk, runningModel, searchLoose } from './web-lock'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'
import type { OpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'
import type { SessionConfigOption } from '@/lib/claude-code-preview/session-config-options'

const METHOD_NOT_FOUND = -32601

/** What the Agent reads when a tool would bring this content to a model that may not get it. */
export const REFUSED_READ =
  'Refused: this has content from the person’s Chrome, and the model of this conversation may use what it receives to improve or train. Nothing was read. Tell the person, in their language, to choose another model for this conversation and ask again. Do not look for another way to read it.'

/** `unknown`: the model could not be told, and may be one of those refused. */
type Verdict = 'allowed' | 'refused' | 'unknown'

export function judgeModel(
  provider: OpenAbProvider | undefined,
  options: SessionConfigOption[] = [],
  picked?: string,
): Verdict {
  if (runsOwnModels(provider)) return 'allowed'
  const option = options.find(({ kind }) => kind === 'model')
  const model = option?.currentValue || picked

  if (model && model !== 'default') return modelAllowed(model) ? 'allowed' : 'refused'
  const choices = option?.options ?? []

  // An agent the person set up by hand may list no models, and then there is nothing to choose.
  if (!choices.length) return provider === 'custom' ? 'allowed' : 'unknown'

  return choices.every(({ value }) => modelAllowed(value)) ? 'allowed' : 'unknown'
}

/** Rejects when the conversation is gone: its content must not go on without the mark. */
export async function markChromeRead(sessionId: string): Promise<void> {
  const { matchedCount } = await agentConversations().updateOne(
    { sessionId },
    { $min: { mexericaChromeReadAt: new Date() } },
  )

  if (!matchedCount) throw new AppError(404, 'not_found', 'Conversation not found')
}

type Source = string | null | undefined

async function anyMarked(from: readonly Source[], but: string): Promise<boolean> {
  const ids = [...new Set(from)].filter((id): id is string => Boolean(id) && id !== but)

  if (!ids.length) return false
  const found = await agentConversations().findOne(
    { sessionId: { $in: ids }, mexericaChromeReadAt: { $exists: true } },
    { projection: { mexericaChromeReadAt: 1 } },
  )

  return Boolean(found?.mexericaChromeReadAt)
}

/** Something written in one of `from` now is in `to`. */
export async function passChrome(to: string, from: readonly Source[]): Promise<void> {
  if (await anyMarked(from, to)) await markChromeRead(to)
}

/** Every session brought from a computer numbers its messages this way (local-session-transcript.ts). */
const BROUGHT_ID = /^imported-\d+$/u
/** Enough to know the source: a copy starts where it does. */
const COPIED_IDS = 20

/**
 * Whether messages being copied come from a conversation with the mark, as in a fork or an edited
 * message. The apps do not say what they copy, and the messages keep their ids.
 */
export async function copiesChrome(
  teamId: string | undefined,
  messageIds: readonly string[],
): Promise<boolean> {
  const copied = messageIds.filter((id) => !BROUGHT_ID.test(id)).slice(0, COPIED_IDS)

  if (!copied.length) return false
  const marked = await agentConversations()
    .find(
      { teamId, mexericaChromeReadAt: { $exists: true } },
      { projection: { _id: 0, sessionId: 1, userId: 1 } },
    )
    .toArray()

  if (!marked.length) return false
  const found = await agentMessages().findOne(
    {
      userId: { $in: [...new Set(marked.map(({ userId }) => userId))] },
      sessionId: { $in: marked.map(({ sessionId }) => sessionId) },
      messageId: { $in: copied },
    },
    { projection: { _id: 1 } },
  )

  return Boolean(found)
}

/** Conversations an Agent with the mark is opening now, before they are stored. */
const opening = new Set<string>()

export async function openedWithChrome(sessionId: string, opener: string): Promise<void> {
  if (await anyMarked([opener], sessionId)) opening.add(sessionId)
}

type Incoming = {
  metadata?: unknown
  speaksIn?: string
  answers?: { channelId?: string }
  parts?: readonly unknown[]
  renderedText?: string
}

/** The extension writes a page the person attached, or a post on X, inside the message itself. */
const ATTACHED_PAGE = '<untrusted_browser_page>'

const bringsPage = ({ parts = [], renderedText = '' }: Incoming): boolean =>
  renderedText.includes(ATTACHED_PAGE) ||
  parts.some((part) => {
    const text = (part as { text?: unknown } | null)?.text

    return typeof text === 'string' && text.includes(ATTACHED_PAGE)
  })

/** The conversations these messages bring content from. A person's own message names none. */
export const sourcesOf = (messages: readonly Incoming[]): Source[] =>
  messages.flatMap(({ metadata: raw, speaksIn, answers }) => {
    const metadata = parseMessageMetadata(raw)

    return [
      speaksIn,
      answers?.channelId,
      ...(metadata
        ? [
            metadata.sourceSessionId,
            metadata.askedFrom?.sessionId,
            metadata.sender.type === 'agent' ? metadata.sender.id : undefined,
            wokenBy({ source: metadata.source, metadata }),
          ]
        : []),
    ]
  })

/** Before a turn reads what opened it. */
export async function passOpening(
  sessionId: string,
  messages: readonly Incoming[],
  channelIds: readonly string[] = [],
): Promise<void> {
  if (opening.delete(sessionId) || messages.some(bringsPage)) await markChromeRead(sessionId)
  await passChrome(sessionId, [...sourcesOf(messages), ...channelIds])
}

/** The model a running reply is on: what the session last said, not a change that waits for the next. */
function runningVerdict(conversation: AgentConversation): Verdict {
  return judgeModel(
    conversation.agentRuntime,
    liveAttachment(conversation)?.sessionConfig,
    runningModel(conversation),
  )
}

/** Whether that reply may get Chrome content: neither its model nor its search may give it away. */
const mayGetChrome = async (conversation: AgentConversation) =>
  runningVerdict(conversation) === 'allowed' && !(await searchLoose(conversation))

/**
 * Before a reply already going on reads what other conversations hold. False when its model may not
 * get it. `reader` is '' for an agent that works outside any conversation.
 */
export async function mayReadChrome(reader: string, from: readonly Source[]): Promise<boolean> {
  if (!reader || !(await anyMarked(from, reader))) return true
  const conversation = await agentConversations().findOne({ sessionId: reader })

  if (!conversation) return true
  if (!(await mayGetChrome(conversation))) return false
  await markChromeRead(reader)

  return true
}

/** Before messages join a reply already going on, such as one sent from the queue into it. */
export async function mayJoinReply(
  conversation: AgentConversation,
  messages: readonly Incoming[],
  from: readonly Source[] = [],
): Promise<boolean> {
  const { sessionId } = conversation

  if (!messages.some(bringsPage)) return mayReadChrome(sessionId, [...sourcesOf(messages), ...from])
  if (!(await mayGetChrome(conversation))) return false
  await markChromeRead(sessionId)

  return true
}

/** Before a step in the person's Chrome. The extension checks too, since 1.0.5. */
export async function chromeStepRefusal(sessionId: string): Promise<'model' | 'search' | null> {
  const conversation = await agentConversations().findOne({ sessionId })

  if (!conversation) return null
  if (runningVerdict(conversation) === 'refused') return 'model'

  return (await searchLoose(conversation)) ? 'search' : null
}

type ConfigClient = Pick<OpenAbAcpClient, 'getSessionConfigOptions'>

/** Undefined when the session cannot say it now, or its runtime never does. */
async function sessionOptions(
  client: ConfigClient,
  sessionId: string,
  restore: () => Record<string, unknown>,
): Promise<SessionConfigOption[] | undefined> {
  const read = async (...args: Parameters<ConfigClient['getSessionConfigOptions']>) =>
    parseSessionConfigOptions((await client.getSessionConfigOptions(...args)).configOptions)

  try {
    return await read(sessionId).catch((error: unknown) => {
      if (error instanceof OpenAbRpcError && error.code === SESSION_NOT_RUNNING)
        return read(sessionId, restore(), { prepare: true })
      throw error
    })
  } catch (error) {
    if (
      error instanceof OpenAbRpcError &&
      [SESSION_NOT_RUNNING, SESSION_BUSY, METHOD_NOT_FOUND].some((code) => code === error.code)
    )
      return undefined
    throw error
  }
}

/** Right before a prompt of a marked conversation goes out: the session itself says its model. */
export async function confirmChromeModel(
  client: ConfigClient,
  sessionId: string,
  turn: {
    provider: OpenAbProvider | undefined
    runtimeId?: string
    picked?: string
    locale?: string
    restore: () => Record<string, unknown>
  },
): Promise<void> {
  const { provider, runtimeId, picked, locale, restore } = turn

  let model = picked

  if (!runsOwnModels(provider)) {
    const options = await sessionOptions(client, sessionId, restore)

    if (judgeModel(provider, options, picked) !== 'allowed') throw chromeModelRefused(locale)
    model = options?.find(({ kind }) => kind === 'model')?.currentValue || picked
  }
  if (bringsSearch(provider, model) && !(await asksFirst(provider, runtimeId)))
    throw canAsk(provider, runtimeId) ? chromeSearchRefused(locale) : chromeAiRefused(locale)
}

/** For one short answer outside the reply, about what these conversations hold. */
export async function mayAnswerOn(
  provider: OpenAbProvider | undefined,
  model: string | undefined,
  about: readonly Source[],
): Promise<boolean> {
  return judgeModel(provider, [], model) === 'allowed' || !(await anyMarked(about, ''))
}
