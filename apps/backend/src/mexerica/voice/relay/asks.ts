import { getConversationBySessionId } from '@/lib/agent/db'
import {
  listPendingPreviewWaits,
  resolvePreviewDecision,
} from '@/lib/claude-code-preview/decision-waiter'
import { recordNativeCuaSummaryRead } from '@/lib/claude-code-preview/native-cua-summary-receipt'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { gmailReviewStore } from '@/mexerica/gmail-review-store'
import { openDeviceAppCards } from '@/mexerica/device-apps/cards'
import { defaultElicitationStore } from '@/mexerica/mcp-extras/elicitation-store'
import { mongoStore as pluginStore } from '@/mexerica/plugins/store'

import { cardWords } from './card-words'

import type { VoiceCall } from './chat'
import type { InputRequest } from '@/lib/agent/db/pending-decision'
import type { PreviewWait } from '@/lib/claude-code-preview/decision-waiter'
import type { SanitizedFormField } from '@/mexerica/mcp-extras/types'

/**
 * Everything the Bot waits on the person for in a conversation, as a call asks it aloud: the same
 * cards a typed request raises, by the Bot's own settings, and none because it was said. An answer
 * goes the way the app's own button goes, through the same route and with the person's own sign-in,
 * so each card's rules (who may answer, expiry, revision, once) are the ones it always had.
 */

/** `yesno` takes a clear yes or no; `open` takes the person's words too; `screen` is only told. */
export type Ask = {
  id: string
  /** Everything it asks: when it changes, it is another ask. */
  key: string
  kind: 'yesno' | 'open' | 'screen'
  title: string
  choices?: string[]
}
/** `yes` or `no` when the words are one, and the words themselves. */
export type Said = { verdict: 'yes' | 'no' | 'other'; words: string }
export type Outcome = 'taken' | 'unclear' | 'changed'

type Reply = (said: Said) => Promise<boolean | 'unclear'>
type Known = Omit<Ask, 'key'> & { rev?: unknown; reply: Reply }

/** Calls one of the app's own routes as the person who opened the call. */
export type AsPerson = (path: string, body: object) => Promise<boolean>

const yesNo =
  (reply: (yes: boolean) => Promise<boolean>): Reply =>
  (said) =>
    said.verdict === 'other' ? Promise.resolve('unclear') : reply(said.verdict === 'yes')

const never: Reply = () => Promise.resolve(false)

const WAITS = new Set<PreviewWait['kind']>(['agent-permission', 'authorization-rule'])

function permission(call: VoiceCall, wait: PreviewWait): Known {
  const details = wait.nativeCuaSummary
    ? Object.entries(wait.nativeCuaSummary).map(([name, value]) => `${name} ${String(value)}`)
    : []

  return {
    id: wait.waitId,
    kind: 'yesno',
    title: [
      wait.toolCall?.title ?? `use ${wait.approvalCard?.toolName ?? 'a tool'} on your computer`,
      ...details,
    ].join(', '),
    rev: wait.toolCall?.input,
    reply: yesNo(async (yes) => {
      // The call just read the details out: that is this card's review.
      if (yes && wait.nativeCuaSummary) await recordNativeCuaSummaryRead(wait)

      return resolvePreviewDecision({
        userId: call.userId,
        sessionId: call.sessionId,
        waitId: wait.waitId,
        payload: { decision: yes ? 'approved' : 'rejected' },
      })
    }),
  }
}

/** A secret is typed in its own field, and an account is connected by signing in to it. */
const onScreen = (request: InputRequest) =>
  Boolean(request.secretName) ||
  Boolean(request.fields?.length) ||
  Boolean(request.providers?.length) ||
  Boolean(request.credentials?.length) ||
  'mexericaConnect' in request ||
  (request.category === 'credential' && !request.options?.length)

function question(call: VoiceCall, request: InputRequest, asPerson: AsPerson): Known {
  const parts = request.questions?.length ? request.questions : [request]
  const base = {
    id: request.id,
    title: parts.map((part) => part.question).join(' '),
    rev: request.revision ?? 0,
  }
  const proposal = (request as { mexericaSettings?: { proposalId?: string } }).mexericaSettings
    ?.proposalId

  if (onScreen(request)) return { ...base, kind: 'screen', reply: never }
  if (proposal)
    return {
      ...base,
      kind: 'yesno',
      title: [request.question, request.body].filter(Boolean).join(' '),
      reply: yesNo((yes) =>
        asPerson(`/mexerica-settings/proposals/${proposal}/${yes ? 'approve' : 'refuse'}`, {
          sessionId: call.sessionId,
          requestId: request.id,
        }),
      ),
    }

  return {
    ...base,
    kind: 'open',
    choices: parts.flatMap((part) => part.options ?? []),
    reply: ({ words: text }) =>
      asPerson(
        `/agent/conversations/${encodeURIComponent(call.sessionId)}/decisions/${encodeURIComponent(request.id)}/answer`,
        request.questions?.length ? { questions: parts.map(() => ({ text })) } : { text },
      ),
  }
}

/** What a small form takes from words: nothing, one yes or no, one choice, or one line of text. */
function formContent(fields: SanitizedFormField[], said: Said) {
  const [field, more] = fields

  if (!field) return {}
  if (more) return null
  if (field.type === 'boolean')
    return said.verdict === 'other' ? null : { [field.key]: said.verdict === 'yes' }
  if (field.type !== 'string') return null
  if (!field.options) return said.verdict === 'other' ? { [field.key]: said.words } : null
  const words = said.words.toLowerCase()
  const picked = field.options.filter(({ label }) => words.includes(label.toLowerCase()))

  return picked.length === 1 ? { [field.key]: picked[0]?.value } : null
}

async function known(call: VoiceCall, asPerson: AsPerson, since: Date): Promise<Known[]> {
  const { userId, sessionId } = call
  const [waits, conversation] = await Promise.all([
    listPendingPreviewWaits(userId, sessionId),
    getConversationBySessionId(sessionId),
  ])
  const teamId = conversation?.teamId
  const at = encodeURIComponent(sessionId)

  if (conversation?.userId !== userId || !teamId) return []
  const now = new Date()
  /** One source that cannot be read hides none of the others. */
  const from = <T>(read: () => Promise<T[]>) =>
    Promise.resolve()
      .then(read)
      .catch((error: unknown) => {
        logError('mexerica.voice.relay.ask_unreadable', error, { session_id: sessionId })

        return []
      })
  const [mails, plans, forms, apps] = await Promise.all([
    from(async () =>
      (
        await gmailReviewStore.listPending({ teamId, ownerId: userId, sessionId }, { limit: 5 })
      ).items.filter((mail) => mail.expiresAt > now && mail.content && mail.createdAt >= since),
    ),
    from(async () =>
      (await pluginStore.plans({ teamId, userId }, sessionId)).filter(
        ({ state, createdAt }) => state === 'draft' && new Date(createdAt) >= since,
      ),
    ),
    from(() => defaultElicitationStore.listPending(teamId, sessionId, userId, now.getTime())),
    from(() => openDeviceAppCards(userId, sessionId, now)),
  ])

  // What already waited when the call opened stays where it is; a running turn's permission is always asked.
  const during = (at: Date) => new Date(at) >= since

  return [
    ...waits.filter(({ kind }) => WAITS.has(kind)).map((wait) => permission(call, wait)),
    ...mails.map((mail): Known => ({
      id: mail._id,
      kind: 'yesno',
      title: `send an email to ${mail.content?.to ?? ''}, subject ${mail.content?.subject ?? ''}: ${mail.content?.body ?? ''}`,
      rev: mail.revision,
      reply: yesNo((yes) =>
        asPerson(
          `/agent/conversations/${at}/gmail-reviews/${mail._id}/decision?provenanceFooter=1`,
          { revision: mail.revision, decision: yes ? 'allow' : 'reject' },
        ),
      ),
    })),
    ...plans.map((plan): Known => ({
      id: plan.id,
      kind: 'yesno',
      title: [
        plan.action === 'stop' ? 'stop work on' : 'send work to',
        plan.steps.map((step) => `${step.label}: ${step.prompt}`).join('; '),
      ].join(' '),
      rev: plan.revision,
      reply: yesNo((yes) =>
        asPerson(`/mexerica-plugins/${teamId}`, {
          kind: yes ? 'confirm' : 'cancel',
          id: plan.id,
          revision: plan.revision,
        }),
      ),
    })),
    ...forms.map((form): Known => ({
      id: form._id,
      kind:
        form.mode === 'url' || (form.fields?.length ?? 0) > 1
          ? 'screen'
          : form.fields?.length
            ? 'open'
            : 'yesno',
      title: [form.serverName, form.message, ...(form.fields ?? []).map(({ label }) => label)].join(
        ': ',
      ),
      choices: form.fields?.flatMap((field) =>
        'options' in field ? (field.options ?? []).map(({ label }) => label) : [],
      ),
      rev: form.revision,
      reply: async (said) => {
        const [field] = form.fields ?? []
        const declined = said.verdict === 'no' && field?.type !== 'boolean'
        const content = declined ? {} : formContent(form.fields ?? [], said)

        if (!content || (!field && said.verdict === 'other')) return 'unclear'

        return asPerson(`/agent/conversations/${at}/mcp-elicitations/${form._id}/respond`, {
          action: declined ? 'decline' : 'accept',
          revision: form.revision,
          ...(declined ? {} : { content }),
        })
      },
    })),
    ...apps.map((card): Known => ({
      id: card._id,
      kind: 'yesno',
      title: cardWords(card._id) ?? 'act in an app of one of your devices',
      reply: yesNo((yes) =>
        asPerson(`/agent/mexerica-device-apps/cards/${card._id}/decision`, {
          decision: yes ? 'approve' : 'reject',
        }),
      ),
    })),
    ...(conversation.inputRequests ?? [])
      .filter(
        (request) => during(request.askedAt) && (!request.expiresAt || request.expiresAt > now),
      )
      .map((request) => question(call, request, asPerson)),
  ]
}

const shown = ({ id, kind, title, choices, rev }: Known): Ask => ({
  id,
  key: JSON.stringify([id, title, choices ?? [], rev ?? null]),
  kind,
  title,
  ...(choices?.length ? { choices } : {}),
})

export function asksOf(call: VoiceCall, asPerson: AsPerson, since = new Date()) {
  return {
    asks: async () => (await known(call, asPerson, since)).map(shown),
    /** Answers one ask while it still asks the same; another answer first, or a change, is `changed`. */
    answer: async (key: string, said: Said): Promise<Outcome> => {
      const ask = (await known(call, asPerson, since)).find((item) => shown(item).key === key)

      if (!ask) return 'changed'
      const taken = await ask.reply(said).catch((error: unknown) => {
        if (error instanceof AppError) return false
        throw error
      })

      return taken === 'unclear' ? 'unclear' : taken ? 'taken' : 'changed'
    },
  }
}
