// A bot's files kept on this computer (MEP-180 S11), reached by the server over the device tunnel.
// Every file sits at ~/.mexerica/storage/<bot space>/<file>, named from ids alone; nothing the
// server sends becomes a path, no link is followed and nothing outside that folder is touched.
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, rename, rmdir, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

import type { SocketEvent, SocketLike } from '../main/local-runtime/tunnel-client.ts'
import type { LocalRuntimeTunnelStatus } from '../main/local-runtime/tunnel-protocol.ts'
import type { FileHandle } from 'node:fs/promises'

const ID = '[A-Za-z0-9_-]{1,128}'
const KEY = new RegExp(`^mexerica/v1/${ID}/(?:bot|document)/(${ID})/(${ID})$`, 'u')
/** Raw bytes per message, as the server sends them. */
const PIECE = 192 * 1024
/** A message larger than one base64 piece and its envelope is not one of ours. */
const MAX_MESSAGE = 300 * 1024
// Windows has no such flag; there the lstat before opening is what keeps links out.
const NO_FOLLOW = (constants as { O_NOFOLLOW?: number }).O_NOFOLLOW ?? 0

export const botStorageRoot = (home = homedir()) => path.join(home, '.mexerica-teste', 'storage')

/** Announces the stream, so the server only ever places files on a computer that has it. */
export const withBotStorage =
  (status: () => LocalRuntimeTunnelStatus) => (): LocalRuntimeTunnelStatus => ({
    ...status(),
    botStorageDevice: true,
    botStorageDocuments: true,
  })

type Request = { op?: unknown; key?: unknown; size?: unknown; max?: unknown; data?: unknown }
type Writing = { handle: FileHandle; temp: string; final: string; size: number; seen: number }

class Refused extends Error {}

const ignore = () => null

/** Only a file that is not there reads as missing; any other failure stays an error. */
const absent = (error: unknown) => {
  if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT') return null
  throw error
}

/** A real folder, made if missing; a link or anything else in its place is refused. */
async function folder(dir: string) {
  const found = await lstat(dir).catch(absent)

  if (!found) await mkdir(dir, { mode: 0o700 })
  else if (found.isSymbolicLink() || !found.isDirectory()) throw new Refused()
}

/** The file's place for a key the server sent, checked folder by folder from the home folder. */
async function placeOf(root: string, key: unknown) {
  const match = typeof key === 'string' ? KEY.exec(key) : null

  if (!match) throw new Refused()
  await folder(path.dirname(root))
  await folder(root)
  const space = path.join(root, match[1])

  await folder(space)

  return { space, file: path.join(space, match[2]) }
}

/** One request from the server: write, read or remove one file. */
export class BotStorageDeviceStream implements SocketLike {
  readyState = 0
  private readonly listeners = new Map<string, Set<(event: SocketEvent) => void>>()
  private work: Promise<void> = Promise.resolve()
  private writing?: Writing
  private started = false
  private readonly root: string

  constructor(root = botStorageRoot()) {
    this.root = root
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
    if (input.length > MAX_MESSAGE) return this.close()
    let request: Request

    try {
      request = JSON.parse(input) as Request
      if (!request || typeof request !== 'object') return this.close()
    } catch {
      return this.close()
    }
    this.work = this.work
      .then(() => this.handle(request))
      .catch(async () => {
        await this.discard()
        this.close()
      })
  }

  close(): void {
    if (this.readyState === 3) return
    this.readyState = 3
    void this.discard()
    this.emit('close', { code: 1000 })
    this.listeners.clear()
  }

  /** A write that did not reach its end leaves nothing behind. */
  private async discard() {
    const writing = this.writing

    this.writing = undefined
    if (!writing) return
    await writing.handle.close().catch(ignore)
    await unlink(writing.temp).catch(ignore)
  }

  private answer(message: Record<string, unknown>) {
    if (this.readyState === 1) this.emit('message', { data: JSON.stringify(message) })
  }

  private async handle(request: Request) {
    if (this.readyState !== 1) return
    if (request.op === 'piece' || request.op === 'end') return this.continueWrite(request)
    if (this.started) throw new Refused()
    this.started = true
    if (request.op === 'write') return this.startWrite(request)
    if (request.op === 'read') return this.read(request)
    if (request.op === 'remove') return this.remove(request)
    throw new Refused()
  }

  private async startWrite(request: Request) {
    const size = request.size

    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) throw new Refused()
    const { file } = await placeOf(this.root, request.key)
    const temp = `${file}.${randomUUID()}.part`
    // Made new, never opened through something already there.
    const handle = await open(temp, 'wx', 0o600)

    this.writing = { handle, temp, final: file, size, seen: 0 }
  }

  private async continueWrite(request: Request) {
    const writing = this.writing

    if (!writing) throw new Refused()
    if (request.op === 'piece') {
      if (typeof request.data !== 'string') throw new Refused()
      const bytes = Buffer.from(request.data, 'base64')

      writing.seen += bytes.byteLength
      if (bytes.byteLength > PIECE || writing.seen > writing.size) throw new Refused()
      await writing.handle.write(bytes)

      return
    }
    if (writing.seen !== writing.size) throw new Refused()
    await writing.handle.sync()
    await writing.handle.close()
    this.writing = undefined
    await rename(writing.temp, writing.final).catch(async (error: unknown) => {
      await unlink(writing.temp).catch(ignore)
      throw error
    })
    this.answer({ ok: true, size: writing.seen })
    this.close()
  }

  private async read(request: Request) {
    const max = request.max

    if (typeof max !== 'number' || !Number.isSafeInteger(max) || max < 0) throw new Refused()
    const { file } = await placeOf(this.root, request.key)
    const found = await lstat(file).catch(absent)

    if (!found) {
      this.answer({ error: 'missing' })

      return this.close()
    }
    if (found.isSymbolicLink() || !found.isFile()) throw new Refused()
    const handle = await open(file, constants.O_RDONLY | NO_FOLLOW)

    try {
      const { size } = await handle.stat()

      if (size > max) throw new Refused()
      this.answer({ size })
      const buffer = Buffer.alloc(PIECE)

      for (let at = 0; at < size && this.readyState === 1;) {
        const { bytesRead } = await handle.read(buffer, 0, Math.min(PIECE, size - at), at)

        if (!bytesRead) throw new Refused()
        at += bytesRead
        this.answer({ data: buffer.subarray(0, bytesRead).toString('base64') })
      }
      this.answer({ end: true })
    } finally {
      await handle.close()
    }
    this.close()
  }

  private async remove(request: Request) {
    const { space, file } = await placeOf(this.root, request.key)
    const found = await lstat(file).catch(absent)

    if (found && (found.isSymbolicLink() || !found.isFile())) throw new Refused()
    if (found) await unlink(file)
    await rmdir(space).catch(ignore)
    this.answer(found ? { ok: true } : { error: 'missing' })
    this.close()
  }

  private emit(type: string, event: SocketEvent): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }
}
