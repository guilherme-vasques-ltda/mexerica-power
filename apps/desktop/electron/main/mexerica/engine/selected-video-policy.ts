import { frameTimes, routeVideo } from '../../../../shared/mexerica/video-attachments.ts'

import { isManaged } from './bindings.ts'
import { authorizedObservation, nativeScope } from './native-observations.ts'
import { nativeProvider } from './native-provider-selection.ts'
import { attachmentError } from './responses-attachment-bytes.ts'

import type { Modality } from '../../../../shared/mexerica/model-profile/types.ts'
import type { VideoReview, VideoTransport } from '../../../../shared/mexerica/video-attachments.ts'
import type { bindingSession } from './bindings.ts'
import type { NativeProviderSource } from './native-provider-selection.ts'
import type { OriginalPdfContext, Ready } from './original-pdf-profile.ts'
import type { AttachmentRoute, Selection } from './responses-attachments.ts'

const documentedGeminiVideo = new Set([
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3.1-pro-preview',
])
const inlineGoogle: VideoTransport = {
  video: { mimeTypes: ['video/mp4', 'video/webm'], bytes: 14_000_000 },
  image: true,
}

export type SelectedVideoPolicy = {
  route: AttachmentRoute
  inputs: readonly Modality[]
  transport: VideoTransport
  via: 'responses' | 'gemini' | 'text'
  authorization?: { project: string; terms: string }
}

type VideoReady = Ready & { session: ReturnType<typeof bindingSession> }

export function nativeVideoAvailable(ready: VideoReady, ctx: OriginalPdfContext) {
  const previous = ready.session.nativeTurns.get(ctx.conversation)

  if (previous) return previous.mode === 'native' || previous.mode === 'compatible'

  return !ready.session.histories.has(JSON.stringify([ready.binding.revision, ctx.conversation]))
}

async function googlePolicy(ready: Ready, ctx: OriginalPdfContext, source?: NativeProviderSource) {
  const { connection, binding, identity, check } = ready

  if (!source || binding.kind !== undefined || !documentedGeminiVideo.has(connection.model)) return
  const native = nativeProvider(source, { id: ctx.instanceId, connection })

  if (native?.provider !== 'google') return
  const scope = nativeScope(identity, ctx, ctx, binding.revision, native.revision)
  const observed = authorizedObservation(source, scope, {
    provider: 'google',
    channel: native.channel,
    model: connection.model,
    operation: 'chat',
  })

  if (!observed) return
  const grant = await source.googleAuthority?.(
    { owner: identity.owner, server: identity.server, teamId: ctx.team, guard: check },
    ctx.instanceId,
  )

  check()
  if (
    grant?.credentialRevision !== binding.revision ||
    observed.scope.termsRevision !== grant.termsRevision ||
    observed.observation?.access?.project !== grant.projectId ||
    observed.observation.access.region !== grant.countryCode
  )
    return

  return { project: grant.projectId, terms: grant.termsRevision }
}

export async function selectedVideoPolicy(
  ready: Ready,
  context: OriginalPdfContext,
  openAi: AttachmentRoute | null,
  source?: NativeProviderSource,
): Promise<SelectedVideoPolicy | null> {
  if (isManaged(ready.binding)) return null
  ready.check()
  if (openAi)
    return { route: openAi, inputs: ['image'], transport: { image: true }, via: 'responses' }
  const authorization = await googlePolicy(ready, context, source)
  const { model, protocol, baseUrl } = ready.connection
  const route = { model, protocol, baseUrl, savedFormat: protocol, credentials: 'api-key' }

  if (authorization)
    return {
      route: { ...route, provider: 'google', protocol: 'google-generate-content' },
      inputs: ['video', 'image'],
      transport: inlineGoogle,
      via: 'gemini',
      authorization,
    }

  return { route: { ...route, provider: 'selected' }, inputs: [], transport: {}, via: 'text' }
}

export function selectedVideoReviews(
  selections: readonly Selection[],
  policy: SelectedVideoPolicy,
) {
  const reviews: Record<string, VideoReview> = Object.create(null)
  let videos = 0

  for (const { id, range } of selections) {
    if (range.kind !== 'video') continue
    if (++videos > 1) throw attachmentError('limit')
    const mode = routeVideo(range, policy.inputs, policy.transport)

    reviews[id] = {
      mode,
      durationMs: range.durationMs,
      atMs: mode === 'frames' ? frameTimes(range.durationMs) : [],
    }
  }
  if (videos !== 1 || (policy.via !== 'responses' && selections.length !== 1))
    throw attachmentError('unsupported')

  return reviews
}
