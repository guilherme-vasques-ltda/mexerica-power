// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the origin's file plus the Mexerica hooks */
import { config } from '@/config'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { sentContentHash } from '@/lib/agent/sent-content-hash'
import { randomUUID } from 'node:crypto'

import { initializeSessionBypass } from '@/lib/agent/auto-mode/store'
import { withAdoptingStream } from '@/lib/agent/run-store'
import { startTraceSpan } from '@/lib/agent/tracing'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { requestClient } from '@/lib/request-origin'
import { appClick } from '@/mexerica/berga/autonomy-read-click'
import { fromSignedInApp, isAgentCaller, isBerga, withSessionProof } from '@/mexerica/berga/guard'
import { reviewerTurnRefused } from '@/mexerica/berga/reviewer-pick'
import { assertNotHeldChat } from './chat-held-message'
import { passChrome } from '@/mexerica/chrome-extension/model-lock'
import { openedByAgent } from '@/mexerica/bot-from-maker'
import { sendOnce } from '@/mexerica/chat-receipts/send-once'
import { normalizeClientChartTypes } from '@/mexerica/chat-ui/chart-capabilities'
import { normalizeDirectChatUiCatalog } from '@/mexerica/chat-ui/ui-catalog-capabilities'
import { refuseAgentAcrossReserved } from './reserved-guard'
import { recordAcceptedComposerSend, hasComposerText } from '@/mexerica/decision-cards/chat-reply'
import { assertConversationModel } from '@/mexerica/ios-model-limits/guard'
import { catalogSignIn } from '@/mexerica/mcp-discovery/client-capability'
import { reserveDirect } from '@/mexerica/queue-delivery/deliver'
import { withRequestReads } from '@/mexerica/request-reads/reads'
import { reservedObserver } from '@/mexerica/reserved-bots/caller'
import { cloudWorkDeps } from '@/mexerica/cloud-work/deps'
import { cloudWorkRuntime } from '@/mexerica/cloud-work/device'
import { placeInCloud } from '@/mexerica/cloud-work/place'
import { assertCloudChatProject } from '@/mexerica/cloud-work/chat-project'
import { stopSkybergaSteps } from '@/mexerica/skyberga/steps-stop'
import { resolveChatConversation } from './chat-conversation'
import { admitChatPost, askRuntime } from './chat-post-admission'
import { isFirstTurn, shouldInitializePermissionMode } from './chat-permission-mode'
import { persistAppTurn } from './chat-post-run'
import { handleExistingRun, resumeFromRedisOrThrow } from './chat-resume'
import {
  attachmentsUnavailable,
  hasLegacyResponsesMedia,
  launchChatWithAttachments,
  resolveChatTurnRuntime,
  responsesAttachmentIntent,
} from './chat-responses-attachments'
import { buildSlackBoundTurnPlan, findSlackBoundThread } from './chat-slack-bound'
import { acceptClientTail, normalizeIncomingChat, validateChatBody } from './chat-validate'
import { resolveAgentCredentialAccess } from './credential-resolve'
import { agent } from './router'
import { appendAgentRunFrame } from './run-frames'
import { agentRunKey, agentRuns, assertAcceptingRuns, createAgentRun } from './run-registry'
import { streamAgentRunResponse } from './run-stream'
import { isQueued, queuedReply } from './session-queue-sign-in'
import { isAnsweredResend } from './session-queue-resend'
import { queuedChatContext, queuedChatReply } from './session-queue-turn'
import { readTeamIdCandidate, resolveVerifiedTeamId, sanitizeKubeContextHeader } from './team-scope'
import { heldTopic, tellOlderDesktop } from './topic-held-send'
import { getFirstUserMessage } from './transcript'
import { acceptAgentRun } from './turn-start-frame'
import type { IncomingChatBody } from './chat-validate'
import type { AgentRunTrace, InternalChatCtx } from './types'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

const receiptTeam = (c: Context<{ Variables: AuthVariables }>, teamId?: string) =>
  resolveVerifiedTeamId(c, readTeamIdCandidate(c, teamId))

agent.use('/chat', sendOnce(receiptTeam))
agent.post('/chat', (c) => withRequestReads(() => postChat(c)))
// A versioned destination: a server without this route cannot accept the work on another computer.
agent.post(
  '/cloud-work/chat',
  async (c, next) => {
    if (!fromSignedInApp(c)) throw new AppError(403, 'forbidden', 'Sign in to use Mexerica Cloud')
    const input = await c.req
      .json<{ place?: unknown; sendOnce?: unknown; expectedUserId?: unknown }>()
      .catch(() => null)

    if (input?.place !== 'cloud' || input.sendOnce !== true)
      throw new AppError(400, 'invalid_request', 'Choose Mexerica Cloud for a new message')
    if (input.expectedUserId !== c.get('userId'))
      throw new AppError(403, 'forbidden', 'This draft belongs to another account')
    await next()
  },
  sendOnce(receiptTeam, { enabled: () => true }),
  (c) => withRequestReads(() => postChat(c, false, true)),
)
agent.post('/review/chat', (c) => {
  if (!fromSignedInApp(c))
    throw new AppError(403, 'berga_sign_in_required', 'Sign in to open Berga.')

  return withRequestReads(() => postChat(c, true))
})

async function postChat(
  c: Context<{ Variables: AuthVariables }>,
  requiredReview = false,
  cloudOnly = false,
) {
  const userId = c.get('userId')
  const requestId = c.get('requestId') ?? randomUUID()
  const input = await c.req.json<IncomingChatBody & { locale?: unknown }>().catch(() => {
    throw new AppError(400, 'invalid_request', 'The request body is not valid JSON')
  })
  const cloudLocale =
    cloudOnly && typeof input.locale === 'string' && /^[a-z0-9-]{1,48}$/iu.test(input.locale)
      ? input.locale
      : undefined
  const locale = c.req.header('X-Atlas-Locale') ?? cloudLocale ?? 'en-US'
  const body = normalizeIncomingChat(c, input)
  const { id } = body

  // Only its person's message answers a card.
  if (isAgentCaller(c)) delete body.decisionReplyTo

  await refuseAgentAcrossReserved(c, id)
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c, body.teamId))

  validateChatBody(body)
  await assertNotHeldChat(body, teamId)
  const localToolsEnabled = body.clientCapabilities?.localTools === true
  const conversationForResume = await resolveChatConversation(body, userId, teamId, cloudOnly)

  if (cloudOnly) await assertCloudChatProject(teamId, userId, body.mexericaProjectId)
  if (cloudOnly && conversationForResume?.runtimeId) {
    if (
      !teamId ||
      conversationForResume.userId !== userId ||
      conversationForResume.runtimeId !== cloudWorkRuntime({ workId: id, teamId, userId })
    )
      throw new AppError(409, 'cloud_place_unavailable', 'This work already has another computer')
  }
  // A reconnection only reads the turn that is already running, which holds its own lock.
  if (body.resume) delete body.planFirst
  const planned = body.planFirst !== undefined

  if (planned && !(fromSignedInApp(c) && teamId && isFirstTurn(body, conversationForResume)))
    throw new AppError(409, 'plan_first_unavailable', 'Only a new request can wait for a plan')

  if (
    requiredReview &&
    (!config.mexericaBergaRequiredReviewer ||
      !isBerga(conversationForResume) ||
      conversationForResume?.userId !== userId ||
      body.continueAfterInterruption ||
      body.decisionReplyTo !== undefined ||
      body.resume)
  )
    throw reviewerTurnRefused()

  if (conversationForResume?.botTopicOf && isAgentCaller(c))
    throw new AppError(404, 'not_found', 'Conversation not found')
  if (conversationForResume?.botTopicModel) body.initialSessionConfig = undefined
  // Sent again, its conversation already has its place.
  if (body.place && !body.resume && !conversationForResume?.runtimeId) {
    const own = (conversationForResume?.userId ?? userId) === userId

    if (!(own && fromSignedInApp(c) && teamId && isFirstTurn(body, conversationForResume)))
      throw new AppError(409, 'cloud_place_unavailable', 'Only a new task can run in the cloud')
    Object.assign(body, await placeInCloud({ workId: id, teamId, userId }, cloudWorkDeps()))
  }
  if (!body.resume)
    await assertConversationModel(
      c,
      conversationForResume ?? {
        teamId,
        runtimeId: body.runtimeId,
        initialSessionConfig: body.initialSessionConfig,
      },
      userId,
    )
  const asked = body.resume ? undefined : askRuntime(id, conversationForResume)

  // Read at admission; a request refused before it leaves the answer unread.
  asked?.catch(() => {})
  const runOwnerUserId = conversationForResume?.userId ?? userId

  const streamId = body.streamId?.trim() || randomUUID()
  const runKey = agentRunKey(runOwnerUserId, streamId)

  const send = async (keepAdopting: () => void) => {
    if (runOwnerUserId === userId && shouldInitializePermissionMode(body, conversationForResume)) {
      await initializeSessionBypass(
        id,
        userId,
        !conversationForResume?.botTopicOf && body.permissionMode === 'bypass' && !isAgentCaller(c),
      )
    }
    const readOnlyResume = body.resume === true && runOwnerUserId !== userId
    const contentHash = sentContentHash(
      userId,
      body.messages.at(-1)?.parts,
      body.messages.at(-1)?.metadata,
    )
    const clientView = await acceptClientTail(
      body,
      id,
      runOwnerUserId,
      conversationForResume,
      userId,
      c.req.header('X-Mexerica-Device-Id')?.trim() || c.req.header('X-Nuphos-Device-Id')?.trim(),
      c.get('cliToken'),
      teamId,
      fromSignedInApp(c),
    )

    if (
      requiredReview &&
      parseMessageMetadata(clientView.at(-1)?.metadata)?.modelHint?.required !== true
    )
      throw reviewerTurnRefused()
    const slackThread =
      !body.resume && conversationForResume
        ? await findSlackBoundThread(id, conversationForResume.metadata?.source)
        : null

    const kubeContext = sanitizeKubeContextHeader(c.req.header('X-Atlas-Kube-Context'))
    const requestedCredentialAccess =
      body.credentialAccess !== undefined &&
      !conversationForResume?.botTopicOf &&
      runOwnerUserId === userId &&
      !(isBerga(conversationForResume) || isAgentCaller(c))
        ? await resolveAgentCredentialAccess({
            teamId,
            userId,
            selection: body.credentialAccess,
            stored: conversationForResume?.credentialAccess,
            kubeContext,
          })
        : null
    const opened =
      conversationForResume || body.resume || !teamId
        ? null
        : await openedByAgent(reservedObserver(c), { sessionId: id, userId, teamId })

    if (conversationForResume && !body.resume) await passChrome(id, [reservedObserver(c)])
    const credentialAccess = requestedCredentialAccess?.access ?? opened?.credentialAccess
    const existingRun = agentRuns.get(runKey)
    const latest = clientView.at(-1)
    const sent =
      fromSignedInApp(c) &&
      !body.resume &&
      !body.resumeReason &&
      !body.continueAfterInterruption &&
      body.decisionReplyTo === undefined &&
      latest?.role === 'user' &&
      (latest.metadata as { turnKind?: unknown } | undefined)?.turnKind !== 'plan-approval'
    const composer =
      sent && hasComposerText(latest)
        ? { actorUserId: userId, messageId: latest.id, acceptedAt: new Date() }
        : undefined
    // Mexerica: a file or a crop sent alone is a new message too, for what Skyberga had left.
    const filesOnly = sent && !composer && hasLegacyResponsesMedia([latest])
    const media = responsesAttachmentIntent(
      c.req.header('x-mexerica-responses-attachments'),
      Boolean(composer && teamId && runOwnerUserId === userId && !slackThread) &&
        !hasLegacyResponsesMedia(clientView),
    )
    const resumeParams = {
      contentHash,
      requestId,
      userId,
      runOwnerUserId,
      sessionId: id,
      teamId,
      streamId,
      body,
      readOnlyResume,
      conversation: conversationForResume,
      clientView,
      credentialAccess,
      context: withSessionProof(c, {
        ...queuedChatContext(c, locale, body, kubeContext),
        ...(composer && { composer: true as const }),
        ...(filesOnly && { filesOnly: true as const }),
      }),
    }

    if (existingRun) {
      const attached = handleExistingRun(existingRun, resumeParams)

      if (attached) return attached
    }
    if (body.resume) return await resumeFromRedisOrThrow(resumeParams)
    if (
      composer &&
      conversationForResume?.composerCardReceipts?.some(
        (entry) => entry.messageId === composer.messageId && entry.actorUserId === userId,
      )
    ) {
      if (media) throw attachmentsUnavailable()

      return queuedChatReply(body, { status: 'queued', streamId })
    }
    const chatRuntime = await resolveChatTurnRuntime(resumeParams, Boolean(media), planned)

    if (isQueued(chatRuntime)) return queuedChatReply(body, queuedReply(streamId, chatRuntime))
    const runtimeProvider = chatRuntime.runtime
    const admission = await admitChatPost(
      resumeParams,
      appClick(c.var, conversationForResume),
      isAgentCaller(c),
      Boolean(media) || planned,
      asked,
      keepAdopting,
    ).catch((error: unknown) => tellOlderDesktop(c, body, error))

    if (admission instanceof Response) return admission
    const { releaseAgentRunClaim, queuedItem } = admission

    try {
      // Queue admission already checked its own item under the claim. Legacy
      // and direct-only sends reach this point without a queue item.
      if (
        resumeParams.conversation &&
        releaseAgentRunClaim &&
        !queuedItem &&
        (await isAnsweredResend(resumeParams))
      ) {
        if (media) throw attachmentsUnavailable()
        const reply = queuedChatReply(body, { status: 'queued', streamId })

        releaseAgentRunClaim()

        return reply
      }
      const slackPlan =
        slackThread || conversationForResume
          ? await buildSlackBoundTurnPlan({
              body,
              clientView,
              sessionId: id,
              runOwnerUserId,
              teamId,
              serverHistoryOnly: !body.continueAfterInterruption || runOwnerUserId !== userId,
            })
          : null
      const messages = slackPlan?.messages ?? clientView
      const firstMessage = getFirstUserMessage(messages)
      const isPotentialNewConversation = messages.length === 1 && messages[0]?.role === 'user'
      const turn = {
        body,
        teamId,
        messages,
        firstMessage,
        locale,
        credentialAccess,
        chatRuntime,
      }

      if (!conversationForResume && !teamId) {
        throw new AppError(
          400,
          'invalid_request',
          'An agent conversation is missing its Team scope.',
        )
      }
      if (!conversationForResume) assertAcceptingRuns()
      // Reserved before it is stored, or a server that dies in between leaves it stored and never run.
      // Files that live only in this request could not run again on another server.
      if (queuedItem && !media) await reserveDirect(runOwnerUserId, id, queuedItem)
      const storedTurn = conversationForResume
        ? undefined
        : await persistAppTurn(runOwnerUserId, turn).catch((err: unknown) => {
            logEvent('error', 'agent.chat.accepted_turn_persist.error', {
              request_id: requestId,
              session_id: id,
              team_id: teamId,
              credential_access_requested: requestedCredentialAccess !== null,
              error_message: err instanceof Error ? err.message : String(err),
            })
            throw err
          })
      const chatSpan = startTraceSpan({
        name: 'turn',
        type: 'task',
        metadata: {
          route: '/agent/chat',
          method: 'POST',
          requestId,
          userId,
          sessionId: id,
          teamId,
          streamId,
          locale,
          provider: runtimeProvider,
          modelId: runtimeProvider,
          isNewConversation: isPotentialNewConversation,
          messageCount: messages.length,
        },
      })

      const header = (name: string) => c.req.header(name)
      const chatCtx: InternalChatCtx = {
        requestId,
        streamId,
        userId,
        locale,
        currentUrl: header('X-Atlas-Url') ?? header('referer') ?? header('origin') ?? null,
        localToolsEnabled,
        secretCardEnabled: body.clientCapabilities?.secretCard === true,
        actionUndo: body.clientCapabilities?.actionUndo === true,
        taskUndo: body.clientCapabilities?.taskUndo === true,
        chartTypes: normalizeClientChartTypes(body.clientCapabilities?.chartTypes),
        uiCatalog: normalizeDirectChatUiCatalog(body.clientCapabilities?.uiCatalog),
        turnPauseClient: body.clientCapabilities?.turnPause === true,
        kubeContext,
        canvasContext: c.req.header('X-Atlas-Canvas'),
        diagramId: c.req.header('X-Atlas-Diagram-Id')?.trim() || undefined,
        isInApp: true,
        agentOrigin: 'user',
        client: requestClient(header),
        signedIn: fromSignedInApp(c),
        catalogSignInId: catalogSignIn(c.var, header('X-Mexerica-Mcp-Approval') === '1'),
      }

      logEvent('info', 'agent.chat.start', {
        request_id: requestId,
        user_id: userId,
        session_id: id,
        team_id: teamId,
        stream_id: streamId,
        provider: runtimeProvider,
        model_id: runtimeProvider,
        locale,
        message_count: messages.length,
        is_new_conversation: isPotentialNewConversation,
        resume: Boolean(body.resume),
        continue_after_interruption: Boolean(body.continueAfterInterruption),
        local_tools_enabled: localToolsEnabled,
        client_version: c.req.header('X-Atlas-Client') ?? undefined,
      })

      const runTrace: AgentRunTrace = {
        requestId,
        userId,
        sessionId: id,
        teamId,
        streamId,
        route: '/agent/chat',
        method: 'POST',
        chatSpan,
      }
      const run = createAgentRun(runOwnerUserId, id, streamId, runTrace, { humanTurn: true })

      acceptAgentRun(run, messages, Boolean(storedTurn))
      // What Skyberga had left for an earlier message must not run after a new one; never waited on.
      if ((composer || filesOnly) && conversationForResume)
        void stopSkybergaSteps(conversationForResume)
      keepAdopting()
      launchChatWithAttachments(media, {
        ...turn,
        run,
        chatCtx,
        chatSpan,
        credentialAccessRequested: requestedCredentialAccess !== null,
        releaseClaim: releaseAgentRunClaim,
        slack: slackThread
          ? {
              thread: slackThread,
              runOwnerUserId,
              userName: c.get('userName'),
              mirror: slackPlan?.mirror ?? null,
            }
          : null,
        queued: queuedItem,
        direct: true,
        storedTurn,
        ...heldTopic(body, conversationForResume),
        ...((requiredReview || (composer && conversationForResume)) && {
          onPersisted: async () => {
            if (requiredReview)
              appendAgentRunFrame(run, 'data: {"type":"atlas-review-accepted"}\n\n')
            if (composer && conversationForResume)
              await recordAcceptedComposerSend(conversationForResume, composer)
          },
        }),
      })

      return streamAgentRunResponse(run, body.resumeFrom)
    } catch (err) {
      releaseAgentRunClaim?.()
      throw err
    }
  }

  return !body.resume && !agentRuns.has(runKey)
    ? withAdoptingStream(runOwnerUserId, streamId, send)
    : send(() => undefined)
}
