// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFile } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import type { MobileSimulatorDiagnosis } from '../../../../shared/mexerica/mobile-simulator.ts'

export type ToolProbe = (file: string, args: string[], timeoutMs: number) => Promise<boolean>

export type ToolDiscoveryOptions = {
  platform?: NodeJS.Platform
  env?: Record<string, string | undefined>
  homedir?: string
  fileExists?: (file: string) => boolean
  probe?: ToolProbe
}

export type ResolvedTools = {
  diagnosis: MobileSimulatorDiagnosis
  xcrun: string | null
  adb: string | null
  emulator: string | null
}

const XCRUN_TIMEOUT_MS = 5_000

/** Absolute, so a PATH entry cannot stand in for Apple's tool. */
export const XCRUN = '/usr/bin/xcrun'

function defaultProbe(file: string, args: string[], timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      execFile(
        file,
        args,
        { timeout: timeoutMs, shell: false, windowsHide: true, encoding: 'utf8' },
        (error) => resolve(!error),
      )
    } catch {
      resolve(false)
    }
  })
}

function defaultFileExists(file: string): boolean {
  try {
    if (!statSync(file).isFile()) return false
    if (process.platform !== 'win32') accessSync(file, constants.X_OK)

    return true
  } catch {
    return false
  }
}

function executableName(name: string, platform: NodeJS.Platform): string {
  return platform === 'win32' ? `${name}.exe` : name
}

function defaultSdkRoot(
  platform: NodeJS.Platform,
  env: Record<string, string | undefined>,
  homedir: string,
  join: (...parts: string[]) => string,
): string | null {
  if (platform === 'darwin') return join(homedir, 'Library', 'Android', 'sdk')
  if (platform === 'win32') {
    const local = env.LOCALAPPDATA

    return local
      ? join(local, 'Android', 'Sdk')
      : join(homedir, 'AppData', 'Local', 'Android', 'Sdk')
  }
  if (platform === 'linux') return join(homedir, 'Android', 'Sdk')

  return null
}

function pathDirectories(
  env: Record<string, string | undefined>,
  platform: NodeJS.Platform,
  delimiter: string,
): string[] {
  const raw = platform === 'win32' ? (env.PATH ?? env.Path) : env.PATH

  if (!raw) return []
  const isAbsolute =
    platform === 'win32'
      ? (value: string) => path.win32.isAbsolute(value)
      : (value: string) => path.posix.isAbsolute(value)

  return raw.split(delimiter).filter((dir) => dir.length > 0 && isAbsolute(dir))
}

function findTool(
  name: string,
  roots: { root: string; join: (...parts: string[]) => string }[],
  pathDirs: string[],
  platform: NodeJS.Platform,
  exists: (file: string) => boolean,
): string | null {
  const filename = executableName(name, platform)

  for (const { root, join } of roots) {
    const candidate = join(root, name === 'adb' ? 'platform-tools' : 'emulator', filename)

    if (exists(candidate)) return candidate
  }
  for (const dir of pathDirs) {
    const join =
      platform === 'win32'
        ? (...parts: string[]) => path.win32.join(...parts)
        : (...parts: string[]) => path.posix.join(...parts)
    const candidate = join(dir, filename)

    if (exists(candidate)) return candidate
  }

  return null
}

export async function locateTools(options: ToolDiscoveryOptions = {}): Promise<ResolvedTools> {
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const homedir = options.homedir ?? os.homedir()
  const exists = options.fileExists ?? defaultFileExists
  const probe = options.probe ?? defaultProbe
  const join =
    platform === 'win32'
      ? (...parts: string[]) => path.win32.join(...parts)
      : (...parts: string[]) => path.posix.join(...parts)
  const delimiter = platform === 'win32' ? ';' : ':'
  let ios: MobileSimulatorDiagnosis['ios'] = 'unsupported-platform'
  let xcrun: string | null = null

  if (platform === 'darwin') {
    if (await probe(XCRUN, ['simctl', 'help'], XCRUN_TIMEOUT_MS)) {
      ios = 'ready'
      xcrun = XCRUN
    } else ios = 'xcode-missing'
  }

  const rootPaths: string[] = []
  const envRoots = [env.ANDROID_HOME, env.ANDROID_SDK_ROOT]

  const isAbsolute =
    platform === 'win32'
      ? (value: string) => path.win32.isAbsolute(value)
      : (value: string) => path.posix.isAbsolute(value)

  for (const raw of envRoots) {
    const value = raw?.trim()

    if (value && isAbsolute(value) && !rootPaths.includes(value)) rootPaths.push(value)
  }
  const fallback = defaultSdkRoot(platform, env, homedir, join)

  if (fallback && !rootPaths.includes(fallback)) rootPaths.push(fallback)
  const roots = rootPaths.map((root) => ({ root, join }))
  const pathDirs = pathDirectories(env, platform, delimiter)
  const adb = findTool('adb', roots, pathDirs, platform, exists)
  const emulator = findTool('emulator', roots, pathDirs, platform, exists)
  let android: MobileSimulatorDiagnosis['android'] = 'sdk-missing'

  if (adb && emulator) android = 'ready'
  else if (adb) android = 'emulator-missing'

  return { diagnosis: { ios, android }, xcrun, adb, emulator }
}

export function publicDiagnosis(tools: ResolvedTools): MobileSimulatorDiagnosis {
  return { ...tools.diagnosis }
}
