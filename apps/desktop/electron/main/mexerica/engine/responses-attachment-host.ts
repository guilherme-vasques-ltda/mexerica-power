/* eslint-disable max-lines -- PDF, WAV and video share the same issue and claim path. */
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import { acceptsOriginalPdf } from './original-pdf-profile.ts'
import { attachmentError } from './responses-attachment-bytes.ts'
import { attachmentReferences } from './responses-attachment-coverage.ts'
import { responsesAttachmentInput } from './responses-attachment-input.ts'
import { attachmentScope, validAttachmentId } from './responses-attachment-intent.ts'
import {
  approveResponsesAttachments,
  responsesAttachmentLimits,
  supportsResponsesAttachments,
  validateAttachmentSelections,
  withResponsesAttachments,
} from './responses-attachments.ts'
import { containsResponsesMedia } from './responses-request.ts'
import { admitSelectedVideo } from './selected-video-admission.ts'
import {
  nativeVideoAvailable,
  selectedVideoPolicy,
  selectedVideoReviews,
} from './selected-video-policy.ts'
import { runTurn } from './turn.ts'

import type { VideoReview } from '../../../../shared/mexerica/video-attachments.ts'
import type { NativeProviderSource } from './native-provider-selection.ts'
import type { bindingSession } from './bindings.ts'
import type {
  OriginalPdfContext,
  OriginalPdfDestination,
  OriginalPdfEngine,
} from './original-pdf-engine.ts'
import type { Ready } from './original-pdf-profile.ts'
import type { AttachmentIntent } from './responses-attachment-intent.ts'
import type { AttachmentRoute, AttachmentScope, Selection } from './responses-attachments.ts'
import type { Turn } from './turn.ts'

export { readAttachmentIntent, responsesAttachmentMeta } from './responses-attachment-intent.ts'
export type { AttachmentIntent } from './responses-attachment-intent.ts'

const ttlMs = 5 * 60_000
const maxReceipts = 32

export type StageAttachmentRequest = {
  teamId: string
  conversationId: string
  turnId: string
  model: string
  prompt: string
  selections: readonly Selection[]
  capabilityVersion?: 2
  videoVersion?: 1
  channelBot?: string
}
type Original = { engine: OriginalPdfEngine; context: OriginalPdfContext }
type Video = { context: OriginalPdfContext; source?: NativeProviderSource; channel?: string }
type VideoReady = Ready & { session: ReturnType<typeof bindingSession> }
type Pending = {
  scope: AttachmentScope
  selections: readonly Selection[]
  route: AttachmentRoute
  original?: OriginalPdfContext
  proof?: string
  destination?: OriginalPdfDestination
  video?: {
    context: OriginalPdfContext
    channel?: string
    policy: NonNullable<Awaited<ReturnType<typeof selectedVideoPolicy>>>
    reviews: Record<string, VideoReview>
  }
  prompt: string
  authorize: AuthorizeResponsesAttachment
  expires: number
}
type Resolver = Parameters<typeof withResponsesAttachments>[0]['resolve']
export type AuthorizeResponsesAttachment = (request: {
  prompt: string
  selections: readonly Selection[]
  signal: AbortSignal
  check: () => void
  destination?: OriginalPdfDestination
  video?: Record<string, VideoReview>
  videoProvider?: { provider: 'google' | 'openai'; model: string }
}) => Promise<Resolver | null>
type Context = Parameters<typeof runTurn>[0]

export class ResponsesAttachmentHost {
  private readonly pending = new Map<string, Pending>()

  private route(profile: Ready) {
    const { connection, binding } = profile
    const route = {
      protocol: connection.protocol,
      savedFormat: 'openai-chat',
      provider: 'openai',
      credentials: 'api-key',
      baseUrl: connection.baseUrl,
      model: connection.model,
    }

    return supportsResponsesAttachments(route) &&
      (binding.kind === 'card' ||
        (binding.kind === undefined && binding.protocol === 'openai-chat'))
      ? route
      : null
  }

  async capability(profile: Ready, original?: Original) {
    if (this.route(profile)) {
      return {
        version: 1 as const,
        ...responsesAttachmentLimits,
        mimeTypes: ['application/pdf', 'audio/wav'] as const,
      }
    }

    return original
      ? ((await original.engine.eligible(profile, original.context))?.offer ?? null)
      : null
  }

  async videoCapability(profile: VideoReady, video: Video) {
    const policy = await selectedVideoPolicy(
      profile,
      video.context,
      this.route(profile),
      video.source,
    )

    if (
      !policy ||
      (video.channel && policy.via !== 'text') ||
      (policy.via === 'gemini' && !nativeVideoAvailable(profile, video.context))
    )
      return null

    return {
      version: 1 as const,
      inputs: policy.inputs,
      transport: policy.transport,
      via: policy.via,
    }
  }

  private async videoStage(profile: VideoReady, request: StageAttachmentRequest, video?: Video) {
    if (request.videoVersion !== 1) return
    if (
      video?.context.team !== request.teamId ||
      (video.channel ?? video.context.chat) !== request.conversationId
    )
      throw attachmentError('unsupported')
    const policy = await selectedVideoPolicy(
      profile,
      video.context,
      this.route(profile),
      video.source,
    )

    if (
      !policy ||
      (video.channel && policy.via !== 'text') ||
      (policy.via === 'gemini' && !nativeVideoAvailable(profile, video.context))
    )
      throw attachmentError('unsupported')

    return {
      context: video.context,
      channel: video.channel,
      policy,
      reviews: selectedVideoReviews(request.selections, policy),
    }
  }

  async stage(
    profile: VideoReady,
    request: StageAttachmentRequest,
    authorize: AuthorizeResponsesAttachment,
    original?: Original,
    video?: Video,
  ) {
    const { teamId, conversationId, turnId, prompt, selections } = request
    const openAi = this.route(profile)
    const selectedRoute =
      request.videoVersion === undefined &&
      !openAi &&
      original?.context.team === teamId &&
      original.context.chat === conversationId
        ? await original.engine.eligible(profile, original.context)
        : undefined

    if ((request.capabilityVersion === 2) !== Boolean(selectedRoute))
      throw attachmentError('unsupported')
    if (typeof authorize !== 'function') throw attachmentError('consent_required')
    if (
      request.channelBot !== undefined &&
      (!validAttachmentId(request.channelBot) || request.videoVersion !== 1)
    )
      throw attachmentError('unsupported')
    if (
      !validAttachmentId(teamId) ||
      !validAttachmentId(conversationId) ||
      !validAttachmentId(turnId) ||
      typeof prompt !== 'string' ||
      !prompt.trim() ||
      prompt.includes('\0') ||
      /\p{Surrogate}/u.test(prompt) ||
      !Array.isArray(selections)
    )
      throw attachmentError('invalid_media')
    const selected = validateAttachmentSelections(selections)
    const videoSelected = await this.videoStage(
      profile,
      { ...request, selections: selected },
      video,
    )
    const route = videoSelected?.policy.route ?? openAi ?? selectedRoute?.route

    if (
      !route ||
      request.model !== route.model ||
      selected.some(({ range }) => range.kind === 'video') !== Boolean(videoSelected)
    )
      throw attachmentError('unsupported')

    if (selectedRoute && !acceptsOriginalPdf(selected, selectedRoute.offer.limits.pages))
      throw attachmentError('unsupported')
    for (const [receipt, entry] of this.pending)
      if (entry.expires <= Date.now()) this.pending.delete(receipt)
    if (this.pending.size >= maxReceipts) throw attachmentError('limit')
    const receipt = randomUUID()
    const scope = attachmentScope(
      profile.account,
      profile.binding.revision,
      teamId,
      conversationId,
      turnId,
    )
    let approve = authorize

    if (videoSelected) {
      const policy = videoSelected.policy
      const signal = AbortSignal.timeout(ttlMs)
      const check = () => {
        signal.throwIfAborted()
        profile.check()
      }
      const resolve = await authorize({
        prompt,
        selections: selected,
        signal,
        check,
        video: videoSelected.reviews,
        videoProvider:
          policy.via === 'text'
            ? undefined
            : {
                provider: policy.via === 'responses' ? 'openai' : 'google',
                model: route.model,
              },
      })

      check()
      if (!resolve) throw attachmentError('consent_required')
      if (this.pending.size >= maxReceipts) throw attachmentError('limit')
      approve = async () => resolve
    }
    const now = Date.now()

    this.pending.set(receipt, {
      scope,
      selections: selected,
      route,
      prompt,
      authorize: approve,
      video: videoSelected,
      ...(selectedRoute &&
        original && {
          original: original.context,
          destination: selectedRoute.offer.destination,
          proof: selectedRoute.proof,
        }),
      expires: now + ttlMs,
    })
    setTimeout(() => this.pending.delete(receipt), ttlMs).unref()

    return { receipt, expiresAt: now + ttlMs }
  }

  private async claim(
    profile: Ready,
    turn: Pick<Turn, 'attachments' | 'prompt'> & { access?: { team: string; chat: string } },
    context: Pick<Context, 'signal' | 'check'>,
    route: AttachmentRoute,
    original?: OriginalPdfContext,
  ) {
    const { signal } = context
    const { attachments, access, prompt } = turn

    if (!attachments || !access) throw attachmentError('consent_required')
    const entry = this.pending.get(attachments.receipt)
    const scope = attachmentScope(
      profile.account,
      profile.binding.revision,
      access.team,
      access.chat,
      attachments.turnId,
    )

    if (!entry || entry.expires <= Date.now() || !isDeepStrictEqual(entry.scope, scope))
      throw attachmentError('consent_required')
    this.pending.delete(attachments.receipt)
    if (
      prompt !== entry.prompt ||
      !isDeepStrictEqual(entry.route, route) ||
      !isDeepStrictEqual(entry.original, original)
    )
      throw attachmentError('consent_required')
    const check = () => {
      signal.throwIfAborted()
      context.check()
      if (entry.expires <= Date.now()) throw attachmentError('consent_required')
    }

    check()
    const consentSignal = AbortSignal.any([
      signal,
      AbortSignal.timeout(Math.max(0, entry.expires - Date.now())),
    ])
    const resolve = await entry.authorize({
      prompt,
      selections: entry.selections,
      destination: entry.destination,
      signal: consentSignal,
      check,
    })

    check()
    if (!resolve) throw attachmentError('consent_required')

    return {
      scope,
      resolve,
      check,
      selections: entry.selections,
      signal,
      prompt,
      route,
      consent: approveResponsesAttachments(scope, route, entry.selections, prompt),
    }
  }

  isOriginal(attachments: AttachmentIntent) {
    return Boolean(this.pending.get(attachments.receipt)?.original)
  }

  isVideo(attachments: AttachmentIntent) {
    return Boolean(this.pending.get(attachments.receipt)?.video)
  }

  videoVia(attachments: AttachmentIntent) {
    return this.pending.get(attachments.receipt)?.video?.policy.via
  }

  async claimVideo(
    profile: VideoReady,
    turn: Turn,
    context: Pick<Context, 'signal' | 'check'>,
    source?: NativeProviderSource,
  ) {
    const { attachments, access, conversation } = turn
    const video = attachments && this.pending.get(attachments.receipt)?.video

    if (!video || video.channel || !access?.sessionEpoch) throw attachmentError('consent_required')
    const current = {
      instanceId: access.instanceId,
      team: access.team,
      chat: access.chat,
      conversation,
      sessionEpoch: access.sessionEpoch,
    }
    const policy = await selectedVideoPolicy(
      { ...profile, check: context.check },
      current,
      this.route(profile),
      source,
    )

    if (!isDeepStrictEqual(current, video.context) || !isDeepStrictEqual(policy, video.policy))
      throw attachmentError('consent_required')
    const options = await this.claim(profile, turn, context, video.policy.route)

    return { options, ...video }
  }

  async keepChannelVideo(
    profile: VideoReady,
    target: OriginalPdfContext,
    channel: string,
    attachments: AttachmentIntent,
    prompt: string,
    context: Pick<Context, 'signal' | 'check'>,
    post: () => Promise<void>,
  ) {
    const video = this.pending.get(attachments.receipt)?.video

    if (video?.channel !== channel || !isDeepStrictEqual(video.context, target))
      throw attachmentError('consent_required')
    const policy = await selectedVideoPolicy(profile, target, this.route(profile))

    if (policy?.via !== 'text' || !isDeepStrictEqual(policy, video.policy))
      throw attachmentError('consent_required')
    const options = await this.claim(
      profile,
      { attachments, access: { team: target.team, chat: channel }, prompt },
      context,
      policy.route,
    )

    let discard: (() => Promise<void>) | undefined

    try {
      await admitSelectedVideo(
        options,
        policy,
        video.reviews,
        profile.identity,
        async ({ check }) => check(),
        (remove) => {
          discard = remove
        },
      )
      await post()
    } catch (error) {
      await discard?.()
      throw error
    }
  }

  async runOriginal(
    engine: OriginalPdfEngine,
    profile: Ready,
    turn: Turn,
    context: Pick<Context, 'signal' | 'check' | 'key'>,
  ) {
    const { attachments, access, conversation } = turn
    const entry = attachments && this.pending.get(attachments.receipt)
    const original = entry?.original

    if (!original || !entry.proof || !access?.sessionEpoch)
      throw attachmentError('consent_required')
    const current = {
      instanceId: access.instanceId,
      team: access.team,
      chat: access.chat,
      conversation,
      sessionEpoch: access.sessionEpoch,
    }

    if (!isDeepStrictEqual(original, current)) throw attachmentError('consent_required')
    const selected = await engine.eligible(profile, current)

    if (selected?.proof !== entry.proof) throw attachmentError('unsupported')
    const options = await this.claim(profile, turn, context, selected.route, current)
    const result = await engine.run(profile, current, options, context.key, entry.proof)

    options.check()
    turn.text(result.text)

    return result.coverage
  }

  async run(profile: Ready, turn: Turn, context: Context) {
    const route = this.route(profile)

    if (!route) throw attachmentError('unsupported')
    const options = await this.claim(profile, turn, context, route)
    const { value, coverage } = await withResponsesAttachments(
      options,
      async (media, _signal, authorizeDispatch) => {
        const outbound = responsesAttachmentInput(media, options.prompt, authorizeDispatch)
        const reply = await runTurn(
          { ...context, responsesInput: outbound.apply },
          profile.connection.baseUrl,
          turn,
        )

        if (!outbound.submitted() || containsResponsesMedia(reply.history))
          throw attachmentError('unavailable')

        return { value: reply, evidence: attachmentReferences(reply.history) }
      },
    )

    return { ...value, coverage }
  }

  clear() {
    this.pending.clear()
  }
}
