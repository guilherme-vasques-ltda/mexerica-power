import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import { attachmentError } from './responses-attachment-bytes.ts'
import { attachmentReferences } from './responses-attachment-coverage.ts'
import { responsesAttachmentInput } from './responses-attachment-input.ts'
import {
  approveResponsesAttachments,
  responsesAttachmentLimits,
  supportsResponsesAttachments,
  validateAttachmentSelections,
  withResponsesAttachments,
} from './responses-attachments.ts'
import { containsResponsesMedia } from './responses-request.ts'
import { runTurn } from './turn.ts'

import type { ProviderProtocol } from '../compatible-provider-bridge.ts'
import type { Binding, Connection } from './bindings.ts'
import type { AttachmentScope, Selection } from './responses-attachments.ts'
import type { Turn } from './turn.ts'

export const responsesAttachmentMeta = 'mexerica/responsesAttachments'
const version = 1 as const
const ttlMs = 5 * 60_000
const maxReceipts = 32
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u
const validId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/u.test(value)

export type AttachmentIntent = { version: 1; receipt: string; turnId: string }
export type StageAttachmentRequest = {
  teamId: string
  conversationId: string
  turnId: string
  model: string
  prompt: string
  selections: readonly Selection[]
}
type Profile = {
  account: string
  binding: Binding & { revision: string }
  connection: Omit<Connection, 'protocol'> & { protocol: ProviderProtocol }
}
type Pending = {
  scope: AttachmentScope
  selections: readonly Selection[]
  route: NonNullable<ReturnType<ResponsesAttachmentHost['route']>>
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
}) => Promise<Resolver | null>
type Context = Parameters<typeof runTurn>[0]

export function readAttachmentIntent(raw: unknown): AttachmentIntent | undefined {
  if (raw === undefined) return
  if (!raw || typeof raw !== 'object') throw attachmentError('consent_required')
  const { version: revision, receipt, turnId } = raw as Partial<AttachmentIntent>

  if (
    revision !== version ||
    typeof receipt !== 'string' ||
    !uuid.test(receipt) ||
    !validId(turnId)
  )
    throw attachmentError('consent_required')

  return { version, receipt, turnId }
}

function turnScope(profile: Profile, team: string, conversation: string, turn: string) {
  return {
    account: profile.account,
    team,
    conversation,
    connectionRevision: profile.binding.revision,
    turn,
  }
}

export class ResponsesAttachmentHost {
  private readonly pending = new Map<string, Pending>()

  private route(profile: Profile) {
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

  capability(profile: Profile) {
    return this.route(profile)
      ? {
          version,
          ...responsesAttachmentLimits,
          mimeTypes: ['application/pdf', 'audio/wav'] as const,
        }
      : null
  }

  stage(
    profile: Profile,
    request: StageAttachmentRequest,
    authorize: AuthorizeResponsesAttachment,
  ) {
    const route = this.route(profile)
    const { teamId, conversationId, turnId, prompt, selections } = request

    if (request.model !== route?.model) throw attachmentError('unsupported')
    if (typeof authorize !== 'function') throw attachmentError('consent_required')
    if (
      !validId(teamId) ||
      !validId(conversationId) ||
      !validId(turnId) ||
      typeof prompt !== 'string' ||
      !prompt.trim() ||
      prompt.includes('\0') ||
      /\p{Surrogate}/u.test(prompt) ||
      !Array.isArray(selections)
    )
      throw attachmentError('invalid_media')
    const selected = validateAttachmentSelections(selections)
    const now = Date.now()

    for (const [receipt, entry] of this.pending)
      if (entry.expires <= now) this.pending.delete(receipt)
    if (this.pending.size >= maxReceipts) throw attachmentError('limit')
    const receipt = randomUUID()
    const scope = turnScope(profile, teamId, conversationId, turnId)

    this.pending.set(receipt, {
      scope,
      selections: selected,
      route,
      prompt,
      authorize,
      expires: now + ttlMs,
    })
    setTimeout(() => this.pending.delete(receipt), ttlMs).unref()

    return { receipt, expiresAt: now + ttlMs }
  }

  async run(profile: Profile, turn: Turn, context: Context) {
    const route = this.route(profile)
    const { signal } = context
    const { attachments, access, prompt } = turn

    if (!route) throw attachmentError('unsupported')
    if (!attachments || !access) throw attachmentError('consent_required')
    const entry = this.pending.get(attachments.receipt)
    const scope = turnScope(profile, access.team, access.chat, attachments.turnId)

    if (!entry || entry.expires <= Date.now() || !isDeepStrictEqual(entry.scope, scope))
      throw attachmentError('consent_required')
    this.pending.delete(attachments.receipt)
    if (prompt !== entry.prompt || !isDeepStrictEqual(entry.route, route))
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
      signal: consentSignal,
      check,
    })

    check()
    if (!resolve) throw attachmentError('consent_required')
    const { value, coverage } = await withResponsesAttachments(
      {
        scope,
        selections: entry.selections,
        consent: approveResponsesAttachments(scope, route, entry.selections, prompt),
        route,
        prompt,
        signal,
        check,
        resolve,
      },
      async (media, _signal, authorizeDispatch) => {
        const outbound = responsesAttachmentInput(media, prompt, authorizeDispatch)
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

export async function runSelectedTurn(
  host: ResponsesAttachmentHost | undefined,
  profile: Profile,
  context: Context,
  turn: Turn,
) {
  if (turn.attachments) {
    if (!host) throw attachmentError('unsupported')

    return host.run(profile, turn, context)
  }

  return { ...(await runTurn(context, profile.connection.baseUrl, turn)), coverage: undefined }
}

export function attachmentIngress(
  configured: () => ResponsesAttachmentHost | undefined,
  profile: (id: string, model: string) => Promise<Profile>,
) {
  return {
    async capability(id: string, model: string) {
      const host = configured()

      return host
        ? profile(id, model).then(
            (found) => host.capability(found),
            () => null,
          )
        : null
    },
    async stage(
      id: string,
      request: StageAttachmentRequest,
      authorize: AuthorizeResponsesAttachment,
    ) {
      const host = configured()

      if (!host) throw attachmentError('unsupported')

      return host.stage(await profile(id, request.model), request, authorize)
    },
  }
}
