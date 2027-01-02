/* eslint-disable max-lines -- Media turns share the existing conversation adapters. */
import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'

import { compatibleBaseUrl } from '../compatible-provider-bridge.ts'

import { backgroundSummaryControl } from './background-summary-config.ts'
import {
  bindingSession,
  encode,
  isManaged,
  readBinding,
  resolveBinding,
  runtimeBinding,
  unavailable,
} from './bindings.ts'
import { executeTurn } from './execute-turn.ts'
import { engineProvider, engineVersion } from './inventory.ts'
import { runNativeConversation } from './native-conversation.ts'
import { nativeTrial } from './native-trial.ts'
import { OriginalPdfEngine } from './original-pdf-engine.ts'
import { checkedTools, engineProtocol, projectSettings } from './policy.ts'
import { turnPublicSearch } from './public-search.ts'
import { createProfile, engineProfile, scopeOf, verifiedProgram } from './profile.ts'
import { attachmentIngress } from './responses-attachment-ingress.ts'
import { inspectWorker } from './turn.ts'

import type { Binding, Connection, Sources } from './bindings.ts'
import type { TurnPermission } from './grant.ts'
import type { NativeProviderSource } from './native-provider-selection.ts'
import type { NativeToolAdapter } from './native-tool-turn.ts'
import type { NativeTrial } from './native-trial.ts'
import type { Identity } from './profile.ts'
import type { ResponsesAttachmentHost } from './responses-attachment-host.ts'
import type { EngineTool, Turn } from './turn.ts'

type Options = Sources & {
  root: string
  file: string
  identity: () => Identity | null
  responsesAttachments?: ResponsesAttachmentHost
  monitorAccount?: () => AbortSignal
  project?: (instanceId: string) => string | undefined
  tools?: readonly EngineTool[]
  nativeProviders?: NativeProviderSource
}

/** Main-process API only. No CLI, shell, remote create request or default account. */
export class EngineHost {
  private readonly options: Options
  private readonly sessions = new Map<string, ReturnType<typeof bindingSession>>()
  private readonly changing = new Set<string>()
  private readonly originalPdf: OriginalPdfEngine
  private epoch = 0
  readonly backgroundSummary = backgroundSummaryControl((id, turn) => this.ready(id, turn))
  readonly attachmentIngress = attachmentIngress(
    () => this.options.responsesAttachments,
    (id, model, conversation = '', revision) =>
      this.ready(id, { model, conversation, revision, prompt: '', text: () => {} }),
    () => this.originalPdf,
    () => this.options.nativeProviders,
  )
  constructor(options: Options) {
    this.options = options
    this.originalPdf = new OriginalPdfEngine(options.nativeProviders)
  }
  installResponsesAttachments(value: ResponsesAttachmentHost) {
    this.options.responsesAttachments ??= value
  }
  create() {
    verifiedProgram(this.options.file)
    const instanceId = createProfile(this.options.root, scopeOf(this.options.identity()))

    return { provider: engineProvider, instanceId }
  }
  private profile(id: string) {
    const identity = this.options.identity()

    if (!identity) throw unavailable()
    const scope = scopeOf(identity)
    const profile = engineProfile(this.options.root, scope, id)
    const epoch = this.epoch
    const check = () => {
      if (epoch !== this.epoch || scopeOf(this.options.identity()) !== scope) throw unavailable()
      engineProfile(this.options.root, scope, id)
    }

    return { ...profile, check, identity: { ...identity } }
  }

  private verified(id: string) {
    const profile = this.profile(id)
    const bytes = verifiedProgram(this.options.file)
    const check = () => {
      profile.check()
      verifiedProgram(this.options.file)
    }

    return { ...profile, check, bytes }
  }

  private resolve(id: string) {
    const profile = this.verified(id)
    const settings = projectSettings(profile.home, () => this.options.project?.(id))
    const tools = checkedTools(this.options.tools ?? [])
    const check = () => {
      profile.check()
      settings()
    }

    return { ...profile, check, tools }
  }

  private session(account: string) {
    if (this.changing.has(account)) throw unavailable()
    const session = this.sessions.get(account) ?? bindingSession()

    this.sessions.set(account, session)

    return session
  }

  private async context(id: string) {
    const profile = this.resolve(id)
    const session = this.session(profile.account)
    const binding = await readBinding(this.options.keys, profile.account)
    const check = () => {
      profile.check()
      if (this.sessions.get(profile.account) !== session) throw unavailable()
    }

    check()

    return { ...profile, check, binding, session }
  }

  async runtime(id: string) {
    return runtimeBinding(await this.context(id), this.options)
  }

  private async ready(id: string, turn?: Turn) {
    const profile = await this.context(id)
    const { binding, check, identity, folder } = profile

    if (turn?.revision && turn.revision !== binding.revision) throw unavailable()
    const connection = await resolveBinding(this.options, identity, binding, turn, folder)
    const protocol = engineProtocol(connection, isManaged(binding))

    check()

    return { ...profile, connection: { ...connection, protocol } }
  }

  async probe(id: string) {
    const { session, connection, binding, ...profile } = await this.ready(id)

    await inspectWorker(profile, connection)
    if (binding.kind === 'card' && !(await connection.key())) throw unavailable()
    profile.check()

    return {
      provider: engineProvider,
      version: engineVersion,
      origin: 'embedded' as const,
      models: [connection.model],
      tokens: session.tokens,
    }
  }

  private async change(
    { account, check, folder }: ReturnType<EngineHost['profile']>,
    operation: (account: string) => Promise<unknown>,
  ) {
    if (this.changing.has(account)) throw unavailable()
    this.changing.add(account)
    this.sessions.get(account)?.cancelActive()
    this.sessions.delete(account)
    this.options.returnPoints?.dropProfile(folder)
    try {
      await operation(account)
      check()

      return folder
    } finally {
      this.changing.delete(account)
    }
  }

  private async bind(profile: ReturnType<EngineHost['resolve']>, binding: Binding) {
    const encoded = encode({ ...binding, revision: randomUUID() })

    profile.check()
    await this.change(profile, (account) => this.options.keys.set(account, encoded))
  }

  async connect(id: string, connection: Connection, key: string) {
    const { protocol, model, models } = connection
    const baseUrl = compatibleBaseUrl(connection.baseUrl)

    await this.bind(this.resolve(id), { protocol, model, models, baseUrl, key })
  }

  async connectCard(id: string, sourceInstanceId: string, model: string, expectedRef?: string) {
    const profile = this.resolve(id)
    const binding = this.options.cards?.bind(profile.identity.owner, sourceInstanceId, model)

    if (!binding || (expectedRef !== undefined && binding.ref !== expectedRef)) throw unavailable()
    await this.bind(profile, binding)
  }

  async connectManaged(id: string, model: string) {
    const profile = this.resolve(id)
    const binding = { kind: 'managed' as const, model }
    const pending = this.session(profile.account)

    await resolveBinding(this.options, profile.identity, binding)
    if (this.sessions.get(profile.account) !== pending) throw unavailable()
    await this.bind(profile, binding)
  }

  async signOut(id: string) {
    // Revoking this profile's credential requires no executable. Removal still does.
    await this.change(this.profile(id), (account) => this.options.keys.delete(account))
  }

  async remove(id: string) {
    const folder = await this.change(this.verified(id), (account) =>
      this.options.keys.delete(account),
    )

    rmSync(folder, { recursive: true })
  }

  async restart(id: string) {
    const { account } = this.resolve(id)

    this.sessions.get(account)?.cancelActive()

    return this.probe(id)
  }

  async turn(id: string, turn: Omit<Turn, 'grant'> & { grant?: TurnPermission }) {
    const { grant, ...request } = turn

    try {
      const permission = grant?.claim(this.options.identity(), id, turn.conversation)

      return await this.execute(id, { ...request, grant: permission })
    } finally {
      grant?.revoke()
    }
  }

  async turnWithToolExchange(
    id: string,
    turn: Omit<Turn, 'grant' | 'tools'>,
    adapter: NativeToolAdapter,
  ) {
    return await this.execute(id, turn, adapter)
  }

  async nativeToolTest(request: NativeTrial) {
    const source = this.options.nativeProviders

    if (!source?.record) return 'route'
    const { instanceId, model, conversation } = request
    const turn = { model, conversation, prompt: '', text: () => {} }
    const ready = await this.ready(instanceId, turn)

    return nativeTrial(source, ready, request, () => readBinding(this.options.keys, ready.account))
  }

  private async execute(id: string, turn: Turn, adapter?: NativeToolAdapter) {
    turn.signal?.throwIfAborted()
    turn.grant?.signal.throwIfAborted()
    const ready = await this.ready(id, turn)
    const run = (request: Turn, selected?: NativeToolAdapter) =>
      executeTurn(ready, request, {
        adapter: selected,
        originalPdf: this.originalPdf,
        nativeProviders: this.options.nativeProviders,
        responsesAttachments: this.options.responsesAttachments,
        returnPoints: this.options.returnPoints,
        currentBinding: () => readBinding(this.options.keys, ready.account),
        monitorAccount: () => this.options.monitorAccount?.(),
      })

    const attachments = this.options.responsesAttachments
    const videoVia = turn.attachments && attachments?.videoVia(turn.attachments)

    if (videoVia && turnPublicSearch(turn, ready.identity)) throw unavailable()

    return adapter ||
      (turn.attachments && attachments?.isOriginal(turn.attachments)) ||
      videoVia === 'responses'
      ? run(turn, adapter)
      : runNativeConversation(id, turn, ready, this.options.nativeProviders, run, Boolean(videoVia))
  }

  close() {
    this.epoch++
    this.options.responsesAttachments?.clear()
    this.originalPdf.clear()
    for (const session of this.sessions.values()) session.cancelActive()
    this.sessions.clear()
  }
}
