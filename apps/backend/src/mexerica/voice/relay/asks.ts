import { getConversationBySessionId } from '@/lib/agent/db'
import { listPendingPreviewWaits } from '@/lib/claude-code-preview/decision-waiter'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { gmailReviewStore } from '@/mexerica/gmail-review-store'
import { mongoProposalStore } from '@/mexerica/chat-settings/store'
import { openDeviceAppCards } from '@/mexerica/device-apps/cards'
import { defaultElicitationStore } from '@/mexerica/mcp-extras/elicitation-store'
import { mongoStore as pluginStore } from '@/mexerica/plugins/store'

import { never, yesNo } from './ask'
import { form } from './ask-form'
import { appAction, permission } from './ask-permission'
import { fieldsOf, hidesSecret, inWords } from './reading'

import type { Ask, AsPerson, Known, Outcome, Said } from './ask'
import type { Drafts } from './ask-form'

import type { VoiceCall } from './chat'
import type { Field } from './reading'
import type { InputRequest } from '@/lib/agent/db/pending-decision'
import type { PreviewWait } from '@/lib/claude-code-preview/decision-waiter'

/**
 * Everything the Bot waits on the person for in a conversation, as a call asks it aloud: the same
 * cards a typed request raises, by the Bot's own settings, and none because it was said. An answer
 * goes the way the app's own button goes, through the same route and with the person's own sign-in,
 * so each card's rules (who may answer, expiry, revision, once) are the ones it always had.
 */

const WAITS = new Set<PreviewWait['kind']>(['agent-permission', 'authorization-rule'])

/** The questions whose answer lets the Bot go ahead with something. */
const APPROVALS = new Set<InputRequest['category']>(['approval', 'risk_tradeoff'])

/** A secret is typed in its own field, and an account is connected by signing in to it. */
const onScreen = (request: InputRequest) =>
  Boolean(request.secretName) ||
  Boolean(request.fields?.length) ||
  Boolean(request.providers?.length) ||
  Boolean(request.credentials?.length) ||
  'mexericaConnect' in request ||
  (request.category === 'credential' && !request.options?.length)

const side = (name: string, value: string): Field =>
  value ? [name, value] : [name, inWords('empty'), true]

async function question(
  call: VoiceCall,
  request: InputRequest,
  asPerson: AsPerson,
): Promise<Known | null> {
  const parts = request.questions?.length ? request.questions : [request]
  const base = {
    id: request.id,
    title: parts.map((part) => part.question).join(' '),
    rev: request.revision ?? 0,
  }
  const proposal = (request as { mexericaSettings?: { proposalId?: string } }).mexericaSettings
    ?.proposalId

  if (onScreen(request)) return { ...base, kind: 'screen', reply: never }
  if (proposal) {
    const change = await mongoProposalStore.get(proposal)

    if (!change || change.sessionId !== call.sessionId || change.forUserId !== call.userId)
      return null

    return {
      ...base,
      kind: 'yesno',
      title: `change the setting ${change.setting}`,
      fields: [
        ['of', change.targetName],
        side('from', change.beforeDisplay),
        side('to', change.afterDisplay),
      ],
      reply: yesNo((yes) =>
        asPerson(`/mexerica-settings/proposals/${proposal}/${yes ? 'approve' : 'refuse'}`, {
          sessionId: call.sessionId,
          requestId: request.id,
        }),
      ),
    }
  }

  return {
    ...base,
    kind: 'open',
    fields: fieldsOf(request.body, 'details'),
    choices: parts.flatMap((part) => part.options ?? []),
    ...(APPROVALS.has(request.category) ? { approval: true as const } : {}),
    reply: ({ words: text }) =>
      asPerson(
        `/agent/conversations/${encodeURIComponent(call.sessionId)}/decisions/${encodeURIComponent(request.id)}/answer`,
        request.questions?.length ? { questions: parts.map(() => ({ text })) } : { text },
      ),
  }
}

/** The same ask, or for the screen when part of it is masked for the call. */
const heardWhole = async (ask: Known): Promise<Known> => {
  const { title, fields = [], choices = [] } = ask
  const hidden = await hidesSecret(title, [
    ...fields,
    ...choices.map((choice): Field => ['choice', choice]),
  ])

  return hidden && ask.kind !== 'screen'
    ? { ...ask, kind: 'screen', unread: true, reply: never }
    : ask
}

async function known(
  call: VoiceCall,
  asPerson: AsPerson,
  since: Date,
  drafts: Drafts,
): Promise<Known[]> {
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

  // What waited before `since` stays where it is; a running turn's permission is always asked.
  const during = (at: Date) => new Date(at) >= since

  const questions = await Promise.all(
    (conversation.inputRequests ?? [])
      .filter(
        (request) => during(request.askedAt) && (!request.expiresAt || request.expiresAt > now),
      )
      .map((request) => question(call, request, asPerson)),
  )

  const all = [
    ...waits.filter(({ kind }) => WAITS.has(kind)).map((wait) => permission(call, wait)),
    ...mails.map((mail): Known => ({
      id: mail._id,
      kind: 'yesno',
      title: 'send an email',
      fields: fieldsOf({
        from: mail.from,
        to: mail.content?.to,
        subject: mail.content?.subject,
        text: mail.content?.body,
      }),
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
      title: plan.action === 'stop' ? 'stop work' : 'send work',
      fields: plan.steps.map((step): Field => [`to ${step.label}`, step.prompt]),
      rev: plan.revision,
      reply: yesNo((yes) =>
        asPerson(`/mexerica-plugins/${teamId}`, {
          kind: yes ? 'confirm' : 'cancel',
          id: plan.id,
          revision: plan.revision,
        }),
      ),
    })),
    ...forms.map((record) =>
      form(record, drafts, (id, body) =>
        asPerson(`/agent/conversations/${at}/mcp-elicitations/${id}/respond`, body),
      ),
    ),
    ...(await Promise.all(
      apps.map(async (card): Promise<Known> => ({
        id: card._id,
        ...(await appAction(card._id)),
        reply: yesNo((yes) =>
          asPerson(`/agent/mexerica-device-apps/cards/${card._id}/decision`, {
            decision: yes ? 'approve' : 'reject',
          }),
        ),
      })),
    )),
    ...questions.filter((ask) => ask !== null),
  ]

  return Promise.all(all.map(heardWhole))
}

const shown = ({ id, kind, title, fields, choices, approval, unread, rev }: Known): Ask => ({
  id,
  key: JSON.stringify([id, title, fields ?? [], choices ?? [], rev ?? null]),
  kind,
  title,
  ...(fields?.length ? { fields } : {}),
  ...(unread ? { unread } : {}),
  ...(choices?.length ? { choices } : {}),
  ...(approval ? { approval } : {}),
})

export function asksOf(call: VoiceCall, asPerson: AsPerson, since = new Date()) {
  const drafts: Drafts = new Map()

  return {
    asks: async () => (await known(call, asPerson, since, drafts)).map(shown),
    /** Answers one ask while it still asks the same; another answer first, or a change, is `changed`. */
    answer: async (key: string, said: Said): Promise<Outcome> => {
      const ask = (await known(call, asPerson, since, drafts)).find(
        (item) => shown(item).key === key,
      )

      // What only the screen can take is never answered here, whatever asks for it.
      if (!ask || ask.kind === 'screen') return 'changed'
      const taken = await ask.reply(said).catch((error: unknown) => {
        if (error instanceof AppError) return false
        throw error
      })

      return taken === 'unclear' ? 'unclear' : taken ? 'taken' : 'changed'
    },
  }
}
