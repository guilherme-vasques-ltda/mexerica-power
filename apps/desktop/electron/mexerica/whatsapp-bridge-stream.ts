// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
//
// The WhatsApp bridge on this computer (MEP-397): the GPL-3.0 component runs as its own
// program beside this app — never imported here — and this stream pipes the server's tunnel
// frames to its stdin and its stdout back. The session directory and its sealing key stay on
// this computer; the key is derived from the machine key, so nothing secret crosses the tunnel
// and a copied folder does not open on another machine.
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { createRequire } from 'node:module'
import path from 'node:path'

import { availableRuntimeProgram } from './cli-host-paths.ts'

import type { SocketEvent, SocketLike } from '../main/local-runtime/tunnel-client.ts'

const OPEN = 1
const CLOSED = 3

export const whatsappBridgeRoot = (home = homedir()) =>
  path.join(home, '.mexerica', 'whatsapp-bridge')

/** Electron's safe storage when this process has it (Desktop); the CLI host has none. */
function safeStorageModule(): {
  encryptString(value: string): Buffer
  decryptString(value: Buffer): string
  isEncryptionAvailable(): boolean
} | null {
  try {
    const electron = createRequire(import.meta.url)('electron') as
      | {
          safeStorage?: {
            encryptString(value: string): Buffer
            decryptString(value: Buffer): string
            isEncryptionAvailable(): boolean
          }
        }
      | undefined

    return electron?.safeStorage?.isEncryptionAvailable() ? electron.safeStorage : null
  } catch {
    return null
  }
}

function encryptSafe(value: string): Buffer | null {
  const storage = safeStorageModule()

  return storage ? storage.encryptString(value) : null
}

function decryptSafe(value: Buffer): Buffer | null {
  const storage = safeStorageModule()

  if (!storage) return null
  try {
    const opened = Buffer.from(storage.decryptString(value), 'hex')

    return opened.length === 32 ? opened : null
  } catch {
    return null
  }
}

/**
 * The sealing key of the session store on this computer: the machine key hashed with a fixed
 * label, so it is stable per computer and never stored. Falls back to a generated key kept in
 * a 0600 file when the machine offers none, and to the OS safe storage when it is available.
 */
export function whatsappHostKey(machineKey?: string | null): Buffer {
  if (machineKey)
    return createHash('sha256').update(`mexerica-whatsapp-host\n${machineKey}`).digest()

  const dir = whatsappBridgeRoot()
  const file = path.join(dir, 'host-key.bin')

  try {
    const stored = readFileSync(file)

    if (stored.length === 32) return stored
    const opened = decryptSafe(stored)

    if (opened) return opened
  } catch {
    // Generated below.
  }
  mkdirSync(dir, { mode: 0o700, recursive: true })
  const key = randomBytes(32)

  const sealed = encryptSafe(key.toString('hex'))

  writeFileSync(file, sealed ?? key, { mode: 0o600 })

  return key
}

type Listener = (event: SocketEvent) => void

/** One tunnel stream to the bridge child: server frames in on stdin, bridge frames out. */
export class WhatsappBridgeStream implements SocketLike {
  readyState = 0
  readonly #program: string | undefined
  readonly #dir: string
  readonly #listeners = new Map<string, Set<Listener>>()
  #child?: ReturnType<typeof spawn>
  #closed = false

  constructor(
    program: string | undefined,
    dir = path.join(whatsappBridgeRoot(), 'sessions'),
    hostKey?: Buffer,
  ) {
    this.#program = program
    this.#dir = dir
    queueMicrotask(() => this.start(hostKey ?? whatsappHostKey()))
  }

  addEventListener(type: string, listener: (event: SocketEvent) => void): void {
    const set = this.#listeners.get(type) ?? new Set()

    set.add(listener)
    this.#listeners.set(type, set)
  }

  send(data: string): void {
    const stdin = this.#child?.stdin

    if (this.#closed || !stdin?.writable) return
    stdin.write(data)
  }

  close(): void {
    if (this.#closed) return
    this.#closed = true
    this.readyState = CLOSED
    this.#child?.kill()
    this.#child = undefined
    this.emit('close', { code: 1000 })
    this.#listeners.clear()
  }

  private emit(type: string, event: SocketEvent) {
    for (const listener of this.#listeners.get(type) ?? []) listener(event)
  }

  private start(hostKey: Buffer) {
    if (this.#closed) return
    const program = this.#program && existsSync(this.#program) ? this.#program : undefined

    if (!program) {
      this.close()

      return
    }
    mkdirSync(this.#dir, { mode: 0o700, recursive: true })
    const child = spawn(process.execPath, [program], {
      // Only what the bridge needs: no session token or key of this app reaches it.
      env: {
        ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
        ...(process.env.HTTPS_PROXY ? { HTTPS_PROXY: process.env.HTTPS_PROXY } : {}),
        ELECTRON_RUN_AS_NODE: '1',
        MEXERICA_WHATSAPP_HOST_DIR: this.#dir,
        MEXERICA_WHATSAPP_HOST_KEY: hostKey.toString('hex'),
      },
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
    })

    this.#child = child
    this.readyState = OPEN
    this.emit('open', {})
    child.stdout.on('data', (chunk: Buffer) => {
      if (!this.#closed) this.emit('message', { data: chunk.toString('utf8') })
    })
    child.stdin.on('error', () => this.close())
    child.on('error', () => this.close())
    child.on('close', () => {
      if (!this.#closed) this.close()
    })
  }
}

/** The bridge entry staged in the bundle, when this build carries it. */
export function whatsappBridgeProgram(bundleRoot: string): string | undefined {
  return availableRuntimeProgram(bundleRoot, 'whatsapp-bridge/host.mjs')
}

/** The tunnel's `whatsapp` stream, only in a build that staged the bridge; `dir` keeps sessions. */
export function whatsappBridgeStreams(bundleRoot: string, dir?: string) {
  const program = whatsappBridgeProgram(bundleRoot)

  return program ? { connectWhatsapp: () => new WhatsappBridgeStream(program, dir) } : {}
}
