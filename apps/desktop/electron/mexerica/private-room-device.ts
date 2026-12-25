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
import { LocalStream } from '../main/local-runtime/local-stream.ts'
import { seal } from '../vault/crypto.ts'

import { HOST_NOT_WIRED, MAX_FRAME, openMessage, validRoom } from './private-room.ts'

import type { LocalRuntimeTunnelStatus } from '../main/local-runtime/tunnel-protocol.ts'

export type PrivateAgent = (text: string, room: string) => Promise<string>
export type PrivateKeySource = (room: string) => Promise<Buffer | null>

export { HOST_NOT_WIRED }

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
export class PrivateRoomDeviceStream extends LocalStream {
  private work: Promise<void> = Promise.resolve()
  private readonly agent: PrivateAgent
  private readonly roomKey: PrivateKeySource
  private answered = false

  constructor(roomKey: PrivateKeySource, agent: PrivateAgent) {
    super()
    this.roomKey = roomKey
    this.agent = agent
  }

  send(input: string): void {
    if (this.readyState !== 1) return
    if (input.length > MAX_FRAME) return this.close()

    let frame: Frame

    try {
      const parsed: unknown = JSON.parse(input)

      if (typeof parsed !== 'object' || parsed === null) return this.close()
      frame = parsed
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

  private answer(message: Record<string, unknown>) {
    if (this.readyState === 1) this.emit('message', { data: JSON.stringify(message) })
  }

  private replySealed(key: Buffer, room: string, text: string) {
    this.answer({ t: 'private', room, packet: seal(key, room, Buffer.from(text, 'utf-8')) })
  }

  private async handle(frame: Frame) {
    if (!validRoom(frame.room) || typeof frame.packet !== 'string') throw new Refused()
    const room = frame.room
    const key = await this.roomKey(room).catch(() => null)

    // No key for this room on this device: silence, the packet is not for us.
    if (key?.length !== 32) return

    let text: string

    try {
      text = openMessage(key, room, frame.packet)
    } catch {
      return
    }

    let reply: string

    try {
      reply = await askAgent(this.agent, text, room)
    } catch {
      reply = HOST_NOT_WIRED
    }

    this.replySealed(key, room, reply.slice(0, 60 * 1024))
  }
}
