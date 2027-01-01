// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the origin's file plus the Mexerica hooks */
import { randomUUID } from 'node:crypto'

import { z } from 'zod'

import {
  ALL_BOT_AVATARS,
  BOT_AVATAR_BACKGROUNDS,
  derivedAvatar,
  isBotAvatar,
} from '@/lib/agent/bot-avatars'
import { botInstructions } from '@/lib/agent/bot-instructions'
import { startBotOnboarding } from '@/lib/agent/bot-onboarding'
import { AVATAR_FEATURES, isMexeriquinha } from '@/lib/agent/mexeriquinhas'
import { steerMembershipNotice } from '@/lib/agent/channel-membership-notice'
import { startConversationTurn } from '@/lib/agent/conversation-turn'
import {
  claimBotAvatar,
  getReadableConversation,
  setConversationAvatar,
  updateBotSelf,
} from '@/lib/agent/db'
import { leaveChats, setBotPublic } from '@/lib/agent/db/bot-membership'
import { systemSender } from '@/lib/agent/message-metadata'
import {
  validateRequestedAgentRuntime,
  validateRequestedRuntimeId,
} from '@/lib/claude-code-preview/runtime-routing'
import { AppError } from '@/lib/errors'
import { pruneAvatars, storeAvatar } from '@/lib/identity/avatar-upload'
import { logError } from '@/lib/observability'
import { openAccountsToNewBot } from '@/mexerica/account-bots'
import { fromSignedInApp, isAgentCaller } from '@/mexerica/berga/guard'
import { createBotForCaller } from '@/mexerica/bot-from-maker'
import { assertGeneralRuntime } from '@/mexerica/engine/placement'
import { mexericaBotCapabilities, newBotWithTeamDefault } from '@/mexerica/default-model/apply'
import { botEngineMove, changeBotEngine } from '@/mexerica/engine/routes'
import { setTeammatesMcp } from '@/mexerica/mcp-admin-only'
import { refuseMakingOutsideProject } from '@/mexerica/reserved-bots/caller'
import { instructionSourceOf } from '@/mexerica/instruction-versions/source'
import {
  readInstructionsToReview,
  reviewBotInstructions,
} from '@/mexerica/instruction-audit/review'
import { avatarBodyLimit } from '@/routes/auth'

import { agent } from './router'
import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'

// Any upstream-shaped face file name without `.svg`, as upstream's PATCH took; still
// accepted, as Bots may already store one. Every other name is a catalog face.
const UPSTREAM_FACE = /^\d{2}-[a-z0-9-]{1,40}$/

const avatarBody = z
  .object({
    // A Mexeriquinha (`codaba`, `base`) or an upstream face name (`05-rembrandt`); null resets it.
    avatar: z
      .string()
      .refine((name) => isBotAvatar(name) || UPSTREAM_FACE.test(name))
      .nullable(),
    // The tint the face sits on; left out, the Bot keeps the one it has.
    background: z.enum(BOT_AVATAR_BACKGROUNDS).optional(),
    teamId: z.string().optional(),
  })
  .strict()

// The owner changes a Bot's face, or takes it away to make the Bot a Task, and
// every viewer sees that. It never makes a Task a Bot: that is POST .../bot.
agent.patch('/conversations/:sessionId/avatar', async (c) => {
  const userId = c.get('userId')
  const sessionId = c.req.param('sessionId')
  const body = avatarBody.safeParse(await c.req.json().catch(() => ({})))

  if (!body.success) throw new AppError(400, 'invalid_request', 'Unknown avatar')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c, body.data.teamId))
  const conversation = await getReadableConversation(sessionId, userId, teamId)

  if (!conversation || conversation.userId !== userId)
    throw new AppError(404, 'not_found', 'Conversation not found')
  const { avatar: requested, background } = body.data
  const legacyEdit = background !== undefined && requested !== null && UPSTREAM_FACE.test(requested)

  if (requested === null) assertGeneralRuntime(conversation.agentRuntime, conversation.runtimeId)
  if (legacyEdit && !conversation.avatar)
    throw new AppError(400, 'invalid_request', 'Only a Bot has a face to change')
  const avatar =
    legacyEdit && conversation.avatar && isMexeriquinha(conversation.avatar)
      ? conversation.avatar
      : requested

  if (avatar !== requested && background === (conversation.avatarBackground ?? 'none'))
    return c.json({ avatar, background })

  if (
    !(await setConversationAvatar(
      sessionId,
      avatar,
      userId,
      background,
      legacyEdit ? conversation.avatar : undefined,
    ))
  ) {
    if (legacyEdit) throw new AppError(409, 'conflict', 'The face changed. Try again.')
    if (body.data.avatar !== null && !conversation.avatar)
      throw new AppError(400, 'invalid_request', 'Only a Bot has a face to change')
    throw new AppError(404, 'not_found', 'Conversation not found')
  }
  // A photo the Bot wore until now is no longer its face.
  if (avatar === requested && conversation._id) await pruneAvatars(conversation._id.toHexString())
  // A Task is never in a chat.
  if (body.data.avatar === null) await leaveChats(sessionId, userId)

  return c.json({ avatar, ...(background ? { background } : {}) })
})

const instructionsBody = z
  .object({ instructions: botInstructions, teamId: z.string().optional() })
  .strict()

// The owner rewrites a Bot's standing instructions in Bot details, as the Bot does with
// `update_self`: the same field and limits. They are in the system prompt the Bot's
// runtime session reads when it opens.
agent.patch('/conversations/:sessionId/instructions', async (c) => {
  const userId = c.get('userId')
  const sessionId = c.req.param('sessionId')
  const body = instructionsBody.safeParse(await c.req.json().catch(() => ({})))

  if (!body.success)
    throw new AppError(400, 'invalid_request', 'Instructions must be at most 8000 characters')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c, body.data.teamId))
  const { instructions } = body.data

  if (
    !(await updateBotSelf(sessionId, userId, teamId, { instructions }, 'update_self', {
      source: instructionSourceOf(c),
    }))
  )
    throw new AppError(404, 'not_found', 'Bot not found')

  return c.json({ instructions })
})

agent.post('/conversations/:sessionId/instructions/review', async (c) => {
  const userId = c.get('userId')
  const sessionId = c.req.param('sessionId')
  const body = readInstructionsToReview(await c.req.json().catch(() => null))
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c, body.teamId))
  const { instructions } = body

  return c.json(await reviewBotInstructions({ sessionId, userId, teamId, instructions }))
})

const visibilityBody = z.union([
  z.object({ public: z.boolean(), teamId: z.string().optional() }).strict(),
  z.object({ teammatesMcp: z.boolean(), teamId: z.string().optional() }).strict(),
])

// The owner makes a Bot public, so any teammate may find it and bring it into a chat, or private.
agent.patch('/conversations/:sessionId/visibility', async (c) => {
  const body = visibilityBody.safeParse(await c.req.json().catch(() => ({})))

  if (!body.success)
    throw new AppError(400, 'invalid_request', 'public or teammatesMcp must be true or false')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c, body.data.teamId))

  if (!teamId) throw new AppError(403, 'forbidden', 'Workspace membership is required')
  const sessionId = c.req.param('sessionId')

  if ('teammatesMcp' in body.data) {
    const { teammatesMcp } = body.data

    if (!(await setTeammatesMcp(sessionId, c.get('userId'), teamId, teammatesMcp)))
      throw new AppError(404, 'not_found', 'Bot not found')

    return c.json({ teammatesMcp })
  }
  const left = await setBotPublic(sessionId, c.get('userId'), teamId, body.data.public)

  if (!left) throw new AppError(404, 'not_found', 'Bot not found')
  for (const chat of left) await steerMembershipNotice(sessionId, teamId, chat, false)

  return c.json({ public: body.data.public })
})

// The owner gives a Bot a photo for a face. Like the PATCH above, it never makes a Task a Bot.
agent.put('/conversations/:sessionId/avatar/image', avatarBodyLimit, async (c) => {
  const userId = c.get('userId')
  const sessionId = c.req.param('sessionId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const conversation = await getReadableConversation(sessionId, userId, teamId)

  if (!conversation?._id || conversation.userId !== userId)
    throw new AppError(404, 'not_found', 'Conversation not found')
  if (!conversation.avatar)
    throw new AppError(400, 'invalid_request', 'Only a Bot has a face to change')
  const botId = conversation._id.toHexString()
  const avatar = await storeAvatar(botId, new Uint8Array(await c.req.arrayBuffer()))

  if (!(await setConversationAvatar(sessionId, avatar, userId)))
    throw new AppError(404, 'not_found', 'Conversation not found')
  await pruneAvatars(botId)

  return c.json({ avatar })
})

// "+" on Bots. It is placed on the runtime the client would start a new chat on, so its
// composer shows that runtime and its first turn runs there.
const createBotBody = z
  .object({
    teamId: z.string().optional(),
    onboarding: z.boolean().optional(),
    starter: z.literal('coordinate').optional(),
    visualOnlyAvatar: z.literal(true).optional(),
    locale: z.string().min(2).max(35).optional(),
    title: z.string().trim().min(1).max(120).optional(),
    // Exactly the names isBotAvatar takes; an enum, so the API schema lists them.
    avatar: z.enum(ALL_BOT_AVATARS).optional(),
    background: z.enum(BOT_AVATAR_BACKGROUNDS).optional(),
    runtimeId: z.unknown().optional(),
    agentRuntime: z.unknown().optional(),
    runtimeLabel: z.string().max(200).optional(),
    public: z.boolean().optional(),
  })
  .strict()

agent.get('/bots/capabilities', (c) => c.json({ ...AVATAR_FEATURES, ...mexericaBotCapabilities() }))

agent.get('/bots/:sessionId/engine', botEngineMove)
agent.post('/bots/:sessionId/engine', changeBotEngine)

agent.post('/bots', async (c) => {
  const body = createBotBody.safeParse(await c.req.json().catch(() => ({})))

  if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid Bot request')
  // Public is the person's to say, here as on the visibility route.
  if (body.data.public && isAgentCaller(c))
    throw new AppError(403, 'cli_token_forbidden', 'A bot or job cannot make a Bot public')
  const { runtimeId, agentRuntime, runtimeLabel } = body.data

  validateRequestedRuntimeId(runtimeId)
  validateRequestedAgentRuntime(agentRuntime)
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c, body.data.teamId))

  if (!teamId) throw new AppError(403, 'forbidden', 'Workspace membership is required')
  await refuseMakingOutsideProject(c)

  // A Bot works on its own, so it starts in full access, as a new chat would set it.
  // That is its person's to give: one a task or agent token makes starts without, and with
  // that agent's own selection.
  const requested = { agentRuntime, runtimeId, runtimeLabel }

  return c.json(
    await newBotWithTeamDefault(c, teamId, requested, (placement) =>
      createBotForCaller(c, teamId, {
        source: { via: 'new_bot' },
        madeByOwner: fromSignedInApp(c),
        onboarding: body.data.onboarding,
        starter: body.data.starter,
        visualOnlyAvatar: body.data.visualOnlyAvatar,
        locale: body.data.locale,
        title: body.data.title,
        avatar: body.data.avatar,
        background: body.data.background,
        // Private unless its maker chose public: older clients never send it (#5683).
        public: body.data.public,
        ...placement,
      }),
    ),
    201,
  )
})

const MAKE_BOT_PROMPT =
  'This conversation is now a Bot: a persistent agent with its own name, face and standing instructions. ' +
  'From the conversation so far, choose a short name for yourself and write the instructions you should keep following, ' +
  'then propose each through the current Bot settings flow. Use `update_self` for edits only when direct edits are enabled. Confirm only saved changes.'

// "Make this a Bot": a top-level Task gets the face its id derives, so it is a Bot at
// once, and is asked to name and describe itself with `update_self`.
agent.post('/conversations/:sessionId/bot', async (c) => {
  const userId = c.get('userId')
  const sessionId = c.req.param('sessionId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const conversation = await getReadableConversation(sessionId, userId, teamId)

  if (
    !conversation ||
    conversation.botTopicOf ||
    conversation.userId !== userId ||
    conversation.kind === 'channel' ||
    !teamId
  )
    throw new AppError(404, 'not_found', 'Conversation not found')
  if (conversation.avatar) return c.json({ avatar: conversation.avatar })
  // A sub-task stays its parent's: as a Bot it would show both there and in Bots.
  if (conversation.parentSessionId)
    throw new AppError(400, 'invalid_request', 'A helper job cannot become a Bot')
  const avatar = derivedAvatar(sessionId)

  // A second click that lost the race finds the face set: nothing more to do.
  if (!(await claimBotAvatar(sessionId, avatar, userId, fromSignedInApp(c)))) {
    const current = await getReadableConversation(sessionId, userId, teamId)

    return c.json({ avatar: current?.avatar ?? avatar })
  }
  if (fromSignedInApp(c)) await openAccountsToNewBot(userId, teamId, sessionId)
  // Runs or queues as its own turn; the reply streams to whoever watches. Both
  // the hand-off and the turn itself report a failure here, not as unhandled.
  void startConversationTurn(
    {
      userId,
      teamId,
      targetSessionId: sessionId,
      messageId: randomUUID(),
      locale: conversation.metadata?.locale ?? 'en-US',
    },
    { ...conversation, avatar },
    MAKE_BOT_PROMPT,
    'agent.resource',
    systemSender('nuphos:make-bot', 'Nuphos'),
  )
    .then(({ run }) => run)
    .catch((error: unknown) => {
      logError('agent.make_bot.turn_failed', error)
    })

  return c.json({ avatar })
})

const onboardingBody = z.object({ channelId: z.guid() }).strict()

agent.post('/conversations/:sessionId/bot-onboarding', async (c) => {
  const body = onboardingBody.safeParse(await c.req.json().catch(() => ({})))

  if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid Bot chat')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))

  if (!teamId) throw new AppError(403, 'forbidden', 'Workspace membership is required')

  return c.json(
    await startBotOnboarding(
      c.get('userId'),
      teamId,
      c.req.param('sessionId'),
      body.data.channelId,
    ),
  )
})
