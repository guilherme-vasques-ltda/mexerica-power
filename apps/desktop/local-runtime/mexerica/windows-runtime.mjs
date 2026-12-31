// The Microsoft Visual C++ runtime that openab.exe and the credential module load. Windows does
// not come with it, so the installer carries it beside each of them, as Microsoft's terms for
// the files under VC\Redist allow: https://learn.microsoft.com/visualstudio/releases/2022/redistribution
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, readdirSync } from 'node:fs'
import path from 'node:path'

import { Arch } from 'electron-builder'

const RUNTIME = 'vcruntime140.dll'

const folders = (dir) =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? [e.name] : []))
    : []

const newest = (versions) =>
  versions
    .filter((name) => /^\d+(\.\d+)+$/u.test(name))
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))

/** The runtime of the newest toolset in one Visual Studio installation. */
export function runtimeIn(studio, arch) {
  const root = path.join(studio, 'VC/Redist/MSVC')

  for (const version of newest(folders(root))) {
    const dir = path.join(root, version, arch)
    const crt = folders(dir).find((name) => /^Microsoft\.VC\d+\.CRT$/u.test(name))
    const file = crt && path.join(dir, crt, RUNTIME)

    if (file && existsSync(file)) return file
  }

  return undefined
}

function studios() {
  const locator = path.join(
    process.env['ProgramFiles(x86)'] ?? 'C:/Program Files (x86)',
    'Microsoft Visual Studio/Installer/vswhere.exe',
  )
  const args = ['-products', '*', '-sort', '-property', 'installationPath', '-utf8']

  return execFileSync(locator, args, { encoding: 'utf8' }).split(/\r?\n/u).filter(Boolean)
}

/** Copies the runtime beside every program and module of the packed app that loads it. */
export function addWindowsRuntime(resources, arch, installed = studios()) {
  const name = Arch[arch]
  const runtime = installed.map((studio) => runtimeIn(studio, name)).find(Boolean)

  if (!runtime) throw new Error(`${RUNTIME} for ${name} was not found in Visual Studio`)
  const modules = path.join(resources, 'app.asar.unpacked/node_modules/@napi-rs')
  const keyring = path.join(modules, `keyring-win32-${name}-msvc`)

  for (const dir of [path.join(resources, 'local-runtime'), keyring])
    copyFileSync(runtime, path.join(dir, RUNTIME))
}
