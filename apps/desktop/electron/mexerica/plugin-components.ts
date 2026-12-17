// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
//
// Components downloaded on demand (MEP-980): separate programs, such as the WhatsApp bridge,
// that the app installs, updates, rolls back and removes on this computer. Nothing here runs
// code in a window. Each component announces its newest version in a feed signed with the
// release key (release-signing.ts) beside its files on the download site; the app installs a
// version only after the feed signature and every file's size and sha256 check out, keeps it in
// its own folder, and switches versions by rewriting one state file. A component's files are
// checked again against that state before each run, so a changed file is refused, never run.
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import {
  COMPONENT_DOWNLOADS,
  ComponentError,
  download,
  MAX_FEED_BYTES,
  newerVersion,
  parseRelease,
  SEMVER,
} from './plugin-component-release.ts'
import { signedByRelease } from './release-signing.ts'
import { highestVersionFile } from './signed-update-feed.ts'

import type {
  ComponentDeps,
  ComponentRelease,
  ComponentSpec,
  ComponentState,
} from './plugin-component-release.ts'

export * from './plugin-component-release.ts'

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

/** One component's folder on this computer: a folder per version and the state that names one. */
export class ComponentStore {
  readonly spec: ComponentSpec
  readonly root: string
  readonly deps: ComponentDeps

  constructor(spec: ComponentSpec, root: string, deps: ComponentDeps = {}) {
    this.spec = spec
    this.root = root
    this.deps = deps
  }

  #stateFile = () => path.join(this.root, 'state.json')
  #highest = () => highestVersionFile(path.join(this.root, 'latest-seen.json'))
  #versionDir = (version: string) => path.join(this.root, version)
  #url = (name: string) => `${this.deps.base ?? COMPONENT_DOWNLOADS}/${this.spec.path}/${name}`

  /** What is installed. A folder from before this state file, matching the bundled pin, counts. */
  state(): ComponentState {
    let raw: unknown

    try {
      raw = JSON.parse(readFileSync(this.#stateFile(), 'utf8'))
    } catch {
      return this.#adoptLegacy()
    }
    const { installed, previous } = (raw ?? {}) as Record<string, unknown>
    const max = this.spec.maxFileBytes
    const now = parseRelease(installed, max)
    const before = parseRelease(previous, max)

    return { ...(now ? { installed: now } : {}), ...(before ? { previous: before } : {}) }
  }

  /** The pinned version, only while no signed feed has named a newer one on this computer. */
  #bundledFallback(): ComponentRelease {
    const seen = this.#highest().read()

    if (seen && newerVersion(seen, this.spec.bundled.version))
      throw new ComponentError('download', `${this.spec.path}/latest.json is missing`)

    return this.spec.bundled
  }

  #adoptLegacy(): ComponentState {
    const { bundled } = this.spec

    return this.#matches(bundled) ? { installed: bundled } : {}
  }

  #write(state: ComponentState) {
    mkdirSync(this.root, { recursive: true, mode: 0o700 })
    const temp = `${this.#stateFile()}.${String(process.pid)}.tmp`

    writeFileSync(temp, JSON.stringify(state), { mode: 0o600 })
    renameSync(temp, this.#stateFile())
  }

  /** Whether a version's folder holds exactly the files the release names. */
  #matches(release: ComponentRelease, dir = this.#versionDir(release.version)): boolean {
    return release.files.every((file) => {
      try {
        const bytes = readFileSync(path.join(dir, file.name))

        return bytes.length === file.size && sha256(bytes) === file.sha256
      } catch {
        return false
      }
    })
  }

  /**
   * The newest version the signed feed names, or null when the site has no feed yet. A feed
   * without a valid release signature, or naming a version older than one seen before, fails.
   */
  async latest(): Promise<ComponentRelease | null> {
    const name = `${this.spec.path}/latest.json`
    const [bytes, signature] = await Promise.all([
      download(this.#url('latest.json'), this.deps, MAX_FEED_BYTES),
      download(this.#url('latest.json.sig'), this.deps, 1024),
    ])

    if (!bytes) return null
    if (
      !signature ||
      !signedByRelease(name, bytes, signature.toString('utf8'), this.deps.publicKey)
    )
      throw new ComponentError('unsigned', `${name} is not signed with the release key`)
    let parsed: unknown

    try {
      parsed = JSON.parse(bytes.toString('utf8'))
    } catch {
      parsed = null
    }
    const release = parseRelease(parsed, this.spec.maxFileBytes)

    if (!release) throw new ComponentError('invalid-feed', `${name} is not a valid release`)
    mkdirSync(this.root, { recursive: true, mode: 0o700 })
    const highest = this.#highest()
    const seen = highest.read()

    if (seen && newerVersion(seen, release.version))
      throw new ComponentError('older', `${name} names ${release.version}, older than ${seen}`)
    if (!seen || newerVersion(release.version, seen)) highest.write(release.version)

    return release
  }

  /** Downloads a version into a fresh folder and gives it the version's name once all files match. */
  async #fetchVersion(target: ComponentRelease, dir: string) {
    mkdirSync(this.root, { recursive: true, mode: 0o700 })
    const staging = path.join(this.root, `.staging-${randomBytes(6).toString('hex')}`)

    try {
      mkdirSync(staging, { mode: 0o700 })
      for (const file of target.files) {
        const bytes = await download(
          this.#url(`${target.version}/${file.name}`),
          this.deps,
          this.spec.maxFileBytes,
        )

        if (bytes?.length !== file.size || sha256(bytes) !== file.sha256)
          throw new ComponentError(
            'checksum',
            `${this.spec.id} ${target.version}: ${file.name} does not match its checksum`,
          )
        writeFileSync(path.join(staging, file.name), bytes, { mode: 0o600 })
      }
      for (const [name, text] of Object.entries(this.spec.extras?.(target) ?? {}))
        writeFileSync(path.join(staging, name), text, { mode: 0o600 })
      rmSync(dir, { recursive: true, force: true })
      renameSync(staging, dir)
    } finally {
      rmSync(staging, { recursive: true, force: true })
    }
  }

  /**
   * Installs a release: its files go to a fresh folder, are checked one by one, and the folder
   * takes the version's name only when all match. The state then names it, and the version it
   * replaces stays as the one to go back to. Older folders are removed.
   */
  async install(release?: ComponentRelease): Promise<ComponentState> {
    const target = release ?? (await this.latest()) ?? this.#bundledFallback()
    const dir = this.#versionDir(target.version)

    if (!this.#matches(target, dir)) await this.#fetchVersion(target, dir)
    const before = this.state()
    const previous = [before.installed, before.previous].find(
      (kept) => kept && kept.version !== target.version,
    )
    const next: ComponentState = { installed: target, ...(previous ? { previous } : {}) }

    this.#write(next)
    this.#prune(next)

    return next
  }

  /** Goes back to the version kept before the last switch, checked as on any run. */
  rollback(): ComponentState {
    const { installed, previous } = this.state()

    if (!previous || !this.#matches(previous))
      throw new ComponentError(
        'no-previous',
        `${this.spec.id} has no earlier version to go back to`,
      )
    const next: ComponentState = {
      installed: previous,
      ...(installed ? { previous: installed } : {}),
    }

    this.#write(next)

    return next
  }

  /** Removes the program from this computer. What it keeps elsewhere (sessions) stays. */
  uninstall(): ComponentState {
    for (const name of this.#entries())
      rmSync(path.join(this.root, name), { recursive: true, force: true })
    rmSync(this.#stateFile(), { force: true })

    return {}
  }

  /** The program to run: the installed version, its files checked again against the state. */
  entry(): string {
    const { installed } = this.state()

    if (!installed) throw new ComponentError('not-installed', `${this.spec.id} is not installed`)
    if (!this.#matches(installed))
      throw new ComponentError(
        'checksum',
        `${this.spec.id} ${installed.version} on this computer does not match its checksum`,
      )

    return path.join(this.#versionDir(installed.version), this.spec.entry)
  }

  #entries(): string[] {
    try {
      return readdirSync(this.root).filter(
        (name) => SEMVER.test(name) || name.startsWith('.staging-'),
      )
    } catch {
      return []
    }
  }

  #prune(state: ComponentState) {
    const keep = new Set([state.installed?.version, state.previous?.version])

    for (const name of this.#entries())
      if (!keep.has(name)) rmSync(path.join(this.root, name), { recursive: true, force: true })
  }

  /** Installed already when present, else installed now (the CLI host, which has no screen). */
  async ensure(): Promise<string> {
    if (!this.state().installed) await this.install()

    return this.entry()
  }
}
