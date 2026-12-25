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

export const WACLI_VERSION = '0.30.2'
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
    'f15717e7df5bb6df47b5c776309520d94fb68c9499508c910bcb833359a72a9b',
    '0516263e0bfd43b066e720fa4bb517f9ba739cba3d7e63d5ceda93daeb0066e9',
  ),
  'darwin-x64': pinned(
    'darwin_amd64',
    '4ad7e634065787c9d61b1d7b04034a5ac810bd62532df7663fa749054fb492b8',
    '729e86f309b80f23434f2dabc3d3dc3d6945d95b110467264527e31ed77704c9',
  ),
  'linux-arm64': pinned(
    'linux_arm64',
    '9f97760b4b1774a4e71f288935a4ca9c273d3dfe4532d3061a9fa00abfa2d0c6',
    '105a09082c83d924f4240807a48c5f30afdc0bdaf4e4243f7e3850e46473a92f',
  ),
  'linux-x64': pinned(
    'linux_amd64',
    'ed26391b6f7629e953e608c9243eff142f86c3fce0c2c5533afb673637cb60f3',
    'dbf0cf8fa91444f755dbfc9dd9f341bb0bcf5f8cd86192837d5613ab532db823',
  ),
  'win32-x64': pinned(
    'windows_amd64',
    'c831d91eaefc0c9ea81014a21299040d70fd47a1cbd848a7ac4a597e806509b5',
    'e066cb2fee3b67f669bda3ae3da57fdbf498d7c110be69ce420a97c87eb06d74',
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
