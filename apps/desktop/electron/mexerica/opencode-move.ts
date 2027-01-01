// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Moves this computer from OpenCode 1 to OpenCode 2 when the person asks for it. The new one is
// downloaded and tried in a folder of its own, beside the one in use. Only then do a few renames
// put it in place, and what they replace is kept until the new one answers. A note on disk says how far
// it got, so an app closed halfway puts OpenCode 1 back, or finishes, the next time it opens.
// OpenCode's conversations are never touched here.
import { readFileSync } from 'node:fs'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'

import {
  OLD_PACKAGE,
  commands,
  download,
  dropHalfCopies,
  isTwo,
  openCodeInstall,
  patiently,
  places,
  put,
  remove,
  restore,
  swap,
  there,
} from './opencode-move-files.ts'

import type { Note, OpenCodeInstall } from './opencode-move-files.ts'

export type OpenCodeMoveDeps = {
  /** Where the note is kept. */
  note: () => string
  env: () => Promise<NodeJS.ProcessEnv>
  /** The OpenCode in use now. */
  locate: () => Promise<string | null>
  version: () => Promise<string | undefined>
  /** Resolves when no reply, message or update is going on here; `hold` keeps new messages waiting. */
  idle: () => Promise<void>
  /** Runs `work` while messages to OpenCode wait. It is false when one got in first. */
  hold: (work: () => Promise<void>) => Promise<boolean>
  /** Starts the Agents that use OpenCode again, on the one installed now. */
  restart: () => Promise<unknown>
  changed: () => void
}

export type OpenCodeMoveState = 'moving' | 'waiting'

export class OpenCodeMove {
  private readonly deps: OpenCodeMoveDeps
  private going: Promise<void> | undefined
  private step: OpenCodeMoveState | undefined

  constructor(deps: OpenCodeMoveDeps) {
    this.deps = deps
  }

  state(): OpenCodeMoveState | undefined {
    return this.step
  }

  /** Resolves with OpenCode 2 in use; rejects with OpenCode 1 as it was. A second request joins the first. */
  start(): Promise<void> {
    this.going ??= this.move().finally(() => {
      this.going = undefined
      this.at(undefined)
    })

    return this.going
  }

  /** Undoes or finishes what a closed app left halfway; whether there was something. */
  async recover(): Promise<boolean> {
    const note = this.read()

    if (!note) return false
    if (note.phase === 'swapping') {
      await restore(note)
      // What was kept goes now, so a second close must not put back from a folder half deleted.
      await this.write({ ...note, phase: 'staging' })
    }
    await this.clean(note)

    return true
  }

  private at(step: OpenCodeMoveState | undefined): void {
    this.step = step
    this.deps.changed()
  }

  private read(): Note | undefined {
    try {
      return JSON.parse(readFileSync(this.deps.note(), 'utf8')) as Note
    } catch {
      return undefined
    }
  }

  private async write(note: Note): Promise<void> {
    const file = this.deps.note()
    const next = `${file}.next`

    await writeFile(next, JSON.stringify(note), { mode: 0o600 })
    await patiently(() => rename(next, file))
  }

  private async clean({ install, phase }: Note): Promise<void> {
    await dropHalfCopies(install)
    if (phase === 'moved' && install.kind === 'npm')
      await remove(path.join(install.modules, OLD_PACKAGE))
    await remove(places(install).stage)
    await remove(this.deps.note())
  }

  private async move(): Promise<void> {
    this.at('moving')
    await this.recover()
    const env = await this.deps.env()
    const file = await this.deps.locate()
    const install = file ? openCodeInstall(file, env) : undefined

    if (!install) throw new Error('This OpenCode was not installed in a way the app can change.')
    await this.write({ install, phase: 'staging' })
    try {
      await remove(places(install).stage)
      await download(install, env)
      for (let done = false; !done;) {
        this.at('waiting')
        await this.deps.idle()
        this.at('moving')
        done = await this.deps.hold(() => this.replace(install))
      }
    } catch (error) {
      await this.recover()
      throw error
    }
    // A file Windows still holds is removed the next time the app opens.
    await this.clean({ install, phase: 'moved' }).catch(() => {})
  }

  private async replace(install: OpenCodeInstall): Promise<void> {
    const at = places(install)

    await mkdir(at.before, { recursive: true })
    for (const name of await commands(at.bin))
      await put(path.join(at.bin, name), path.join(at.before, name))
    await this.write({
      install,
      phase: 'swapping',
      hadPackage: Boolean(at.package && (await there(at.package))),
    })
    try {
      await swap(install)
      if (!isTwo(await this.deps.version()))
        throw new Error('OpenCode 2 was installed, but another OpenCode is the one in use.')
      await this.write({ install, phase: 'moved' })
    } catch (error) {
      await this.recover()
      throw error
    }
    await this.deps.restart().catch(() => {})
  }
}
