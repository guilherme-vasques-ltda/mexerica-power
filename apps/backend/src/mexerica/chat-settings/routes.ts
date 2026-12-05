import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'

import { getConversation } from '@/lib/agent/db'
import { withdrawInputRequest } from '@/lib/agent/db/pending-decision'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity/teams'
import { logEvent } from '@/lib/observability'
import { zv } from '@/lib/validate'
import { requireAuth } from '@/middleware/auth/core'

import { chatSettingsAvailable, editableById } from './catalog'
import { publishSettingsAnswer } from './conclude'
import { decisionText, localeOf, runOnScreen, view } from './outcome'
import { chatSettingsOf, decisionBody, notMember, proposalId } from './request'
import { mongoProposalStore } from './store'

import type { Editable } from './catalog'
import type { Dispatch } from './outcome'
import type { SettingProposal, ProposalStore } from './store'
import type { AgentConversation } from '@/lib/agent/db'
import type { AuthVariables } from '@/middleware/auth'
import type { z } from 'zod'

export type ChatSettingsRouteDeps = {
  store: ProposalStore
  editable: (id: string) => Editable | undefined
  now: () => Date
  available: () => boolean
  conversation(sessionId: string, userId: string, teamId: string): Promise<AgentConversation | null>
  /** Whether the person is still in the team when the card is read or the change runs. */
  member(userId: string, teamId: string): Promise<boolean>
  /** Takes a card down without answering it or waking its Bot. */
  withdraw(sessionId: string, userId: string, requestId: string): Promise<boolean>
  /** Answers the card with the server's text and wakes the Bot; refused once it closed. */
  publish(args: {
    conversation: AgentConversation
    requestId: string
    text: string
    userId: string
    teamId: string
  }): Promise<void>
}

export const defaultChatSettingsRouteDeps: ChatSettingsRouteDeps = {
  store: mongoProposalStore,
  editable: editableById,
  now: () => new Date(),
  available: () => chatSettingsAvailable(),
  conversation: (sessionId, userId, teamId) => getConversation(sessionId, userId, teamId),
  member: async (userId, teamId) => (await getTeamMembership(userId, teamId)) !== null,
  withdraw: withdrawInputRequest,
  publish: publishSettingsAnswer,
}

/**
 * Where a person decides a settings change a Bot proposed. Only a signed-in app session reaches
 * these: a CLI token, an agent's run token or a conversation token is refused, so a Bot can never
 * authorize its own proposal. An authorized change runs through the same route the app's settings
 * screen uses, with the person's own session: its access checks are the screen's.
 */
export function createChatSettingsRoutes(
  dispatch: Dispatch,
  deps: ChatSettingsRouteDeps = defaultChatSettingsRouteDeps,
) {
  const app = new Hono<{ Variables: AuthVariables }>()

  const requireSession = createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
    if (
      !c.get('sessionId') ||
      c.get('cliToken') ||
      c.get('agentRun') ||
      c.get('previewConversationOwnerUserId')
    )
      throw new AppError(403, 'session_required', 'Sign in to the app to decide settings changes')
    await next()
  })

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })
  app.use('*', requireAuth, requireSession)
  app.use('*', async (_c, next) => {
    if (!deps.available())
      throw new AppError(
        404,
        'chat_settings_disabled',
        'Changing settings from the chat is not available',
      )
    await next()
  })

  app.get('/capabilities', (c) => c.json({ chatSettings: 1 }))

  async function mine(c: { get(key: 'userId'): string }, id: string): Promise<SettingProposal> {
    const proposal = proposalId.safeParse(id).success ? await deps.store.get(id) : null

    if (!proposal || proposal.forUserId !== c.get('userId'))
      throw new AppError(404, 'not_found', 'Proposal not found')

    return proposal
  }

  const member = (userId: string, teamId: string) => deps.member(userId, teamId).catch(() => false)

  app.get('/proposals/:id', async (c) => {
    const proposal = await mine(c, c.req.param('id'))
    const { forUserId: userId, sessionId, teamId } = proposal

    // Someone who left the team no longer reads what the card holds, nor decides it.
    if (!(await member(userId, teamId))) throw new AppError(404, 'not_found', 'Proposal not found')
    const chat = await deps.conversation(sessionId, userId, teamId).catch(() => null)

    return c.json(view(proposal, localeOf(c, chat), deps.now()))
  })

  async function openCard(
    proposal: SettingProposal,
    userId: string,
    body: z.infer<typeof decisionBody>,
  ) {
    const conversation =
      body.sessionId === proposal.sessionId
        ? await deps.conversation(proposal.sessionId, userId, proposal.teamId)
        : null
    const request = conversation?.inputRequests?.find((entry) => entry.id === body.requestId)
    const card = request?.status === 'open' ? chatSettingsOf(request).mexericaSettings : undefined

    if (
      !conversation ||
      conversation.userId !== userId ||
      card?.proposalId !== proposal._id.toHexString()
    )
      throw new AppError(409, 'chat_settings_not_open', 'This settings card is no longer open')

    return conversation
  }

  /** Records how a run ended; retried, since a run left \`executing\` holds its setting until the lease ends. */
  async function settle(id: string, status: 'done' | 'failed', result: SettingProposal['result']) {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        await deps.store.finish(id, status, result, deps.now())

        return
      } catch (error) {
        logEvent('warn', 'mexerica.chat_settings.finish_failed', {
          proposal_id: id,
          attempt,
          error: error instanceof Error ? error.message : String(error),
        })
      }
    }
  }

  async function answer(
    conversation: AgentConversation,
    proposal: SettingProposal,
    requestId: string,
    outcome: Parameters<typeof decisionText>[1],
    locale: string | undefined,
  ): Promise<boolean> {
    return await deps
      .publish({
        conversation,
        requestId,
        text: decisionText(proposal, outcome, locale),
        userId: proposal.forUserId,
        teamId: proposal.teamId,
      })
      .then(() => true)
      .catch((error: unknown) => {
        logEvent('warn', 'mexerica.chat_settings.answer_failed', {
          proposal_id: proposal._id.toHexString(),
          error: error instanceof Error ? error.message : String(error),
        })

        return false
      })
  }

  app.post('/proposals/:id/refuse', zv('json', decisionBody), async (c) => {
    const userId = c.get('userId')
    const body = c.req.valid('json')
    const proposal = await mine(c, c.req.param('id'))

    if (!(await member(userId, proposal.teamId))) throw notMember()
    const conversation = await openCard(proposal, userId, body)
    const locale = localeOf(c, conversation)
    const now = deps.now()
    const refused = await deps.store.claim(
      proposal._id.toHexString(),
      { userId, requestId: body.requestId, client: c.req.header('X-Atlas-Client') },
      'refused',
      now,
    )

    if (!refused || refused === 'busy')
      throw new AppError(409, 'chat_settings_decided', 'This proposal was already decided')
    await answer(conversation, refused, body.requestId, 'refused', locale)
    logEvent('info', 'mexerica.chat_settings.refused', { proposal_id: c.req.param('id') })

    return c.json(view(refused, locale, now))
  })

  app.post('/proposals/:id/approve', zv('json', decisionBody), async (c) => {
    const userId = c.get('userId')
    const body = c.req.valid('json')
    const proposal = await mine(c, c.req.param('id'))
    const conversation = await openCard(proposal, userId, body)
    const locale = localeOf(c, conversation)
    const now = deps.now()
    const id = proposal._id.toHexString()

    if (proposal.status === 'open' && proposal.expiresAt <= now) {
      if (!(await member(userId, proposal.teamId))) throw notMember()
      await answer(conversation, proposal, body.requestId, 'expired', locale)
      throw new AppError(410, 'chat_settings_expired', 'This proposal expired: nothing changed')
    }
    const claimed = await deps.store.claim(
      id,
      { userId, requestId: body.requestId, client: c.req.header('X-Atlas-Client') },
      'executing',
      now,
    )

    if (claimed === 'busy')
      throw new AppError(
        409,
        'chat_settings_busy',
        'Another change to this setting is running: try again in a moment',
      )
    if (!claimed)
      throw new AppError(409, 'chat_settings_decided', 'This proposal was already decided')
    if (!(await member(userId, claimed.teamId))) {
      await settle(id, 'failed', { status: 403, code: 'not_team_member' })
      await deps
        .withdraw(conversation.sessionId, conversation.userId, body.requestId)
        .catch(() => false)
      throw notMember()
    }
    // The card is read again once the proposal is held: one closed meanwhile runs nothing.
    const stillOpen = await openCard(claimed, userId, body).catch(() => null)

    if (!stillOpen) {
      await settle(id, 'failed', { status: 409, code: 'card_closed' })
      throw new AppError(409, 'chat_settings_not_open', 'This settings card is no longer open')
    }
    const setting = deps.editable(claimed.setting)
    const scope = { userId, teamId: claimed.teamId, sessionId: claimed.sessionId }
    const current = setting
      ? await setting.resolve(scope, claimed.key).catch(() => 'unreadable')
      : 'unknown'

    if (
      !setting ||
      typeof current === 'string' ||
      current.value !== claimed.before ||
      current.botId !== claimed.botId
    ) {
      await settle(id, 'failed', { status: 409, code: 'changed_since_proposed' })
      await answer(conversation, claimed, body.requestId, 'changed', locale)
      throw new AppError(
        409,
        'chat_settings_changed',
        'This setting changed since it was proposed: nothing changed',
      )
    }
    const { status, code } = await runOnScreen(
      dispatch,
      setting.request(scope, current, claimed.after, claimed.key),
      (name) => c.req.header(name),
    )
    const ok = status >= 200 && status < 300
    const result = { status, ...(code ? { code } : {}) }

    await settle(id, ok ? 'done' : 'failed', result)
    const answered = await answer(
      conversation,
      claimed,
      body.requestId,
      ok ? 'done' : 'failed',
      locale,
    )

    logEvent('info', 'mexerica.chat_settings.decided', {
      proposal_id: id,
      setting: claimed.setting,
      outcome: ok ? 'done' : 'failed',
      status,
    })
    const final = { ...claimed, status: ok ? ('done' as const) : ('failed' as const), result }

    return c.json({ ...view(final, locale, deps.now()), result, answered })
  })

  return app
}
