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
  private readonly histories = new Map<string, Map<string, unknown[]>>()
  private readonly usage = new Map<string, number>()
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

  private resolve(id: string) {
    const scope = scopeOf(this.options.identity())
    const profile = engineProfile(this.options.root, scope, id)
    const bytes = verifiedProgram(this.options.file)
    const epoch = this.epoch
    const check = () => {
      if (epoch !== this.epoch || scopeOf(this.options.identity()) !== scope) throw unavailable()
      engineProfile(this.options.root, scope, id)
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
    const connection = await this.connection(profile.account)

    profile.check()
    if (this.changing.has(profile.account)) throw unavailable()

    return { ...profile, connection }
  }

  async probe(id: string) {
    const { account, connection } = await this.ready(id)

    return {
      provider: engineProvider,
      version: engineVersion,
      origin: 'embedded' as const,
      models: [connection.model],
      tokens: this.usage.get(account) ?? 0,
    }
  }

  private forget(account: string) {
    this.active.get(account)?.abort()
    this.histories.delete(account)
    this.usage.delete(account)
  }

  private async change(id: string, operation: (account: string) => Promise<unknown>) {
    const { account, check, folder } = this.resolve(id)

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
    await this.change(id, (account) => this.options.keys.set(account, JSON.stringify(stored)))
  }

  async signOut(id: string) {
    await this.change(id, (account) => this.options.keys.delete(account))
  }

  async remove(id: string) {
    const folder = await this.change(id, (account) => this.options.keys.delete(account))

    rmSync(folder, { recursive: true })
  }

  async restart(id: string) {
    const { account } = this.resolve(id)

    this.active.get(account)?.abort()

    return this.probe(id)
  }

  async turn(id: string, turn: Turn) {
    const { account, home, bytes, connection, check } = await this.ready(id)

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
    const histories = this.histories.get(account) ?? new Map<string, unknown[]>()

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
      this.histories.set(account, histories)
      this.usage.set(account, (this.usage.get(account) ?? 0) + reply.tokens)
    } finally {
      this.active.delete(account)
      controller.abort()
    }
  }

  close() {
    this.epoch++
    for (const controller of this.active.values()) controller.abort()
    this.histories.clear()
    this.usage.clear()
  }
}
