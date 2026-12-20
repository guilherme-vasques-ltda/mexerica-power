import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'

import { compatibleBaseUrl } from '../compatible-provider-bridge.ts'

import {
  encode,
  isManaged,
  readBinding,
  resolveBinding,
  runtimeBinding,
  unavailable,
} from './bindings.ts'
import { engineProvider, engineVersion } from './inventory.ts'
import { checkedTools, engineProtocol, projectSettings } from './policy.ts'
import { createProfile, engineProfile, scopeOf, verifiedProgram } from './profile.ts'
import { inspectWorker, runTurn } from './turn.ts'

import type { Binding, Connection, Sources } from './bindings.ts'
import type { TurnPermission } from './grant.ts'
import type { Identity } from './profile.ts'
import type { EngineTool, Turn } from './turn.ts'

type Session = {
  histories: Map<string, unknown[]>
  toolCalls: Map<string, Set<string>>
  tokens: number
  active: Map<string, AbortController>
}
type Options = Sources & {
  root: string
  file: string
  identity: () => Identity | null
  project?: (instanceId: string) => string | undefined
  tools?: readonly EngineTool[]
}

/** Main-process API only. No CLI, shell, remote create request or default account. */
export class EngineHost {
  private readonly options: Options
  private readonly sessions = new Map<string, Session>()
  private readonly changing = new Set<string>()
  private epoch = 0

  constructor(options: Options) {
    this.options = options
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
    // Mark the session before the first await. Late reads must not undo a sign-out.
    const session = this.sessions.get(account) ?? {
      histories: new Map<string, unknown[]>(),
      toolCalls: new Map<string, Set<string>>(),
      tokens: 0,
      active: new Map<string, AbortController>(),
    }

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
    return runtimeBinding(await this.context(id), this.options.modelList)
  }

  private async ready(id: string, turn?: Turn) {
    const profile = await this.context(id)
    const { binding, check, identity, folder } = profile

    if (turn?.revision && turn.revision !== binding.revision) throw unavailable()
    const connection = await resolveBinding(this.options, identity, binding, turn, folder)

    check()

    return {
      ...profile,
      connection: { ...connection, protocol: engineProtocol(connection, isManaged(binding)) },
    }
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
    for (const controller of this.sessions.get(account)?.active.values() ?? []) controller.abort()
    this.sessions.delete(account)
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

    for (const controller of this.sessions.get(account)?.active.values() ?? []) controller.abort()

    return this.probe(id)
  }

  async turn(id: string, turn: Omit<Turn, 'grant'> & { grant?: TurnPermission }) {
    const { grant, ...request } = turn

    try {
      const permission = grant?.claim(this.options.identity(), id, turn.conversation)

      await this.execute(id, { ...request, grant: permission })
    } finally {
      grant?.revoke()
    }
  }

  private async execute(id: string, turn: Turn) {
    turn.signal?.throwIfAborted()
    turn.grant?.signal.throwIfAborted()
    const { account, home, bytes, connection, binding, check, session, tools } = await this.ready(
      id,
      turn,
    )

    const slot = turn.revision ? turn.conversation : ''

    if (session.active.has(slot)) throw unavailable()
    const controller = new AbortController()
    const signals = [controller.signal]

    if (turn.signal) signals.push(turn.signal)
    if (turn.grant) signals.push(turn.grant.signal)
    const signal = AbortSignal.any(signals)
    const current = () => {
      signal.throwIfAborted()
      check()
    }
    const key = async () => {
      current()
      const saved = await readBinding(this.options.keys, account)

      current()
      if (saved.revision !== binding.revision) return null
      const value = await connection.key()

      current()

      return value
    }
    const historyId = JSON.stringify([binding.revision, turn.conversation])
    const { histories, toolCalls } = session

    session.active.set(slot, controller)
    try {
      current()
      const reply = await runTurn(
        {
          protocol: connection.protocol,
          model: connection.model,
          home,
          bytes,
          signal,
          key,
          tools: turn.tools ? checkedTools(turn.tools) : tools,
          history: histories.get(historyId),
          claimToolCall: (callId) => {
            const calls = toolCalls.get(historyId) ?? new Set<string>()

            if (calls.has(callId) || calls.size >= 4096) return false
            calls.add(callId)
            toolCalls.set(historyId, calls)

            return true
          },
          check: current,
        },
        connection.baseUrl,
        turn,
      )

      current()
      histories.set(historyId, reply.history)
      session.tokens += reply.tokens
    } finally {
      session.active.delete(slot)
      controller.abort()
    }
  }

  close() {
    this.epoch++
    for (const { active } of this.sessions.values())
      for (const controller of active.values()) controller.abort()
    this.sessions.clear()
  }
}
