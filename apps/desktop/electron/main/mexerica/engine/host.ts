import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'

import { compatibleBaseUrl } from '../compatible-provider-bridge.ts'

import { encode, readBinding, resolveBinding, unavailable } from './bindings.ts'
import { engineProvider, engineVersion } from './inventory.ts'
import { checkedTools, checkDirectory } from './policy.ts'
import { createProfile, engineProfile, scopeOf, verifiedProgram } from './profile.ts'
import { runTurn } from './turn.ts'

import type { Binding, Connection, Sources } from './bindings.ts'
import type { TurnPermission } from './grant.ts'
import type { Identity } from './profile.ts'
import type { EngineTool, Turn } from './turn.ts'

type Session = { histories: Map<string, unknown[]>; tokens: number }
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
  private readonly active = new Map<string, AbortController>()
  private readonly sessions = new Map<string, Session>()
  private readonly changing = new Set<string>()
  private epoch = 0

  constructor(options: Options) {
    this.options = options
  }

  create() {
    const scope = scopeOf(this.options.identity())

    verifiedProgram(this.options.file)

    return { provider: engineProvider, instanceId: createProfile(this.options.root, scope) }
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

  private resolve(id: string) {
    const profile = this.profile(id)
    const project = this.options.project?.(id)
    const checkSettings = () => {
      if (project !== this.options.project?.(id)) throw unavailable()
      checkDirectory(profile.home)
      if (project !== undefined) checkDirectory(project)
    }

    checkSettings()
    const tools = checkedTools(this.options.tools ?? [])
    const bytes = verifiedProgram(this.options.file)
    const check = () => {
      profile.check()
      checkSettings()
      verifiedProgram(this.options.file)
    }

    return { ...profile, check, bytes, tools }
  }

  private session(account: string) {
    if (this.changing.has(account)) throw unavailable()
    // Mark the session before the first await. Late reads must not undo a sign-out.
    const session = this.sessions.get(account) ?? {
      histories: new Map<string, unknown[]>(),
      tokens: 0,
    }

    this.sessions.set(account, session)

    return session
  }

  private async ready(id: string, turn?: Turn) {
    const profile = this.resolve(id)
    const session = this.session(profile.account)
    const binding = await readBinding(this.options.keys, profile.account)
    const check = () => {
      profile.check()
      if (this.sessions.get(profile.account) !== session) throw unavailable()
    }

    check()

    if (turn && (binding.kind === 'managed') !== Boolean(turn.grant)) throw unavailable()
    const connection = await resolveBinding(this.options, profile.identity, binding, turn?.grant)

    check()

    return { ...profile, check, connection, binding, session }
  }

  async probe(id: string) {
    const { session, connection, binding, home, bytes, check, tools } = await this.ready(id)

    await runTurn(
      {
        protocol: connection.protocol,
        model: connection.model,
        home,
        bytes,
        check,
        tools,
        signal: AbortSignal.timeout(15000),
        key: () => Promise.resolve(null),
      },
      connection.baseUrl,
    )
    check()
    if (binding.kind === 'card' && !(await connection.key())) throw unavailable()
    check()

    return {
      provider: engineProvider,
      version: engineVersion,
      origin: 'embedded' as const,
      models: [connection.model],
      tokens: session.tokens,
    }
  }

  private forget(account: string) {
    this.active.get(account)?.abort()
    this.sessions.delete(account)
  }

  private async change(
    { account, check, folder }: ReturnType<EngineHost['profile']>,
    operation: (account: string) => Promise<unknown>,
  ) {
    if (this.changing.has(account)) throw unavailable()
    this.changing.add(account)
    this.forget(account)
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
    const { protocol, model, baseUrl } = connection

    await this.bind(this.resolve(id), { protocol, model, baseUrl: compatibleBaseUrl(baseUrl), key })
  }

  async connectCard(id: string, sourceInstanceId: string, model: string) {
    const profile = this.resolve(id)
    const binding = this.options.cards?.bind(profile.identity.owner, sourceInstanceId, model)

    if (!binding) throw unavailable()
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
    const folder = await this.change(this.resolve(id), (account) =>
      this.options.keys.delete(account),
    )

    rmSync(folder, { recursive: true })
  }

  async restart(id: string) {
    const { account } = this.resolve(id)

    this.active.get(account)?.abort()

    return this.probe(id)
  }

  async turn(id: string, turn: Omit<Turn, 'grant'> & { grant?: TurnPermission }) {
    const { grant, ...request } = turn
    const permission = grant?.claim(this.options.identity(), id, turn.conversation)

    try {
      await this.execute(id, { ...request, grant: permission })
    } finally {
      grant?.revoke()
    }
  }

  private async execute(id: string, turn: Turn) {
    turn.signal?.throwIfAborted()
    turn.grant?.signal.throwIfAborted()
    const { account, home, bytes, connection, binding, tools, check, session } = await this.ready(
      id,
      turn,
    )

    if (this.active.has(account)) throw new Error('Mexerica Engine is busy.')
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
    const { histories } = session

    this.active.set(account, controller)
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
          tools,
          history: histories.get(historyId),
          check: current,
        },
        connection.baseUrl,
        turn,
      )

      current()
      histories.set(historyId, reply.history)
      session.tokens += reply.tokens
    } finally {
      this.active.delete(account)
      controller.abort()
    }
  }

  close() {
    this.epoch++
    for (const controller of this.active.values()) controller.abort()
    this.sessions.clear()
  }
}
