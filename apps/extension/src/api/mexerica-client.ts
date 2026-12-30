// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { consumeSseJson } from '../shared/sse'

import type {
  BackgroundMode,
  DriverMode,
  ExtensionCall,
  ExtensionCallResult,
} from '../shared/protocol'
import type { StoredAuth } from '../shared/storage'
import type { XBotAckRequest } from '../shared/x-mentions'
import type { NotesOperation } from '../../../../packages/personal-areas/src/notes'

export type SocialProviderId = 'google' | 'apple' | 'oidc'

export type SocialProviderOption = {
  provider: SocialProviderId
  name: string
}

export type TeamSummary = {
  id: string
  name: string
  role?: string
}

export type ConversationSummary = {
  sessionId: string
  title?: string
  updatedAt?: string
  runtimeId?: string
  agentRuntime?: string
  avatar?: string
  avatarBackground?: string
  kind?: string
  parentSessionId?: string
  isBot?: boolean
  berga?: boolean
}

export type RuntimeSummary = {
  id: string
  label?: string
  name?: string
  provider?: string
  online?: boolean
}

export type SessionConfigOption = {
  id: string
  name: string
  kind: 'model' | 'effort' | 'fast'
  description?: string
  currentValue: string
  options: { value: string; name: string; description?: string }[]
}

export type SessionConfigState = {
  status: 'ready' | 'busy' | 'dormant' | 'unsupported' | 'offline'
  options: SessionConfigOption[]
  reason?: string
}

export type SessionConfigPick = {
  model?: string
  effort?: string
  fast?: string
}

export type TransferUploadFileItem = {
  id?: string
  fileName: string
  size: number | null
  status: string
  contentType?: string | null
  downloadUrl?: string
  previewUrl?: string
}

export type DownloadTransferGroup = {
  groupId: string
  direction: 'upload' | 'download'
  status: string
  label?: string | null
  files: TransferUploadFileItem[]
}

export type TransferUploadPart = {
  type: 'transfer-upload'
  groupId: string
  status: 'ready' | 'uploading' | 'failed'
  archive?: boolean
  files: TransferUploadFileItem[]
}

export type ChatMessagePart =
  | { type: 'text'; text: string }
  | { type: 'file'; mediaType: string; filename?: string; url: string }
  | TransferUploadPart
  | { type: 'data-attachment'; data: TransferUploadPart }
  | { type: string; [key: string]: unknown }

export type ChatMessage = {
  id: string
  role: 'user' | 'assistant'
  parts: ChatMessagePart[]
}

export type ServerApprovalCard = {
  toolCallId: string
  waitId: string
  status: string
  title?: string
  summary?: string
}

export type ConversationDetail = {
  title?: string
  runtimeId?: string
  agentRuntime?: string
  berga?: boolean
  activeRun: { streamId: string; startedAt?: string } | null
  approvalCards: ServerApprovalCard[]
  messages: ChatMessage[]
}

export type SendChatTurnResult = { status: 'streamed' } | { status: 'queued'; streamId: string }

export class MexericaApiError extends Error {
  status: number
  code?: string
  details?: Record<string, unknown>

  constructor(status: number, message: string, code?: string, details?: Record<string, unknown>) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

export class MexericaClient {
  readonly serverUrl: string
  readonly token: string
  readonly locale: string

  constructor(serverUrl: string, token: string, locale = 'pt-BR') {
    this.serverUrl = serverUrl.replace(/\/+$/, '')
    this.token = token
    this.locale = locale
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    return {
      Authorization: `Bearer ${this.token}`,
      'X-Atlas-Client': 'mexerica-chrome-extension',
      'X-Atlas-Locale': this.locale,
      ...(extra ?? {}),
    }
  }

  private async requestJson<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${this.serverUrl}${path}`, {
      ...init,
      headers: this.headers(init?.headers as Record<string, string> | undefined),
    })

    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as {
        error?: { code?: string; message?: string; details?: Record<string, unknown> }
      } | null

      throw new MexericaApiError(
        res.status,
        body?.error?.message ?? `HTTP ${res.status}`,
        body?.error?.code,
        body?.error?.details,
      )
    }

    return (await res.json()) as T
  }

  static async requestEmailOtp(serverUrl: string, email: string): Promise<void> {
    const base = serverUrl.replace(/\/+$/, '')
    const res = await fetch(`${base}/auth/email/request-code`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Atlas-Client': 'mexerica-chrome-extension',
      },
      body: JSON.stringify({ email }),
    })

    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null

      throw new MexericaApiError(res.status, body?.error?.message ?? `HTTP ${res.status}`)
    }
  }

  static async verifyEmailOtp(serverUrl: string, email: string, code: string): Promise<StoredAuth> {
    const base = serverUrl.replace(/\/+$/, '')
    const res = await fetch(`${base}/auth/email/verify-code`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Atlas-Client': 'mexerica-chrome-extension',
      },
      body: JSON.stringify({ email, code }),
    })

    return parseSignInResponse(base, res)
  }

  static async signInPassword(
    serverUrl: string,
    email: string,
    password: string,
  ): Promise<StoredAuth> {
    const base = serverUrl.replace(/\/+$/, '')
    const res = await fetch(`${base}/auth/password/sign-in`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Atlas-Client': 'mexerica-chrome-extension',
      },
      body: JSON.stringify({ email, password }),
    })

    return parseSignInResponse(base, res)
  }

  static async verifyMfa(serverUrl: string, mfaToken: string, code: string): Promise<StoredAuth> {
    const base = serverUrl.replace(/\/+$/, '')
    const res = await fetch(`${base}/auth/mfa/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Atlas-Client': 'mexerica-chrome-extension',
      },
      body: JSON.stringify({ mfaToken, code }),
    })

    return parseSignInResponse(base, res)
  }

  /** Probes which official social sign-in providers the Mexerica server offers. */
  static async listSocialProviders(serverUrl: string): Promise<SocialProviderOption[]> {
    const base = serverUrl.replace(/\/+$/, '')
    const res = await fetch(`${base}/auth/social/login`, {
      method: 'GET',
      headers: { 'X-Atlas-Client': 'mexerica-chrome-extension' },
    }).catch(() => null)

    if (!res || !res.ok) return []
    const raw =
      res.headers.get('X-Mexerica-Social-Providers') ??
      res.headers.get('X-Nuphos-Social-Providers') ??
      ''
    const oidcName =
      res.headers.get('X-Mexerica-Social-Oidc-Name') ??
      res.headers.get('X-Nuphos-Social-Oidc-Name') ??
      'SSO'

    return raw
      .split(',')
      .map((s) => s.trim())
      .filter((p): p is SocialProviderId => p === 'google' || p === 'apple' || p === 'oidc')
      .map((provider) => ({
        provider,
        name: provider === 'google' ? 'Google' : provider === 'apple' ? 'Apple' : oidcName,
      }))
  }

  /**
   * Completes RFC 8252 PKCE social sign-in via `chrome.identity.launchWebAuthFlow`
   * against the Mexerica server's `/auth/native/session` + `/auth/social/:provider/start`.
   */
  static async signInWithSocialProvider(
    serverUrl: string,
    provider: SocialProviderId,
  ): Promise<StoredAuth> {
    if (!chrome.identity?.getRedirectURL || !chrome.identity?.launchWebAuthFlow) {
      throw new MexericaApiError(501, 'Social sign-in requires chrome.identity')
    }
    const base = serverUrl.replace(/\/+$/, '')
    const redirectUri = chrome.identity.getRedirectURL('callback')
    const verifier = randomBase64Url(32)
    const challenge = await sha256Base64Url(verifier)
    const clientState = randomBase64Url(16)

    const regRes = await fetch(`${base}/auth/native/session`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Atlas-Client': 'mexerica-chrome-extension',
      },
      body: JSON.stringify({
        redirectUri,
        codeChallenge: challenge,
        codeChallengeMethod: 'S256',
        clientState,
      }),
    })

    if (!regRes.ok) {
      const errBody = (await regRes.json().catch(() => null)) as {
        error?: { code?: string; message?: string }
      } | null

      throw new MexericaApiError(
        regRes.status,
        errBody?.error?.message ?? `HTTP ${regRes.status}`,
        errBody?.error?.code,
      )
    }
    const { handle } = (await regRes.json()) as { handle: string }
    const startUrl = `${base}/auth/social/${encodeURIComponent(provider)}/start?handle=${encodeURIComponent(handle)}`
    const callbackUrl = await chrome.identity.launchWebAuthFlow({
      url: startUrl,
      interactive: true,
    })

    if (!callbackUrl) throw new MexericaApiError(400, 'Login cancelado.')
    const parsed = new URL(callbackUrl)
    const returnedState = parsed.searchParams.get('state')
    const deliveryCode = parsed.searchParams.get('code')
    const errParam = parsed.searchParams.get('error')

    if (errParam) throw new MexericaApiError(400, errParam)
    if (returnedState !== clientState || !deliveryCode) {
      throw new MexericaApiError(400, 'Não foi possível concluir o login. Tente novamente.')
    }

    const redeemRes = await fetch(`${base}/auth/native/session/redeem`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Atlas-Client': 'mexerica-chrome-extension',
      },
      body: JSON.stringify({ handle, codeVerifier: verifier, code: deliveryCode }),
    })

    return parseSignInResponse(base, redeemRes)
  }

  async listTeams(): Promise<TeamSummary[]> {
    const data = await this.requestJson<{ teams: TeamSummary[] }>('/teams')

    return data.teams ?? []
  }

  async personalNotesAvailable(teamId: string, userId: string): Promise<boolean> {
    const value = await this.requestJson<{ personalNotes?: boolean; version?: number }>(
      `/teams/${encodeURIComponent(teamId)}/personal-notes/v1/capability`,
      { headers: { 'X-Mexerica-Expected-User': userId }, cache: 'no-store' },
    )

    return value.personalNotes === true && value.version === 1
  }

  async applyPersonalNote(
    teamId: string,
    userId: string,
    operation: NotesOperation,
  ): Promise<void> {
    await this.requestJson(`/teams/${encodeURIComponent(teamId)}/personal-notes/v1/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Mexerica-Expected-User': userId },
      body: JSON.stringify(operation),
    })
  }

  async readPersonalNote(teamId: string, userId: string, id: string): Promise<{ body: string }> {
    return this.requestJson(
      `/teams/${encodeURIComponent(teamId)}/personal-notes/v1/notes/${encodeURIComponent(id)}`,
      { headers: { 'X-Mexerica-Expected-User': userId }, cache: 'no-store' },
    )
  }

  /** Whether this server answers on X for a saved post; an older server has no such route. */
  async xBotAcksAvailable(): Promise<boolean> {
    const data = await this.requestJson<{ xBotAcks?: boolean }>('/mexerica/x-bot/capabilities')

    return data.xBotAcks === true
  }

  /** The X account linked to this person, when the server offers the @mexericabot answer. */
  async xAccountLink(): Promise<{ linked: boolean; username?: string }> {
    return this.requestJson('/mexerica/x-bot/link')
  }

  /** A one-time page that signs the person in to X to link their account. */
  async startXAccountLink(): Promise<string> {
    const data = await this.requestJson<{ startUrl: string }>('/mexerica/x-bot/link', {
      method: 'POST',
    })

    return data.startUrl
  }

  async unlinkXAccount(): Promise<void> {
    await this.requestJson('/mexerica/x-bot/link', { method: 'DELETE' })
  }

  /** Asks the server to like the saved X post and answer the person's mention; never blocks a save. */
  async requestXBotAck(body: XBotAckRequest): Promise<void> {
    await this.requestJson('/mexerica/x-bot/acks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  }

  async listBots(teamId: string): Promise<ConversationSummary[]> {
    const q = new URLSearchParams({
      teamId,
      bots: 'true',
      scope: 'team',
      limit: '50',
      archived: 'exclude',
    })
    const data = await this.requestJson<{ conversations?: ConversationSummary[] }>(
      `/agent/conversations?${q.toString()}`,
    )

    return (data.conversations ?? []).map((b) => ({ ...b, isBot: true }))
  }

  async listConversations(teamId: string): Promise<ConversationSummary[]> {
    const q = new URLSearchParams({
      teamId,
      limit: '30',
      scope: 'mine',
      archived: 'exclude',
    })
    const data = await this.requestJson<{ conversations?: ConversationSummary[] }>(
      `/agent/conversations?${q.toString()}`,
    )

    return data.conversations ?? []
  }

  async getConversation(
    sessionId: string,
    teamId: string,
    opts?: { omitMessages?: boolean; tail?: number; live?: boolean },
  ): Promise<ConversationDetail> {
    const q = new URLSearchParams({ teamId })

    // Without it the server waits for the person's computer, up to 3 s when it is asleep.
    if (!opts?.live) q.set('runtimeState', 'omit')
    if (opts?.omitMessages) q.set('messages', 'omit')
    else q.set('tail', String(opts?.tail ?? 80))

    const data = await this.requestJson<{
      messages?: {
        messageId?: string
        id?: string
        role: 'user' | 'assistant'
        parts?: ChatMessagePart[]
      }[]
      title?: string
      runtimeId?: string
      agentRuntime?: string
      berga?: boolean
      activeRun?: { streamId: string; startedAt?: string } | null
      approvalCards?: ServerApprovalCard[]
    }>(`/agent/conversations/${encodeURIComponent(sessionId)}?${q.toString()}`)

    return {
      title: data.title,
      runtimeId: data.runtimeId,
      agentRuntime: data.agentRuntime,
      ...(data.berga ? { berga: true } : {}),
      activeRun: data.activeRun ?? null,
      approvalCards: Array.isArray(data.approvalCards) ? data.approvalCards : [],
      messages: (data.messages ?? []).map((m) => ({
        id: m.id ?? m.messageId ?? crypto.randomUUID(),
        role: m.role,
        parts: Array.isArray(m.parts) ? m.parts : [],
      })),
    }
  }

  /** Opens or retrieves the user's private Berga orchestrator conversation for this team. */
  async openBergaChat(
    teamId: string,
  ): Promise<{ sessionId: string } | { needsComputer: true } | null> {
    try {
      const data = await this.requestJson<{ sessionId?: string }>(
        `/teams/${encodeURIComponent(teamId)}/berga/chat`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ locale: this.locale }),
        },
      )

      return data.sessionId ? { sessionId: data.sessionId } : null
    } catch (err) {
      if (err instanceof MexericaApiError) {
        if (err.status === 409) return { needsComputer: true }
        if (err.status === 404 || err.status === 403) return null
      }

      return null
    }
  }

  async listRuntimes(teamId: string): Promise<RuntimeSummary[]> {
    const data = await this.requestJson<{ runtimes?: RuntimeSummary[] }>(
      `/teams/${encodeURIComponent(teamId)}/agent-runtimes`,
    )

    return data.runtimes ?? []
  }

  async getRuntimeModelConfig(
    teamId: string,
    runtimeId: string,
    pick?: SessionConfigPick,
  ): Promise<SessionConfigState> {
    const q = new URLSearchParams()

    if (pick?.model) q.set('model', pick.model)
    if (pick?.effort) q.set('effort', pick.effort)
    if (pick?.fast) q.set('fast', pick.fast)
    const suffix = q.size > 0 ? `?${q.toString()}` : ''

    return this.requestJson<SessionConfigState>(
      `/teams/${encodeURIComponent(teamId)}/agent-runtimes/${encodeURIComponent(runtimeId)}/model-config${suffix}`,
    )
  }

  async getConversationModelConfig(sessionId: string, teamId: string): Promise<SessionConfigState> {
    const q = new URLSearchParams({ teamId })

    return this.requestJson<SessionConfigState>(
      `/agent/conversations/${encodeURIComponent(sessionId)}/model-config?${q.toString()}`,
    )
  }

  async patchConversationModelConfig(
    sessionId: string,
    teamId: string,
    configId: string,
    value: string,
  ): Promise<SessionConfigState> {
    const q = new URLSearchParams({ teamId })

    return this.requestJson<SessionConfigState>(
      `/agent/conversations/${encodeURIComponent(sessionId)}/model-config?${q.toString()}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ configId, value }),
      },
    )
  }

  async uploadFileTransfer(
    teamId: string,
    items: { name: string; mediaType: string; blob: Blob; previewUrl?: string }[],
    label?: string,
    signal?: AbortSignal,
  ): Promise<TransferUploadPart> {
    const created = await this.requestJson<{
      groupId: string
      files: { id: string; fileName: string; uploadUrl: string }[]
    }>(`/teams/${encodeURIComponent(teamId)}/file-transfers`, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        direction: 'upload',
        ...(label ? { label } : {}),
        files: items.map((item) => ({
          fileName: item.name,
          size: Math.max(1, item.blob.size),
          contentType: item.mediaType || null,
        })),
      }),
    })

    for (let i = 0; i < items.length; i++) {
      const item = items[i]!
      const target = created.files[i]

      if (!target?.uploadUrl) throw new Error(`Missing upload URL for ${item.name}`)
      const putRes = await fetch(target.uploadUrl, {
        method: 'PUT',
        signal,
        headers: item.mediaType ? { 'Content-Type': item.mediaType } : undefined,
        body: item.blob,
      })

      if (!putRes.ok) {
        throw new MexericaApiError(
          putRes.status,
          `Upload failed for ${item.name} (${putRes.status})`,
        )
      }
    }

    const finalized = await this.requestJson<{
      groupId: string
      status: string
      files: { fileName: string; size?: number | null; status: string }[]
    }>(
      `/teams/${encodeURIComponent(teamId)}/file-transfers/${encodeURIComponent(created.groupId)}/finalize`,
      { method: 'POST', signal },
    )

    if (finalized.status !== 'ready') {
      throw new Error(`Attachment transfer not ready (${finalized.status})`)
    }

    return {
      type: 'transfer-upload',
      groupId: finalized.groupId,
      status: 'ready',
      files: finalized.files.map((f, idx) => ({
        fileName: f.fileName,
        size: f.size ?? items[idx]?.blob.size ?? null,
        status: f.status,
        ...(items[idx]?.previewUrl ? { previewUrl: items[idx]!.previewUrl } : {}),
      })),
    }
  }

  /**
   * `/compact` (MEP-1981); the server writes blanks ahead of the JSON while the AI works. `renew`
   * holds the `renewal` of each session the person agreed to restart, which nothing undoes.
   */
  compactConversation(
    sessionId: string,
    teamId: string,
    renew?: string[],
  ): Promise<{
    results: { sessionId: string; title?: string; result: string; renewal?: string }[]
  }> {
    return this.requestJson(
      `/agent/conversations/${encodeURIComponent(sessionId)}/compact?teamId=${encodeURIComponent(teamId)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(renew ? { renew } : {}),
      },
    )
  }

  /**
   * Sends a turn (or resumes an active stream). Never puts arbitrary external URLs
   * in `X-Atlas-Url`; only sends `X-Atlas-Url` when the page matches this server origin.
   */
  async sendChatTurn(args: {
    sessionId: string
    teamId: string
    streamId: string
    messages: unknown[]
    runtimeId?: string
    initialSessionConfig?: SessionConfigPick
    resume?: boolean
    resumeFrom?: number
    internalAtlasUrl?: string
    signal?: AbortSignal
    onFrame: (frame: Record<string, unknown>) => void
  }): Promise<SendChatTurnResult> {
    const safeAtlasUrl = this.matchInternalOriginUrl(args.internalAtlasUrl)
    const res = await fetch(`${this.serverUrl}/agent/chat`, {
      method: 'POST',
      signal: args.signal,
      headers: this.headers({
        'Content-Type': 'application/json',
        ...(safeAtlasUrl ? { 'X-Atlas-Url': safeAtlasUrl } : {}),
      }),
      body: JSON.stringify({
        id: args.sessionId,
        teamId: args.teamId,
        streamId: args.streamId,
        messages: args.messages,
        clientCapabilities: { serverQueue: true },
        ...(args.runtimeId ? { runtimeId: args.runtimeId } : {}),
        ...(args.initialSessionConfig ? { initialSessionConfig: args.initialSessionConfig } : {}),
        ...(args.resume ? { resume: true } : {}),
        ...(typeof args.resumeFrom === 'number' ? { resumeFrom: args.resumeFrom } : {}),
      }),
    })

    if (res.status === 202) {
      const queued = (await res.json().catch(() => null)) as {
        status?: string
        streamId?: string
      } | null

      return { status: 'queued', streamId: queued?.streamId ?? args.streamId }
    }

    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as {
        error?: { code?: string; message?: string; details?: Record<string, unknown> }
      } | null

      throw new MexericaApiError(
        res.status,
        body?.error?.message ?? `HTTP ${res.status}`,
        body?.error?.code,
        body?.error?.details,
      )
    }
    await consumeSseJson(res, args.onFrame, args.signal)

    return { status: 'streamed' }
  }

  private matchInternalOriginUrl(candidate?: string): string | undefined {
    if (!candidate) return undefined
    try {
      const parsed = new URL(candidate)
      const server = new URL(this.serverUrl)

      return parsed.origin === server.origin ? candidate : undefined
    } catch {
      return undefined
    }
  }

  async abortChat(streamId: string): Promise<void> {
    await fetch(`${this.serverUrl}/agent/chat/${encodeURIComponent(streamId)}/abort`, {
      method: 'POST',
      headers: this.headers(),
    }).catch(() => undefined)
  }

  async decideToolApproval(
    sessionId: string,
    teamId: string,
    toolCallId: string,
    decision: 'allow' | 'reject',
    waitId?: string,
    resolutionId?: string,
  ): Promise<{ ok: boolean }> {
    const q = new URLSearchParams({ teamId })

    return this.requestJson<{ ok: boolean }>(
      `/agent/conversations/${encodeURIComponent(sessionId)}/tool-approvals/${encodeURIComponent(toolCallId)}?${q.toString()}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision,
          ...(waitId ? { waitId } : {}),
          ...(resolutionId ? { resolutionId } : {}),
        }),
      },
    )
  }

  async transcribeAudio(teamId: string, blob: Blob): Promise<string> {
    const form = new FormData()

    form.append('file', blob, 'mexerica-voice.webm')
    const res = await fetch(
      `${this.serverUrl}/teams/${encodeURIComponent(teamId)}/voice-transcriptions`,
      {
        method: 'POST',
        headers: this.headers(),
        body: form,
      },
    )

    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null

      throw new MexericaApiError(res.status, body?.error?.message ?? `HTTP ${res.status}`)
    }
    const data = (await res.json()) as { text?: string }

    return data.text?.trim() ?? ''
  }

  async listConversationDownloads(
    teamId: string,
    sessionId: string,
  ): Promise<DownloadTransferGroup[]> {
    const data = await this.requestJson<{ groups?: DownloadTransferGroup[] }>(
      `/agent-sessions/${encodeURIComponent(sessionId)}/teams/${encodeURIComponent(teamId)}/file-transfers/downloads`,
    )

    return data.groups ?? []
  }

  async resolveTransferDownloadUrls(
    teamId: string,
    groupId: string,
  ): Promise<DownloadTransferGroup> {
    return this.requestJson<DownloadTransferGroup>(
      `/teams/${encodeURIComponent(teamId)}/file-transfers/${encodeURIComponent(groupId)}/download`,
    )
  }

  async registerChromeLink(input: {
    linkId: string
    teamId: string
    sessionId?: string
    tabId?: number
    driverMode: DriverMode
    backgroundMode: BackgroundMode
    pageUrl?: string
    pageTitle?: string
    extensionVersion?: string
  }): Promise<void> {
    await this.requestJson('/mexerica-chrome/links', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    })
  }

  async openChromeLinkEvents(
    linkId: string,
    handlers: {
      onConnected: () => void
      onCall: (call: ExtensionCall) => void
      onCancel: (callId: string) => void
      onServerError?: (code: string, message: string) => void
    },
    signal: AbortSignal,
  ): Promise<void> {
    const res = await fetch(
      `${this.serverUrl}/mexerica-chrome/links/${encodeURIComponent(linkId)}/events`,
      { headers: this.headers(), signal },
    )

    if (!res.ok) throw new MexericaApiError(res.status, `Chrome link stream HTTP ${res.status}`)
    let streamErr: Error | null = null

    await consumeSseJson(
      res,
      (payload) => {
        if (payload.type === 'connected') {
          handlers.onConnected()
        } else if (payload.type === 'call' && typeof payload.callId === 'string') {
          handlers.onCall(payload as unknown as ExtensionCall)
        } else if (payload.type === 'cancel' && typeof payload.callId === 'string') {
          handlers.onCancel(payload.callId)
        } else if (payload.type === 'error') {
          const code = typeof payload.code === 'string' ? payload.code : 'stream_error'
          const message =
            typeof payload.message === 'string' ? payload.message : 'Chrome link stream error'

          handlers.onServerError?.(code, message)
          streamErr = new MexericaApiError(410, message, code)
        }
      },
      signal,
    )
    if (streamErr) throw streamErr
  }

  async sendChromeCallResult(
    linkId: string,
    callId: string,
    result: ExtensionCallResult,
  ): Promise<void> {
    await this.requestJson(
      `/mexerica-chrome/links/${encodeURIComponent(linkId)}/results/${encodeURIComponent(callId)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(result),
      },
    )
  }

  async countDownChromeCall(
    linkId: string,
    callId: string,
    sends: { what: string; to: string },
  ): Promise<boolean> {
    try {
      const { go } = await this.requestJson<{ go: boolean }>(
        `/mexerica-chrome/links/${encodeURIComponent(linkId)}/countdown/${encodeURIComponent(callId)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(sends),
        },
      )

      return go
    } catch (error) {
      // A server from before the countdown has no such route.
      if (error instanceof MexericaApiError && error.status === 404) return true
      throw error
    }
  }

  async unregisterChromeLink(linkId: string): Promise<void> {
    await fetch(`${this.serverUrl}/mexerica-chrome/links/${encodeURIComponent(linkId)}`, {
      method: 'DELETE',
      headers: this.headers(),
    }).catch(() => undefined)
  }
}

async function parseSignInResponse(serverUrl: string, res: Response): Promise<StoredAuth> {
  const body = (await res.json().catch(() => null)) as {
    token?: string
    user?: { id: string; email: string; name?: string }
    error?: { code?: string; message?: string; details?: Record<string, unknown> }
  } | null

  if (!res.ok) {
    throw new MexericaApiError(
      res.status,
      body?.error?.message ?? `HTTP ${res.status}`,
      body?.error?.code,
      body?.error?.details,
    )
  }
  if (!body?.token || !body.user?.id) {
    throw new MexericaApiError(500, 'Unexpected sign-in response from server')
  }

  return { serverUrl, token: body.token, user: body.user }
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = ''

  for (const b of bytes) bin += String.fromCharCode(b)

  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function randomBase64Url(byteCount: number): string {
  const bytes = new Uint8Array(byteCount)

  crypto.getRandomValues(bytes)

  return bytesToBase64Url(bytes)
}

async function sha256Base64Url(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))

  return bytesToBase64Url(new Uint8Array(digest))
}
