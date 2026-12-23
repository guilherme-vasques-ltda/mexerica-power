import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'

import { unavailable } from './bindings.ts'
import { ChatModelIncompatible } from './chat-model.ts'
import {
  control,
  idleNativeSession,
  prepare,
  prompt,
  snapshot,
  startSession,
} from './chat-session.ts'
import { fields } from './chat-tools.ts'
import { chatContext, toollessTurnMeta } from './chat-turn.ts'

import type { Session } from './chat-session.ts'
import type { Runtime } from './chat-turn.ts'
import type { EngineHost } from './host.ts'
import type { TunnelPurpose } from '../../local-runtime/tunnel-protocol.ts'
import type { SocketLike } from '../../local-runtime/tunnel-streams.ts'

type Fields = Record<string, unknown>
type Sessions = Map<string, Session>

const initialize = {
  protocolVersion: 1,
  agentCapabilities: {
    _meta: {
      'dev.openab/permissionRelay': true,
      'dev.openab/sessionAuthority': 2,
      'dev.openab/credentialRefresh': true,
      [toollessTurnMeta]: 1,
    },
  },
}

function config(runtime: Runtime, model = runtime.model) {
  return {
    configOptions: [
      {
        id: 'model',
        name: 'Model',
        category: 'model',
        type: 'select',
        currentValue: model,
        options: runtime.readModels().visible.map((value) => ({ value, name: value })),
      },
    ],
  }
}

type Client = {
  host: EngineHost
  runtime: Runtime
  instanceId: string
  sessions: Sessions
  purpose: TunnelPurpose
}

class EngineSocket extends EventEmitter implements SocketLike {
  readyState = 0
  private client?: Client
  private initialized = false
  private readonly owner = Symbol('connection')

  open(client: Client) {
    if (this.readyState !== 0) return
    this.client = client
    this.readyState = 1
    this.emit('open', {})
  }

  addEventListener(type: string, listener: (event: { data?: unknown; code?: number }) => void) {
    this.on(type, listener)
  }

  close() {
    if (this.readyState === 3) return
    this.readyState = 3
    for (const session of this.client?.sessions.values() ?? []) {
      if (session.owner === this.owner) {
        session.owner = undefined
        session.active?.cancel()
        session.early?.cancel()
        this.client?.runtime.cancelSummary(session.id)
      }
    }
    this.client = undefined
    this.emit('close', {})
    this.removeAllListeners()
  }

  private sendFrame(frame: Fields) {
    if (this.readyState !== 1) return
    this.emit('message', { data: JSON.stringify({ jsonrpc: '2.0', ...frame }) })
  }

  send(data: string) {
    let id: number | undefined

    try {
      if (!this.client || data.length > 4_000_000) throw unavailable()
      const frame = fields(JSON.parse(data))
      const { method } = frame

      if (frame.jsonrpc !== '2.0' || typeof method !== 'string') throw unavailable()
      if (typeof frame.id === 'number' && Number.isSafeInteger(frame.id)) id = frame.id
      else if (method !== 'session/cancel' || frame.id !== undefined) throw unavailable()
      this.client.runtime.check()
      const result = Promise.resolve(
        this.dispatch(this.client, method, fields(frame.params ?? {}), id),
      )

      if (id !== undefined)
        void result.then(
          (value) => this.sendFrame({ id, result: value }),
          (error: unknown) => this.refuse(id, error),
        )
      else void result.catch(() => this.close())
    } catch (error) {
      this.refuse(id, error)
    }
  }

  private refuse(id?: number, error?: unknown) {
    this.sendFrame({
      id: id ?? null,
      error: {
        code: -32003,
        message: error instanceof ChatModelIncompatible ? error.message : 'The AI is unavailable.',
      },
    })
  }

  private dispatch(client: Client, method: string, params: Fields, requestId?: number) {
    const { runtime, sessions } = client

    if (!this.initialized && method === 'initialize' && params.protocolVersion === 1) {
      this.initialized = true

      return initialize
    }
    if (!this.initialized) throw unavailable()
    if (method === '_openab/runtime/state')
      return { sessions: [...sessions.values()].map(snapshot) }
    if (method === '_openab/agent/config_options') return config(runtime)
    const id = method === 'session/new' ? `sess_engine_${randomUUID()}` : params.sessionId

    if (typeof id !== 'string') throw unavailable()

    return this.sessionRequest(client, { id, method, params, requestId })
  }

  private sessionRequest(
    client: Client,
    {
      id,
      method,
      params,
      requestId,
    }: { id: string; method: string; params: Fields; requestId?: number },
  ) {
    const { runtime, sessions, purpose } = client
    const session = sessions.get(id)

    if (method === '_openab/session/state') {
      if (session) return snapshot(session)

      return { ...snapshot(startSession(id, '')), state: 'dormant', phase: 'dormant' }
    }
    if (method === 'session/cancel') {
      if (purpose === 'control' || session?.owner === this.owner) {
        session?.active?.cancel()
        runtime.cancelSummary(id)
      }

      return {}
    }
    if (method === '_openab/session/config_options') return config(runtime, session?.model)
    if (method === 'session/set_config_option') {
      if (
        session?.active ||
        (session && purpose !== 'control' && session.owner !== this.owner) ||
        params.configId !== 'model' ||
        typeof params.value !== 'string'
      )
        throw unavailable()
      runtime.checkChatModel(params.value)
      if (!session || !runtime.readModels().visible.includes(params.value)) throw unavailable()
      if (session.model !== params.value) runtime.cancelSummary(id)
      session.model = params.value

      return config(runtime, session.model)
    }
    if (purpose === 'control') return control(method, session, params)
    if (method === 'session/new' || method === 'session/resume')
      return this.attach(client, id, fields(params._meta), method === 'session/new')
    if (session?.owner !== this.owner) throw unavailable()

    return this.command(client, session, { method, params, requestId })
  }

  private command(
    client: Client,
    session: Session,
    { method, params, requestId }: { method: string; params: Fields; requestId?: number },
  ) {
    if (method === 'session/close') {
      session.active?.cancel()
      session.early?.cancel()
      client.sessions.delete(session.id)
      client.runtime.discard(session.id)

      return {}
    }
    if (method !== 'session/prompt' || requestId === undefined) throw unavailable()

    return prompt({
      ...client,
      session,
      requestId,
      params,
      notify: (name, body) => this.sendFrame({ method: name, params: body }),
    })
  }

  private attach(
    { host, instanceId, runtime, sessions }: Client,
    id: string,
    meta: Fields,
    fresh: boolean,
  ) {
    if (!/^sess_engine_[0-9a-f-]{36}$/u.test(id)) throw unavailable()
    const { available } = runtime.readModels()
    const { scope, model, toolless } = chatContext(meta, runtime.model, available)
    const existing = sessions.get(id)
    const session = existing ?? startSession(id, scope)

    if (session.scope !== scope || session.active) throw unavailable()
    if (toolless ? existing || !fresh : session.toolless) throw unavailable()
    if (!existing) {
      if (fresh) runtime.discard(id)
      else runtime.restore(id, scope)
      session.model = model
      session.toolless = toolless
    }
    sessions.set(id, session)
    session.owner = this.owner
    if (toolless) prepare(host, instanceId, runtime, session, meta)

    return fresh ? { sessionId: id } : { _meta: { 'dev.openab/sessionAlive': runtime.alive(id) } }
  }
}

/** ACP transport and control share state, never an executable path or an ambient credential. */
export function engineTransport(host: EngineHost) {
  const instances = new Map<string, Sessions>()
  const sockets = new Set<EngineSocket>()

  return {
    async nativeTestTarget(
      instanceId: string,
      team: string,
      chat: string,
      model: string,
      allowActive = false,
    ) {
      const runtime = await host.runtime(instanceId)
      const binding = JSON.stringify([instanceId, runtime.revision])
      const sessions = instances.get(binding)
      const target =
        sessions && idleNativeSession(sessions, JSON.stringify([team, chat]), model, allowActive)

      if (!target) return

      return {
        ...target,
        bindingRevision: runtime.revision,
        check() {
          runtime.check()
          if (instances.get(binding) !== sessions) throw unavailable()
          target.check()
        },
      }
    },
    open(purpose: TunnelPurpose, instanceId: string): SocketLike | null {
      if (typeof instanceId !== 'string' || !instanceId.startsWith('engine-')) return null
      const socket = new EngineSocket()

      sockets.add(socket)
      socket.once('close', () => sockets.delete(socket))
      void host
        .runtime(instanceId)
        .then((runtime) => {
          if (socket.readyState !== 0) return
          runtime.check()
          const key = JSON.stringify([instanceId, runtime.revision])
          const sessions = instances.get(key) ?? new Map<string, Session>()

          instances.set(key, sessions)
          socket.open({ host, purpose, instanceId, runtime, sessions })
        })
        .catch(() => socket.close())

      return socket
    },
    close() {
      for (const socket of sockets) socket.close()
      instances.clear()
    },
  }
}
