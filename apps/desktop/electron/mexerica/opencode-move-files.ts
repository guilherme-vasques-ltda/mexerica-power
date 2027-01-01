// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The files of a move from OpenCode 1 to 2 (opencode-move.ts): where each one is, the download, the swap
// and the way back.
import { execFile } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import {
  copyFile,
  cp,
  lstat,
  mkdir,
  readdir,
  readlink,
  rename,
  rm,
  symlink,
} from 'node:fs/promises'
import path from 'node:path'

import { cmdLaunchOptions, cmdShell } from '../../../runtime/image/cmd-shell.mjs'
import { homeOf } from '../main/local-runtime/agent-cli-apps.ts'
import { onPath } from '../main/local-runtime/agent-cli-install.ts'
import { versionOf } from '../main/local-runtime/agent-cli-version.ts'
import { verifyNpmTarget } from '../main/mexerica/engine/external.ts'

const DOWNLOAD_TIMEOUT_MS = 10 * 60_000
const VERSION_TIMEOUT_MS = 60_000

export const OLD_PACKAGE = 'opencode-ai'
const NEW_PACKAGE = '@opencode/cli'
const STAGE = '.mexerica-opencode-2'

/** An OpenCode 1 the app can put back: installed by npm into `bin` and `modules`, or by OpenCode's own script. */
export type OpenCodeInstall =
  { kind: 'npm'; root: string; bin: string; modules: string } | { kind: 'script'; root: string }

export type Note = {
  install: OpenCodeInstall
  phase: 'staging' | 'swapping' | 'moved'
  /** The new package was already in the npm folder, beside OpenCode 1. */
  hadPackage?: boolean
}

const real = (file: string): string | undefined => {
  try {
    return realpathSync(file)
  } catch {
    return undefined
  }
}

/** How the OpenCode at `file` got here; undefined when another package manager or an app keeps it. */
export function openCodeInstall(
  file: string,
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
): OpenCodeInstall | undefined {
  if (platform === 'win32') {
    const [inside] = file.split(`${path.sep}node_modules${path.sep}${OLD_PACKAGE}${path.sep}`)
    const root = inside && inside !== file ? inside : path.dirname(file)

    return existsSync(path.join(root, 'opencode.cmd')) &&
      existsSync(path.join(root, 'node_modules', OLD_PACKAGE))
      ? { kind: 'npm', root, bin: root, modules: path.join(root, 'node_modules') }
      : undefined
  }
  const target = real(file)
  const home = real(path.join(homeOf(env), '.opencode'))

  if (!target) return undefined
  if (home && target === path.join(home, 'bin', 'opencode')) return { kind: 'script', root: home }
  const at = target.indexOf(path.join(path.sep, 'lib', 'node_modules', OLD_PACKAGE, path.sep))
  const root = target.slice(0, Math.max(at, 0))

  return root && real(path.dirname(file)) === path.join(root, 'bin')
    ? {
        kind: 'npm',
        root,
        bin: path.join(root, 'bin'),
        modules: path.join(root, 'lib', 'node_modules'),
      }
    : undefined
}

/** Windows holds a file for a moment after it ran or was scanned. */
export async function patiently<T>(work: () => Promise<T>): Promise<T> {
  for (let left = 20; ; left--)
    try {
      return await work()
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? ''

      if (left === 0 || process.platform !== 'win32' || !/^(?:EPERM|EACCES|EBUSY)$/u.test(code))
        throw error
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
}

export const there = (file: string) =>
  lstat(file).then(
    () => true,
    () => false,
  )
export const remove = (file: string) => patiently(() => rm(file, { recursive: true, force: true }))

/** Windows moves no folder with a file open in it, as a scan of a new program keeps it, but copies it. */
async function moveFolder(from: string, to: string): Promise<void> {
  try {
    await patiently(() => rename(from, to))
  } catch (error) {
    if (!/^(?:EPERM|EACCES|EBUSY)$/u.test((error as NodeJS.ErrnoException).code ?? '')) throw error
    await cp(from, to, { recursive: true, verbatimSymlinks: true })
  }
}

/** Puts a copy of `from`, a file or a link, at `to` in one step, so the command is never missing. */
export async function put(from: string, to: string): Promise<void> {
  const next = `${to}.mexerica`

  await remove(next)
  if ((await lstat(from)).isSymbolicLink()) await symlink(await readlink(from), next)
  else await copyFile(from, next)
  await patiently(() => rename(next, to))
}

export const places = (install: OpenCodeInstall) => {
  const stage = path.join(install.root, STAGE)
  const before = path.join(stage, 'before')

  if (install.kind === 'script')
    return {
      stage,
      before,
      newBin: path.join(stage, 'home', '.opencode', 'bin'),
      bin: path.join(install.root, 'bin'),
    }
  const windows = process.platform === 'win32'

  return {
    stage,
    before,
    newBin: path.join(stage, 'new', windows ? '' : 'bin'),
    bin: install.bin,
    newPackage: path.join(stage, 'new', windows ? '' : 'lib', 'node_modules', NEW_PACKAGE),
    package: path.join(install.modules, NEW_PACKAGE),
  }
}

export const commands = async (dir: string) =>
  (await readdir(dir).catch(() => [] as string[])).filter((name) =>
    /^opencode2?(?:\.cmd|\.ps1)?$/u.test(name),
  )

function run(file: string, args: string[], env: NodeJS.ProcessEnv, timeout: number) {
  const command = cmdShell(file, args)

  return new Promise<string>((resolve, reject) => {
    execFile(
      command.file,
      command.args,
      { ...cmdLaunchOptions(command, env), timeout, windowsHide: true },
      (error, stdout, stderr) => {
        const output = `${stdout}${stderr}`

        if (error)
          reject(
            new Error(
              `${error.killed ? 'Timed out. ' : ''}${output.trim().slice(-2000) || error.message}`,
            ),
          )
        else resolve(output)
      },
    )
  })
}

export const isTwo = (version: string | undefined) => Number.parseInt(version ?? '', 10) >= 2

/** Downloads OpenCode 2 into `stage`, leaving what is installed as it is. */
export async function download(install: OpenCodeInstall, env: NodeJS.ProcessEnv): Promise<void> {
  const { stage, newBin } = places(install)

  if (install.kind === 'script') {
    const home = path.join(stage, 'home')

    await mkdir(home, { recursive: true })
    await run(
      '/bin/bash',
      [
        '-c',
        'set -o pipefail; curl -fsSL --connect-timeout 20 https://opencode.ai/install | bash -s -- --no-modify-path',
      ],
      { ...env, HOME: home },
      DOWNLOAD_TIMEOUT_MS,
    )
  } else {
    const npm = onPath('npm', env)

    if (!npm) throw new Error('Install Node.js from https://nodejs.org there, then try again.')
    verifyNpmTarget('opencode', npm, NEW_PACKAGE, env)
    await mkdir(path.join(stage, 'new'), { recursive: true })
    await run(
      npm,
      ['install', '-g', '--prefix', path.join(stage, 'new'), `${NEW_PACKAGE}@latest`],
      env,
      DOWNLOAD_TIMEOUT_MS,
    )
  }
  const command = path.join(newBin, process.platform === 'win32' ? 'opencode.cmd' : 'opencode')

  if (!isTwo(versionOf(await run(command, ['--version'], env, VERSION_TIMEOUT_MS))))
    throw new Error('The OpenCode that was downloaded is not OpenCode 2.')
}

export async function swap(install: OpenCodeInstall): Promise<void> {
  const at = places(install)

  if (at.package && at.newPackage) {
    await mkdir(path.dirname(at.package), { recursive: true })
    if (await there(at.package))
      await patiently(() => rename(at.package, path.join(at.before, 'package')))
    await moveFolder(at.newPackage, at.package)
  }
  for (const name of await commands(at.newBin))
    await put(path.join(at.newBin, name), path.join(at.bin, name))
}

/** OpenCode 1 exactly as it was, from any point of `swap`; running it twice changes nothing more. */
export async function restore({ install, hadPackage }: Note): Promise<void> {
  const at = places(install)
  const kept = await commands(at.before)

  for (const name of kept) await put(path.join(at.before, name), path.join(at.bin, name))
  for (const name of await commands(at.newBin))
    if (!kept.includes(name)) await remove(path.join(at.bin, name))
  if (!at.package) return
  const old = path.join(at.before, 'package')

  if (await there(old)) {
    await remove(at.package)
    await patiently(() => rename(old, at.package))
  } else if (!hadPackage) await remove(at.package)
}

/** What a copy interrupted halfway leaves beside the commands. */
export async function dropHalfCopies(install: OpenCodeInstall): Promise<void> {
  const { bin } = places(install)

  for (const name of await readdir(bin).catch(() => [] as string[]))
    if (/^opencode.*\.mexerica$/u.test(name)) await remove(path.join(bin, name))
}
