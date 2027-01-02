// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
//
// The WhatsApp bridge on this computer (MEP-397): the GPL-3.0 component is downloaded
// separately on first use and verified (whatsapp-bridge-component.ts) — never imported here,
// never shipped in this app — and this stream pipes the server's tunnel frames to its stdin
// and its stdout back. The session directory and its sealing key stay on this computer; the
// key is derived from the machine key, so nothing secret crosses the tunnel and a copied
// folder does not open on another machine.
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

import { readMachineKey } from '../main/device-identity-core.ts'
import {
  whatsappBridgeRoot,
  whatsappBridgeStore,
  whatsappComponentDir,
} from './whatsapp-bridge-component.ts'

import type { SocketEvent, SocketLike } from '../main/local-runtime/tunnel-client.ts'
import type { ComponentStore } from './plugin-components.ts'

const OPEN = 1
const CLOSED = 3

export { whatsappBridgeRoot }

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

/** The host key file exists but this computer cannot open it; nothing was replaced. */
export class HostKeyError extends Error {}

/**
 * The sealing key of the session store on this computer: the machine key hashed with a fixed
 * label, so it is stable per computer and never stored. Falls back to a generated key kept in
 * a 0600 file when the machine offers none, and to the OS safe storage when it is available.
 * An existing file that cannot be opened is an error, never a silent replacement: the
 * sessions sealed with it would stop opening, so the person is told to remove the file and
 * pair WhatsApp again.
 */
export function whatsappHostKey(machineKey?: string | null, root = whatsappBridgeRoot()): Buffer {
  if (machineKey)
    return createHash('sha256').update(`mexerica-whatsapp-host\n${machineKey}`).digest()

  const file = path.join(root, 'host-key.bin')
  let stored: Buffer

  try {
    stored = readFileSync(file)
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code !== 'ENOENT') {
      throw new HostKeyError(
        'the WhatsApp host key cannot be read; nothing was replaced — remove host-key.bin to pair WhatsApp again',
      )
    }
    mkdirSync(root, { mode: 0o700, recursive: true })
    const key = randomBytes(32)
    const sealed = encryptSafe(key.toString('hex'))

    writeFileSync(file, sealed ?? key, { mode: 0o600 })

    return key
  }
  if (stored.length === 32) return stored
  const opened = decryptSafe(stored)

  if (opened) return opened

  throw new HostKeyError(
    'the WhatsApp host key cannot be opened on this computer; nothing was replaced — remove host-key.bin to pair WhatsApp again',
  )
}

type Listener = (event: SocketEvent) => void

/** One tunnel stream to the bridge child: server frames in on stdin, bridge frames out. */
export class WhatsappBridgeStream implements SocketLike {
  readyState = 0
  readonly #resolve: () => Promise<string>
  readonly #dir: string
  readonly #hostKey: Buffer | undefined
  readonly #listeners = new Map<string, Set<Listener>>()
  #child?: ReturnType<typeof spawn>
  #closed = false

  constructor(
    resolveProgram: () => Promise<string>,
    dir = path.join(whatsappBridgeRoot(), 'sessions'),
    hostKey?: Buffer,
  ) {
    this.#resolve = resolveProgram
    this.#dir = dir
    this.#hostKey = hostKey
    queueMicrotask(() => void this.start())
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

  private async start() {
    if (this.#closed) return
    let program: string
    let hostKey: Buffer

    try {
      hostKey = this.#hostKey ?? whatsappHostKey(readMachineKey())
      program = await this.#resolve()
    } catch (error) {
      // Nothing runs unverified, and an unopenable key is said out loud, not replaced.
      console.warn(
        `[whatsapp-bridge] ${error instanceof Error ? error.message : 'component unavailable'}`,
      )
      this.close()

      return
    }
    if (this.#closed) return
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

/**
 * The tunnel's `whatsapp` stream, run by the bridge component installed on this computer
 * (whatsapp-bridge-component.ts); nothing GPL ships in the app. On the Desktop the person
 * installs it from Plugins, so a stream without it closes. The CLI host, which has no screen,
 * installs and updates it itself (`program`, whatsapp-cli-update.ts).
 */
export function whatsappBridgeStreams(
  sessionsDir?: string,
  componentDir?: string,
  program: (store: ComponentStore) => Promise<string> = async (store) => store.entry(),
) {
  const store = () => whatsappBridgeStore(componentDir ?? whatsappComponentDir())

  return {
    connectWhatsapp: () => new WhatsappBridgeStream(async () => program(store()), sessionsDir),
  }
}
