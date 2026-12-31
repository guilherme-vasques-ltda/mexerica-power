// wacli as a tool the person installs on this computer and runs by hand (MEP-1945): the official
// release of openclaw/wacli (MIT), pinned here by the checksums of its archive and of the program
// inside it. It is not the Bot's WhatsApp: nothing here pairs, runs or connects it, and its
// session and messages (its own store) are never read, moved or deleted. `mexerica wacli`
// (apps/cli/src/mexerica/wacli.rs) keeps the same folder and pins on a computer without this app.
import { execFile } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

import { ComponentError, download, newerVersion, SEMVER } from './plugin-component-release.ts'

import type { ComponentDeps } from './plugin-component-release.ts'

export const WACLI_VERSION = '0.31.0'
/** The official release of that version; its checksums.txt names the archive hashes below. */
export const WACLI_RELEASE = `https://github.com/openclaw/wacli/releases/download/v${WACLI_VERSION}`
const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024

export type WacliBuild = { archive: string; archiveSha256: string; programSha256: string }

const pinned = (target: string, archiveSha256: string, programSha256: string, ext = 'tar.gz') => ({
  archive: `wacli_${WACLI_VERSION}_${target}.${ext}`,
  archiveSha256,
  programSha256,
})

/** One per `process.platform`-`process.arch` that the project publishes a program for. */
export const WACLI_BUILDS: Record<string, WacliBuild> = {
  'darwin-arm64': pinned(
    'darwin_arm64',
    '94210577de74639d34f463d84adc44b07d9b75c46043a981efbe70d2a39a275e',
    'e25cd424c5b68239e88a35ebc32f1f826682793ce328d3a54e7027cb098c014b',
  ),
  'darwin-x64': pinned(
    'darwin_amd64',
    '8f721f86a4b2425ac6636539a8c7b805c8436b59d73ef69dc2f29e344763610c',
    '1f43ba965d02849602fdd8b9f2ac7a1cfec9b3e06f87fb60ff5330f700224435',
  ),
  'linux-arm64': pinned(
    'linux_arm64',
    '0ab1108db10bb32c0e4e2d92766e4914b99958c634c2baa0276531f1aad4ec23',
    '371cdf31ffee272726f61693f3edd7978d9c1e50a82df7904b597164dd771ee1',
  ),
  'linux-x64': pinned(
    'linux_amd64',
    'fc6cda6e09caa11512effd121388ea5395c5d54a748c0798a4dbe4704a83260d',
    'eb66c1622b639c0a263c7ced94e26544c83df7ac41be692f59071edd5aa629b3',
  ),
  'win32-x64': pinned(
    'windows_amd64',
    'b3c6dc67cd1734be131b58977fc4039b9036d66719e2bd53e308fa9f04f644e6',
    'f21bf3e808d1f9371d9ad2c53ad246a340859a3008f18fa3d00c55174de8f003',
    'zip',
  ),
}

export const wacliBuild = (
  platform = process.platform,
  arch = process.arch,
): WacliBuild | undefined => WACLI_BUILDS[`${platform}-${arch}`]

export const wacliRoot = (home = homedir()) => path.join(home, '.mexerica', 'wacli')

export type WacliDeps = ComponentDeps & {
  platform?: NodeJS.Platform
  arch?: NodeJS.Architecture
  version?: string
  build?: WacliBuild
  /** Whether the new program runs here and says its version; it must not touch a store. */
  tryOut?: (program: string, version: string, scratch: string) => Promise<boolean>
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

/** Runs `--version` with an empty home and store, so no session of the person is opened. */
async function saysVersion(program: string, version: string, scratch: string) {
  const { stdout } = await promisify(execFile)(program, ['--version'], {
    env: {
      ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
      HOME: scratch,
      USERPROFILE: scratch,
      WACLI_STORE_DIR: path.join(scratch, 'store'),
    },
    timeout: 30_000,
    windowsHide: true,
  })

  return stdout.split(/\s+/u).includes(version)
}

/** The system's own tar reads both the .tar.gz and, on Windows, the .zip. */
async function extract(archive: string, dir: string, platform: NodeJS.Platform) {
  const tar =
    platform === 'win32'
      ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
      : '/usr/bin/tar'

  // Windows' tar cannot open a path with letters outside the system code page, so it is run from
  // inside the folder and given only the archive's name.
  await promisify(execFile)(tar, ['-xf', path.basename(archive)], { cwd: dir, windowsHide: true })
}

/** What is in our folder: our program at a known version, a file we did not put, or nothing. */
type Found = { version?: string; foreign?: true }

export class WacliStore {
  readonly root: string
  readonly program: string
  readonly #deps: WacliDeps
  readonly #version: string
  readonly #build: WacliBuild | undefined
  #seen?: { key: string; sha256: string }

  constructor(root = wacliRoot(), deps: WacliDeps = {}) {
    const platform = deps.platform ?? process.platform

    this.#deps = deps
    this.root = root
    this.program = path.join(root, 'bin', platform === 'win32' ? 'wacli.exe' : 'wacli')
    this.#version = deps.version ?? WACLI_VERSION
    this.#build = deps.build ?? wacliBuild(platform, deps.arch)
  }

  #stateFile = () => path.join(this.root, 'state.json')

  /** The program's checksum, read again only when the file changed. */
  #programSha(): string | null {
    try {
      const { size, mtimeMs, ino } = statSync(this.program)
      const key = `${String(size)}:${String(mtimeMs)}:${String(ino)}`

      if (this.#seen?.key !== key) this.#seen = { key, sha256: sha256(readFileSync(this.program)) }

      return this.#seen.sha256
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
  }

  #find(): Found {
    const found = this.#programSha()

    if (found === null) return {}
    if (found === this.#build?.programSha256) return { version: this.#version }
    try {
      const { version, sha256: kept } = JSON.parse(readFileSync(this.#stateFile(), 'utf8')) as {
        version?: unknown
        sha256?: unknown
      }

      if (kept === found && typeof version === 'string' && SEMVER.test(version)) return { version }
    } catch {
      // No state: only the pinned program is recognised.
    }

    return { foreign: true }
  }

  state(): { installed?: { version: string }; previous?: { version: string } } {
    const { version } = this.#find()

    return version ? { installed: { version } } : {}
  }

  /** The version an install takes: the one this app knows by checksum. */
  available(): Promise<{ version: string }> {
    return Promise.resolve({ version: this.#version })
  }

  /**
   * Installs or updates. The archive and the program inside it must match their checksums and the
   * program must run before it takes the place of the one installed; until then nothing changes.
   */
  async install(): Promise<{ installed: { version: string } }> {
    const build = this.#build

    if (!build) throw new ComponentError('unsupported', 'wacli has no program for this computer')
    const { version, foreign } = this.#find()

    if (foreign)
      throw new ComponentError('foreign', `${this.program} was not installed by this app`)
    if (version && newerVersion(version, this.#version))
      throw new ComponentError('older', `wacli ${version} is newer than ${this.#version}`)
    if (version && this.#programSha() === build.programSha256) return { installed: { version } }
    const bytes = await download(
      `${this.#deps.base ?? WACLI_RELEASE}/${build.archive}`,
      { ...this.#deps, timeoutMs: this.#deps.timeoutMs ?? 300_000, redirect: 'follow' },
      MAX_ARCHIVE_BYTES,
    )

    if (!bytes) throw new ComponentError('download', `${build.archive} is not in the release`)
    if (sha256(bytes) !== build.archiveSha256)
      throw new ComponentError('checksum', `${build.archive} does not match its checksum`)
    mkdirSync(path.dirname(this.program), { recursive: true, mode: 0o700 })
    const staging = path.join(this.root, `.staging-${randomBytes(6).toString('hex')}`)

    try {
      mkdirSync(staging, { mode: 0o700 })
      await this.#replace(build, bytes, staging)
    } finally {
      rmSync(staging, { recursive: true, force: true })
    }

    return { installed: { version: this.#version } }
  }

  async #replace(build: WacliBuild, bytes: Buffer, staging: string) {
    const archive = path.join(staging, build.archive)
    const program = path.join(staging, path.basename(this.program))

    writeFileSync(archive, bytes, { mode: 0o600 })
    await extract(archive, staging, this.#deps.platform ?? process.platform)
    if (sha256(readFileSync(program)) !== build.programSha256)
      throw new ComponentError('checksum', 'the wacli program does not match its checksum')
    chmodSync(program, 0o700)
    const runs = await (this.#deps.tryOut ?? saysVersion)(program, this.#version, staging).catch(
      () => false,
    )

    if (!runs) throw new ComponentError('unsupported', `wacli ${this.#version} does not run here`)
    copyFileSync(path.join(staging, 'LICENSE'), path.join(this.root, 'LICENSE'))
    renameSync(program, this.program)
    const state = path.join(staging, 'state.json')

    writeFileSync(state, JSON.stringify({ version: this.#version, sha256: build.programSha256 }))
    renameSync(state, this.#stateFile())
  }

  /** Only one version is kept, so there is none to go back to. */
  rollback(): never {
    throw new ComponentError('no-previous', 'wacli has no earlier version to go back to')
  }

  /** Removes the program this app installed; wacli's own session and messages stay. */
  uninstall(): void {
    if (!this.#find().version) return
    for (const file of [this.program, this.#stateFile(), path.join(this.root, 'LICENSE')])
      rmSync(file, { force: true })
  }
}

export const wacliStore = (root = wacliRoot(), deps: WacliDeps = {}) => new WacliStore(root, deps)
