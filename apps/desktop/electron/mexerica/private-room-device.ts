// The bot computer as a reader of private rooms (MEP-396, pilot), reached by
// the server over the device tunnel, in the shape of bot-storage-device.ts.
// Every packet the server forwards here is the sealed packet the person sent:
// this computer opens it with the room key wrapped for its vault device,
// hands the text to the local agent and seals the reply back. No text is
// logged, kept or written to disk; a packet that does not open, or another
// room's packet, gets no answer at all.
//
// The agent and the room key are handed in by private-room-host.ts.
// When no agent is handed in (or it fails), the reply is a sealed error
// packet the person reads as text: "host privado ainda não ligado ao agente".
import { seal } from '../vault/crypto.ts'

import { MAX_FRAME, openMessage, roomName, validRoom } from './private-room.ts'

import type { SocketEvent, SocketLike } from '../main/local-runtime/tunnel-streams.ts'
import type { LocalRuntimeTunnelStatus } from '../main/local-runtime/tunnel-protocol.ts'

export type PrivateAgent = (text: string, room: string) => Promise<string>
export type PrivateKeySource = (room: string) => Promise<Buffer | null>

export const HOST_NOT_WIRED = 'host privado ainda não ligado ao agente'

/** Announces the stream, so the server only places private packets on a computer that has it. */
export const withPrivateRoom =
  (status: () => LocalRuntimeTunnelStatus) => (): LocalRuntimeTunnelStatus => ({
    ...status(),
    privateRoomHost: true,
  })

const AGENT_TIMEOUT_MS = 300_000

type Frame = { t?: unknown; room?: unknown; packet?: unknown }

class Refused extends Error {}

const ignore = () => null

async function askAgent(agent: PrivateAgent, text: string, room: string): Promise<string> {
  const timer = { value: undefined as ReturnType<typeof setTimeout> | undefined }
  const timeout = new Promise<never>((_resolve, reject) => {
    timer.value = setTimeout(() => reject(new Refused()), AGENT_TIMEOUT_MS)
  })

  try {
    return await Promise.race([agent(text, room), timeout])
  } finally {
    if (timer.value) clearTimeout(timer.value)
  }
}

/** One private packet per stream. */
export class PrivateRoomDeviceStream implements SocketLike {
  readyState = 0
  private readonly listeners = new Map<string, Set<(event: SocketEvent) => void>>()
  private work: Promise<void> = Promise.resolve()
  private readonly agent?: PrivateAgent
  private readonly roomKey: PrivateKeySource
  private answered = false

  constructor(roomKey: PrivateKeySource, agent?: PrivateAgent) {
    this.roomKey = roomKey
    this.agent = agent
    queueMicrotask(() => {
      if (this.readyState !== 0) return
      this.readyState = 1
      this.emit('open', {})
    })
  }

  addEventListener(type: string, listener: (event: SocketEvent) => void): void {
    const set = this.listeners.get(type) ?? new Set()

    set.add(listener)
    this.listeners.set(type, set)
  }

  send(input: string): void {
    if (this.readyState !== 1) return
    if (input.length > MAX_FRAME) return this.close()

    let frame: Frame

    try {
      const parsed: unknown = JSON.parse(input)

      if (typeof parsed !== 'object' || parsed === null) return this.close()
      frame = parsed as Frame
    } catch {
      return this.close()
    }

    if (frame.t === 'private-hello') {
      this.answer({ t: 'private-hello', privateRoomHost: true })

      return
    }
    if (frame.t !== 'private' || this.answered) return this.close()

    this.answered = true
    this.work = this.work
      .then(() => this.handle(frame))
      .catch(ignore)
      .then(() => this.close())
  }

  close(): void {
    if (this.readyState === 3) return
    this.readyState = 3
    this.emit('close', { code: 1000 })
    this.listeners.clear()
  }

  private answer(message: Record<string, unknown>) {
    if (this.readyState === 1) this.emit('message', { data: JSON.stringify(message) })
  }

  private replySealed(key: Buffer, room: string, role: 'assistant', text: string) {
    this.answer({
      t: 'private',
      room,
      packet: seal(key, roomName(room), Buffer.from(JSON.stringify({ role, text }))),
    })
  }

  private async handle(frame: Frame) {
    if (!validRoom(frame.room) || typeof frame.packet !== 'string') throw new Refused()
    const room = frame.room
    const key = await this.roomKey(room).catch(() => null)

    // No key for this room on this device: silence, the packet is not for us.
    if (!key || key.length !== 32) return

    let text: string

    try {
      text = openMessage(key, room, frame.packet).text
    } catch {
      return
    }

    let reply = HOST_NOT_WIRED

    if (this.agent) {
      try {
        reply = await askAgent(this.agent, text, room)
      } catch {
        reply = HOST_NOT_WIRED
      }
    }

    this.replySealed(key, room, 'assistant', reply.slice(0, 60 * 1024))
  }

  private emit(type: string, event: SocketEvent): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }
}
