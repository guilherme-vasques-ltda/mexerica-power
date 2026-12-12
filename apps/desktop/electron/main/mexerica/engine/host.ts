import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'

import { PROVIDER_KEY_PATTERN } from '../compatible-connection.ts'
import { compatibleBaseUrl } from '../compatible-provider-bridge.ts'

import { engineProvider, engineVersion } from './inventory.ts'
import { createProfile, engineProfile, scopeOf, verifiedProgram } from './profile.ts'
import { runTurn } from './turn.ts'

import type { KeyStore } from '../compatible-connection.ts'
import type { Identity } from './profile.ts'
import type { EngineTool, Turn } from './turn.ts'
import type { CompatibleProtocol } from '../../../../src/mexerica/compatible-provider-types.ts'

type Connection = { protocol: CompatibleProtocol; model: string; baseUrl: string }
type Stored = Connection & { key: string; revision: string }
type Session = { histories: Map<string, unknown[]>; tokens: number }
type Options = {
  root: string
  file: string
  identity: () => Identity | null
  keys: KeyStore
  tools?: readonly EngineTool[]
}

function valid(connection: unknown): connection is Stored {
  if (!connection || typeof connection !== 'object') return false
  const { baseUrl, protocol, key, model, revision } = connection as Partial<Stored>

  return (
    typeof revision === 'string' &&
    Boolean(revision) &&
    typeof baseUrl === 'string' &&
    (protocol === 'openai-chat' || protocol === 'anthropic-messages') &&
    typeof model === 'string' &&
    Boolean(model.trim()) &&
    typeof key === 'string' &&
    PROVIDER_KEY_PATTERN.test(key) &&
    compatibleBaseUrl(baseUrl) === baseUrl
  )
}

const unavailable = () => new Error('Connect a compatible provider to use Mexerica Engine.')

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
    const scope = scopeOf(this.options.identity())
    const profile = engineProfile(this.options.root, scope, id)
    const epoch = this.epoch
    const check = () => {
      if (epoch !== this.epoch || scopeOf(this.options.identity()) !== scope) throw unavailable()
      engineProfile(this.options.root, scope, id)
    }

    return { ...profile, check }
  }

  private resolve(id: string) {
    const profile = this.profile(id)
    const bytes = verifiedProgram(this.options.file)
    const check = () => {
      profile.check()
      verifiedProgram(this.options.file)
    }

    return { ...profile, check, bytes }
  }

  private async connection(account: string) {
    try {
      const raw = await this.options.keys.get(account)
      const stored: unknown = raw ? JSON.parse(raw) : null

      if (stored && valid(stored)) return stored
    } catch {
      // A locked or unreadable credential store has no fallback.
    }
    throw unavailable()
  }

  private async ready(id: string) {
    const profile = this.resolve(id)

    if (this.changing.has(profile.account)) throw unavailable()
    // Mark the session before the first await. A late store read must not undo a sign-out.
    const session = this.sessions.get(profile.account) ?? {
      histories: new Map<string, unknown[]>(),
      tokens: 0,
    }

    this.sessions.set(profile.account, session)
    const connection = await this.connection(profile.account)
    const check = () => {
      profile.check()
      if (this.sessions.get(profile.account) !== session) throw unavailable()
    }

    check()

    return { ...profile, check, connection, session }
  }

  async probe(id: string) {
    const { session, connection } = await this.ready(id)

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

  async connect(id: string, connection: Connection, key: string) {
    const { protocol, model, baseUrl } = connection
    const stored = {
      protocol,
      model,
      baseUrl: compatibleBaseUrl(baseUrl),
      key,
      revision: randomUUID(),
    }

    if (!valid(stored)) throw unavailable()
    await this.change(this.resolve(id), (account) =>
      this.options.keys.set(account, JSON.stringify(stored)),
    )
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

  async turn(id: string, turn: Turn) {
    const { account, home, bytes, connection, check, session } = await this.ready(id)

    if (this.active.has(account)) throw new Error('Mexerica Engine is busy.')
    const controller = new AbortController()
    const signal = turn.signal
      ? AbortSignal.any([controller.signal, turn.signal])
      : controller.signal
    const current = () => {
      signal.throwIfAborted()
      check()
    }
    const key = async () => {
      const saved = await this.connection(account)

      current()

      return saved.revision === connection.revision ? saved.key : null
    }
    const historyId = JSON.stringify([connection.revision, turn.conversation])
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
          tools: this.options.tools ?? [],
          history: histories.get(historyId),
          check: current,
        },
        turn,
        connection.baseUrl,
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
