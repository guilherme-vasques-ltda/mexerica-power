// /sidechat in a Bot's own chat (MEP-1539). The command never reaches the Bot: it opens a new topic
// with the model the task names among the real connections, then sends the task there as that
// topic's first message. A model it cannot settle is asked for, never guessed or swapped. Without
// the server's support the text stays in the composer, so it is not posted to the Bot either.
import { useEffect, useRef, useState } from 'react'

import { TOPIC_MODEL_UNAVAILABLE } from '../../../shared/mexerica/bot-topics'
import { parseAtlasError } from '../../api/errors'
import { sideSendFailure } from '../../components/agent/panel/agentEvents'
import { composerDraftKey, saveComposerDraft } from '../../components/agent/panel/composerDrafts'
import { getAgentLocale } from '../../components/agent/panel/textUtils'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { announce } from '../a11y/announce'
import { interruptionText } from '../turn-failure/interruption'

import { resolveSidechatModel, sidechatTask } from './sidechat'
import { StartTopicDialog } from './StartTopicDialog'
import { readTopicModels, useModelPlaces } from './topicModels'
import { mayHaveTopics, useBotTopics, useCreateBotTopic } from './topics'

import type { NewBotTopic } from '../../../shared/mexerica/bot-topics'
import type { ModelChoice } from './sidechat'
import type { ModelAsk } from './StartTopicDialog'

const ignore = () => {}

type TaskEvent = Record<string, unknown> & {
  type?: string
  data?: { type?: string; phase?: string }
}

/** A run opens with these before the server has checked the model or stored anything. */
const opensRun = ({ type, data }: TaskEvent) =>
  type === 'sse' &&
  (data?.type === 'atlas-turn-start' ||
    (data?.type === 'phase' && data.phase === 'request-accepted'))

// Events that end the send before the app sees the task start.
const NOT_STARTED = new Set([
  'aborted',
  'agent-setup-required',
  'chat-unconfirmed',
  'computer-wait-offer',
  'end',
  'error',
  'runtime-not-ready',
  'topic-send-refused',
])

// The only ones the server sends knowing it stored nothing. After any other, the task may be there.
const REFUSED = new Set(['computer-wait-offer', 'topic-send-refused'])

/** The server refused the task before storing it, for a reason already in the person's words. */
class TaskRefused extends Error {}

/** The app cannot tell whether the task got there. The message says what to do about it. */
class TaskUnconfirmed extends Error {}

/** The cause in the person's language, when known: the server's own English is never shown. */
function knownCause({ type, error }: TaskEvent): string | undefined {
  if (type === 'agent-setup-required')
    return t('Sign in again on its computer, or switch this Bot to another runtime.')
  if (type === 'error') return interruptionText(String(error).split('\ncontext=')[0])

  return type === 'runtime-not-ready' ? t("The runtime isn't ready yet") : undefined
}

function notStarted(event: TaskEvent): Error {
  if (REFUSED.has(event.type ?? '')) return new TaskRefused(sideSendFailure(event))
  const next = t('Open the topic and check before sending it again, so the work is not done twice.')

  // What to do comes first: a long description is cut at the end.
  return new TaskUnconfirmed([next, knownCause(event)].filter(Boolean).join(' '))
}

/**
 * Sends the task as the topic's first message, with no model of its own: the topic's stays.
 * `started` once the turn is past the server's model check, `unconfirmed` when it waits on
 * the server without having started. Rejects otherwise, so the text stays with the person.
 */
export function sendTopicTask(
  teamId: string,
  sessionId: string,
  task: string,
): Promise<'started' | 'unconfirmed'> {
  const streamId = crypto.randomUUID()

  return new Promise((resolve, reject) => {
    // Every stream ends with an `end` event, so the listener never stays open.
    const stop = window.api.onAgentEvent(({ streamId: id, event }) => {
      const received = event as TaskEvent

      // `reset-partial`: the app is trying the same send again.
      if (id !== streamId || opensRun(received) || received.type === 'reset-partial') return
      stop()
      if (NOT_STARTED.has(received.type ?? '')) reject(notStarted(received))
      else resolve(received.type === 'queued' ? 'unconfirmed' : 'started')
    })

    window.api
      .agentStart({
        streamId,
        sessionId,
        teamId,
        locale: getAgentLocale(),
        messages: [
          { id: crypto.randomUUID(), role: 'user', parts: [{ type: 'text', text: task }] },
        ],
      })
      .catch((error: unknown) => {
        stop()
        reject(error instanceof Error ? error : new Error(String(error)))
      })
  })
}

type Asking = { text: string; task: string; ask: ModelAsk }
type Outcome = 'sent' | 'asked' | 'failed'

export function useSidechat({
  teamId,
  bot,
  owned,
  channelId,
  onOpenSession,
  restore,
}: {
  teamId: string
  /** The Bot whose chat this is; undefined in a chat with no Bot, where /sidechat is plain text. */
  bot: string | undefined
  /** The viewer owns the Bot: only then may it have topics. */
  owned: boolean
  channelId: string
  onOpenSession: (sessionId: string) => void
  /** Puts text back in this chat's composer. */
  restore: (text: string) => void
}) {
  const row = useAgentSessions(teamId).data?.find((session) => session.sessionId === bot)
  const own = bot && owned && mayHaveTopics(row) ? bot : undefined
  const { supported, capabilities, nativeRuntimeId } = useBotTopics(teamId, own)
  const places = useModelPlaces(teamId, nativeRuntimeId)
  const create = useCreateBotTopic(teamId, ignore)
  const [asking, setAsking] = useState<Asking | null>(null)
  const [busy, setBusy] = useState(false)
  const available = Boolean(own) && supported && capabilities.includes('model')
  // Where the person is now: an answer that comes after they moved on opens nothing.
  const here = useRef<string | null>(null)

  useEffect(() => {
    here.current = channelId

    return () => {
      here.current = null
    }
  }, [channelId])

  /** The text back in the chat it was typed in, and only there, even after the person moved on. */
  const putBack = (text: string, from: string) => {
    if (here.current === from) restore(text)
    else saveComposerDraft(composerDraftKey(teamId, from), { text, filePaths: [], folderPaths: [] })
  }

  /**
   * Opens the topic and sends the task. `failed` leaves the text where it was: in the composer
   * when it came from there, or back in it when it came from the choice.
   */
  async function start(
    text: string,
    task: string,
    options: NewBotTopic,
    choices: readonly ModelChoice[],
  ): Promise<Outcome> {
    if (!own) return 'failed'
    const from = channelId
    let made: { sessionId: string }

    setBusy(true)
    try {
      made = await create.mutateAsync({ bot: own, from, options })
    } catch (error) {
      setBusy(false)
      if (parseAtlasError(error).code === TOPIC_MODEL_UNAVAILABLE) {
        setAsking({ text, task, ask: { reason: 'refused', candidates: [...choices] } })

        return 'asked'
      }
      toast.apiError(t('Could not open the blank conversation'), error)

      return 'failed'
    }
    let sent: 'started' | 'unconfirmed'

    try {
      sent = await sendTopicTask(teamId, made.sessionId, task)
    } catch (error) {
      // The topic stays in the strip, and the text with the person. Nothing is sent again on its own.
      if (error instanceof TaskUnconfirmed)
        toast.apiError(t('Could not confirm that the task reached the topic'), error, {
          fallback: error.message,
        })
      else
        toast.apiError(t('Could not send the task to the topic'), error, {
          fallback: error instanceof TaskRefused ? error.message : t('Your message was not sent'),
        })

      return 'failed'
    } finally {
      setBusy(false)
    }
    setAsking(null)
    if (here.current !== from) return 'sent'
    onOpenSession(made.sessionId)
    if (sent === 'started') announce(t('Side chat started'))

    return 'sent'
  }

  async function run(text: string, task: string): Promise<boolean> {
    let choices: ModelChoice[] = []

    setBusy(true)
    try {
      choices = await readTopicModels(teamId, places)
    } catch {
      // No list is no match: a model the task names is then asked for.
    } finally {
      setBusy(false)
    }
    const model = resolveSidechatModel(task, choices)

    if (model.kind === 'ask') {
      setAsking({ text, task, ask: { reason: model.reason, candidates: model.candidates } })

      return true
    }
    const outcome = await start(
      text,
      task,
      model.kind === 'resolved'
        ? { model: { runtimeId: model.choice.runtimeId, modelId: model.choice.modelId } }
        : {},
      choices,
    )

    return outcome !== 'failed'
  }

  async function startChosen(chosen: Asking, options: NewBotTopic) {
    const from = channelId

    if ((await start(chosen.text, chosen.task, options, chosen.ask.candidates)) !== 'failed') return
    // The composer gave the text up when the choice opened: it goes back once the choice closes.
    setAsking(null)
    putBack(chosen.text, from)
  }

  /** A /sidechat in a Bot's chat: never the Bot's to read, whatever happens to it next. */
  const claims = (text: string) => Boolean(bot) && sidechatTask(text) !== null

  /** Why a /sidechat cannot go now; the composer then keeps it. */
  function refusal(task: string, filePaths: readonly string[]): string | null {
    if (!available) return t('Side chats are not available for this Bot.')
    if (filePaths.length > 0) return t('Side chats take text only.')
    if (!task) return t('Write the task after /sidechat.')

    return null
  }

  /** Sends a text `claims` took; false keeps it in the composer it was typed in. */
  async function send(text: string, filePaths: readonly string[]): Promise<boolean> {
    const task = sidechatTask(text) ?? ''
    const refused = refusal(task, filePaths)

    if (refused) toast.error(refused)
    if (refused || busy || asking) return false

    return run(text, task)
  }

  const dialog = asking && (
    <StartTopicDialog
      teamId={teamId}
      capabilities={capabilities}
      nativeRuntimeId={nativeRuntimeId}
      task={asking.task}
      ask={asking.ask}
      busy={busy}
      onStart={(options) => void startChosen(asking, options)}
      onClose={() => {
        setAsking(null)
        putBack(asking.text, channelId)
      }}
    />
  )

  return { claims, send, dialog, busy }
}
