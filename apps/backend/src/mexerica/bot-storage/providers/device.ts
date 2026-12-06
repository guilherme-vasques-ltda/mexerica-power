// The bot's files on its owner's computer (MEP-180 S11). The bytes travel the computer's tunnel in
// base64 pieces; their size and sha256 are counted here, never taken from the computer's word.
import { createHash } from 'node:crypto'

import { BotStorageError } from '../errors'
import { StorageSizeError } from '../provider'

import type { BotStorageProvider } from '../provider'

export type DeviceStorageSocket = {
  addEventListener(type: string, listener: (event: { data?: unknown }) => void): void
  send(data: string): void
  close(): void
  connect(): unknown
}
/** The computer a bot's files live on, and the team they were placed for. */
export type DevicePlace = { teamId: string; userId: string; deviceId: string }
export type OpenDeviceStorage = (place: DevicePlace) => DeviceStorageSocket

/** Raw bytes per message; base64 makes each one a third larger, far below the tunnel's limit. */
export const DEVICE_PIECE_BYTES = 192 * 1024
const WAIT_MS = 30_000

/** The computer is off, or did not answer: the file is still there, only out of reach. */
export const deviceUnavailable = () =>
  new BotStorageError(503, 'storage_unavailable', 'This file is not available right now')

type Message = Record<string, unknown>

/** One stream's messages in order; any silence past WAIT_MS or a close reads as unavailable. */
function channel(socket: DeviceStorageSocket, waitMs: number) {
  const inbox: string[] = []
  let ended = false
  let wake: (() => void) | undefined
  let opened = false
  const open = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(deviceUnavailable()), waitMs)

    socket.addEventListener('open', () => {
      opened = true
      clearTimeout(timer)
      resolve()
    })
    socket.addEventListener('close', () => {
      ended = true
      clearTimeout(timer)
      wake?.()
      if (!opened) reject(deviceUnavailable())
    })
  })

  socket.addEventListener('message', ({ data }) => {
    if (typeof data === 'string') inbox.push(data)
    wake?.()
  })

  async function next(): Promise<Message> {
    while (!inbox.length) {
      if (ended) throw deviceUnavailable()
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          wake = undefined
          reject(deviceUnavailable())
        }, waitMs)

        wake = () => {
          clearTimeout(timer)
          wake = undefined
          resolve()
        }
      })
    }
    try {
      const message = JSON.parse(inbox.shift()!) as unknown

      if (message && typeof message === 'object') return message as Message
    } catch {
      // A broken message is the same as no answer.
    }
    throw deviceUnavailable()
  }

  return {
    open,
    next,
    send: (message: Message) => socket.send(JSON.stringify(message)),
    close: () => socket.close(),
  }
}

export class DeviceStorageProvider implements BotStorageProvider {
  readonly kind = 'device'

  constructor(
    private readonly place: DevicePlace,
    private readonly openSocket: OpenDeviceStorage,
    private readonly maxBytes: number,
    private readonly waitMs = WAIT_MS,
    /** Checked before every stream: a no opens none and reads as unavailable. */
    private readonly allowed: () => Promise<boolean> = async () => true,
  ) {}

  async reachable() {
    if (!(await this.allowed().catch(() => false))) throw deviceUnavailable()
  }

  private async connect() {
    await this.reachable()
    const socket = this.openSocket(this.place)
    const stream = channel(socket, this.waitMs)

    try {
      await socket.connect()
      await stream.open
    } catch {
      stream.close()
      throw deviceUnavailable()
    }

    return stream
  }

  async write(key: string, body: ReadableStream<Uint8Array>, size: number, signal?: AbortSignal) {
    if (size > this.maxBytes) throw new StorageSizeError()
    const stream = await this.connect()
    const reader = body.getReader()
    const hash = createHash('sha256')
    let seen = 0

    try {
      stream.send({ op: 'write', key, size })
      for (;;) {
        if (signal?.aborted) throw deviceUnavailable()
        const { done, value } = await reader.read()

        if (done) break
        seen += value.byteLength
        if (seen > size) throw new StorageSizeError()
        hash.update(value)
        for (let at = 0; at < value.byteLength; at += DEVICE_PIECE_BYTES) {
          const piece = value.subarray(at, at + DEVICE_PIECE_BYTES)

          stream.send({ op: 'piece', data: Buffer.from(piece).toString('base64') })
        }
      }
      if (seen !== size) throw new StorageSizeError()
      stream.send({ op: 'end' })
      const answer = await stream.next()

      if (answer.ok !== true || answer.size !== size) throw deviceUnavailable()

      return { sha256: hash.digest('hex') }
    } catch (error) {
      await reader.cancel().catch(() => undefined)
      throw error instanceof StorageSizeError ? error : deviceUnavailable()
    } finally {
      stream.close()
    }
  }

  async read(key: string) {
    const stream = await this.connect()
    let size: number

    try {
      stream.send({ op: 'read', key, max: this.maxBytes })
      const head = await stream.next()

      if (head.error === 'missing') {
        stream.close()

        return null
      }
      if (
        typeof head.size !== 'number' ||
        !Number.isSafeInteger(head.size) ||
        head.size < 0 ||
        head.size > this.maxBytes
      )
        throw deviceUnavailable()
      size = head.size
    } catch {
      stream.close()
      throw deviceUnavailable()
    }
    let seen = 0
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const message = await stream.next()

          if (message.end === true) {
            if (seen !== size) throw deviceUnavailable()
            stream.close()
            controller.close()

            return
          }
          if (typeof message.data !== 'string') throw deviceUnavailable()
          const bytes = Buffer.from(message.data, 'base64')

          seen += bytes.byteLength
          if (seen > size) throw deviceUnavailable()
          controller.enqueue(new Uint8Array(bytes))
        } catch (error) {
          stream.close()
          controller.error(error)
        }
      },
      cancel() {
        stream.close()
      },
    })

    return { body, size }
  }

  async remove(key: string) {
    const stream = await this.connect()

    try {
      stream.send({ op: 'remove', key })
      const answer = await stream.next()

      if (answer.ok !== true && answer.error !== 'missing') throw deviceUnavailable()
    } catch {
      throw deviceUnavailable()
    } finally {
      stream.close()
    }
  }
}
