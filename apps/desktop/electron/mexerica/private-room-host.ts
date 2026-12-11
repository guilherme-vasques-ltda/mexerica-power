// This computer's wiring of the private-room host (MEP-396, pilot), kept out of
// the tunnel's index.ts: the room key is the one the server keeps wrapped for
// this computer's vault device, and the agent is ACP over the loopback openab of
// the first running provider, as the server itself speaks it
// (apps/backend/src/lib/claude-code-preview/openab-acp-client.ts): one JSON frame
// per message, the reply is the agent_message_chunk text, and every permission
// request is cancelled, so the agent answers in text without touching anything.
import { LOCAL_AGENT_PROVIDERS } from '../../src/api/local-agent-providers.ts'

import { withBotStorage } from './bot-storage-device.ts'
import { PrivateRoomDeviceStream, withPrivateRoom } from './private-room-device.ts'
import { fetchRoomKey, privateAtlasRequest, thisPrivateDevice } from './private-room.ts'

import type { PrivateAgent } from './private-room-device.ts'
import type { LocalAgentProvider } from '../../src/api/local-agent-providers.ts'
import type { RunningRuntime } from '../main/local-runtime/openab-process.ts'
import type { LocalRuntimeTunnelStatus } from '../main/local-runtime/tunnel-protocol.ts'
import type { SocketEvent, SocketLike } from '../main/local-runtime/tunnel-streams.ts'

type Runtime = (provider: LocalAgentProvider) => RunningRuntime | null
type Running = { provider: LocalAgentProvider; socket: SocketLike }
type Frame = { id?: unknown; method?: unknown; params?: unknown; result?: unknown; error?: unknown }
type Waiting = {
  resolve: (result: Record<string, unknown>) => void
  reject: (error: Error) => void
}

const PRIVATE_PROMPT =
  'This is a private conversation. Answer in text only: do not use tools, files, commands or other systems.'

const record = (raw: unknown): Record<string, unknown> =>
  typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}

/** The status the tunnel announces: bot storage and private rooms, both read by this computer. */
export const withDeviceHosts = (status: () => LocalRuntimeTunnelStatus) =>
  withPrivateRoom(withBotStorage(status))

/** The tunnel's private-room stream, for tunnel-streams.ts. */
export function privateRoomStreams(runtime: Runtime) {
  return {
    connectPrivate: () =>
      new PrivateRoomDeviceStream(
        roomKeyForThisDevice,
        privateAgentFromSocket(() => openFirstRuntime(runtime)),
      ),
  }
}

async function roomKeyForThisDevice(room: string): Promise<Buffer | null> {
  const device = await thisPrivateDevice()

  if (!device) return null

  return fetchRoomKey(privateAtlasRequest, room, device).catch(() => null)
}

function openFirstRuntime(runtime: Runtime): Running | null {
  for (const provider of LOCAL_AGENT_PROVIDERS) {
    const running = runtime(provider)

    if (running) {
      const socket = new WebSocket(`ws://127.0.0.1:${String(running.port)}/acp`, [
        `openab.bearer.${running.authKey}`,
        'acp.v1',
      ])

      return { provider, socket }
    }
  }

  return null
}

/** The no-tools instruction, in the shape each runtime reads (openab-acp-session.ts sessionMeta). */
export function privateSessionMeta(provider: LocalAgentProvider): Record<string, unknown> {
  const policy = { 'dev.openab/permissionPolicy': 'relay' }

  if (provider === 'codex')
    return { ...policy, 'ai.nuphos/codex': { developerInstructions: PRIVATE_PROMPT } }

  return {
    ...policy,
    'ai.nuphos/session': { systemPrompt: PRIVATE_PROMPT },
    systemPrompt: { append: PRIVATE_PROMPT },
  }
}

/** One ACP session per packet: initialize, session/new, session/prompt; the reply is the agent's text. */
export function privateAgentFromSocket(open: () => Running | null): PrivateAgent {
  return async (text) => {
    const running = open()

    if (!running) throw new Error('no agent running')

    return new AcpTurn(running).ask(text)
  }
}

class AcpTurn {
  private readonly waiting = new Map<number, Waiting>()
  private readonly chunks: string[] = []
  private readonly running: Running
  private nextId = 1

  constructor(running: Running) {
    this.running = running
  }

  ask(text: string): Promise<string> {
    const { socket } = this.running

    return new Promise<string>((resolve, reject) => {
      let settled = false
      const done = (error: Error | null) => {
        if (settled) return
        settled = true
        socket.close()
        for (const call of this.waiting.values()) call.reject(new Error('agent closed'))
        if (error) reject(error)
        else resolve(this.chunks.join(''))
      }
      let started = false
      const start = () => {
        if (started) return
        started = true
        this.converse(text).then(
          () => done(null),
          (error: unknown) => done(error instanceof Error ? error : new Error('agent refused')),
        )
      }

      socket.addEventListener('message', (event) => this.onMessage(event))
      socket.addEventListener('close', () => done(new Error('agent closed')))
      socket.addEventListener('open', start)
      if (socket.readyState === 1) start()
    })
  }

  private async converse(text: string): Promise<void> {
    await this.call('initialize', {
      protocolVersion: 1,
      clientCapabilities: {},
      clientInfo: { name: 'mexerica-private-room', version: '1' },
    })
    const session = await this.call('session/new', {
      cwd: process.cwd(),
      mcpServers: [],
      _meta: privateSessionMeta(this.running.provider),
    })
    const sessionId = session.sessionId

    if (typeof sessionId !== 'string' || !sessionId) throw new Error('no session')
    await this.call('session/prompt', { sessionId, prompt: [{ type: 'text', text }] })
  }

  private call(method: string, params: unknown): Promise<Record<string, unknown>> {
    const id = this.nextId++

    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject })
      this.running.socket.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }))
    })
  }

  private onMessage(event: SocketEvent): void {
    if (typeof event.data !== 'string') return
    let frame: Frame

    try {
      frame = record(JSON.parse(event.data))
    } catch {
      return
    }
    if (frame.method === 'session/update') this.onUpdate(record(frame.params).update)
    else if (typeof frame.method === 'string' && frame.id !== undefined) this.refuse(frame)
    else if (typeof frame.id === 'number') this.settle(frame.id, frame)
  }

  private onUpdate(raw: unknown): void {
    const update = record(raw)
    const content = record(update.content)

    if (update.sessionUpdate === 'agent_message_chunk' && typeof content.text === 'string')
      this.chunks.push(content.text)
  }

  /** A permission request is cancelled; any other request from the agent is not served here. */
  private refuse(frame: Frame): void {
    const reply =
      frame.method === 'session/request_permission'
        ? { result: { outcome: { outcome: 'cancelled' } } }
        : { error: { code: -32601, message: 'Unavailable' } }

    this.running.socket.send(JSON.stringify({ jsonrpc: '2.0', id: frame.id, ...reply }))
  }

  private settle(id: number, frame: Frame): void {
    const call = this.waiting.get(id)

    if (!call) return
    this.waiting.delete(id)
    if (frame.error) call.reject(new Error('agent refused'))
    else call.resolve(record(frame.result))
  }
}
