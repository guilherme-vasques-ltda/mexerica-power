// Which app a process is, as the lock of Computer Use names it (MEP-1818): the bundle id on a
// Mac, the full path of the program on Windows. Read from the system, never from the model.
import { execFile } from 'node:child_process'
import path from 'node:path'

import { appNameFromPath, normalizeAppName } from './cua-sensitive-apps.ts'

import type { AppGrant } from './cua-lock.ts'
import type { AppIdentity } from './cua-sensitive-apps.ts'

export type GrantedApp = { app: AppIdentity; grant: AppGrant }
/** The driver writes null where the system does not say. */
export type ListedApp = Partial<Record<'name' | 'bundle_id' | 'launch_path', string | null>>

export type Run = (command: string, args: string[]) => Promise<string>

const run: Run = (command, args) =>
  new Promise((resolve, reject) => {
    execFile(command, args, { timeout: 5_000, encoding: 'utf8' }, (error, stdout) => {
      if (error) reject(new Error(error.message))
      else resolve(stdout.trim())
    })
  })

/** A running program: Windows lets it have any extension, such as soffice.bin. */
const IMAGE = /^[a-z]:\\[^"<>|?*\r\n]+$/i
const EXE = /^[a-z]:\\[^"<>|?*]+\.exe$/i

async function macApp(executable: string, exec: Run): Promise<GrantedApp | null> {
  const end = executable.search(/\.app(?:\/|$)/i)

  if (!executable.startsWith('/') || end < 0) return null
  const bundle = executable.slice(0, end + '.app'.length)
  const id = await exec('plutil', [
    ...['-extract', 'CFBundleIdentifier', 'raw', '-o', '-'],
    path.posix.join(bundle, 'Contents/Info.plist'),
  ])

  return /^[\w.-]+$/.test(id)
    ? {
        app: { bundleId: id, name: appNameFromPath(bundle), path: executable },
        grant: { bundle_id: id },
      }
    : null
}

const windowsApp = (executable: string): GrantedApp | null =>
  IMAGE.test(executable)
    ? {
        app: { name: appNameFromPath(executable), path: executable },
        grant: { executable },
      }
    : null

const powershell = (exec: Run, script: string) =>
  exec('powershell', [
    ...['-NoProfile', '-NonInteractive', '-Command'],
    `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${script}`,
  ])

/** Windows draws the frame of store apps in one shared process: the app is the one inside the frame. */
const FRAME_HOST = /\\ApplicationFrameHost\.exe$/i
const hostedPath = (window: number) =>
  `$w=Add-Type -PassThru -Namespace Mexerica -Name Frame -MemberDefinition '[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr p, IntPtr a, string c, string t); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);'; ` +
  `$c=$w::FindWindowEx([IntPtr]${String(window)},[IntPtr]::Zero,'Windows.UI.Core.CoreWindow',[NullString]::Value); ` +
  '$p=[uint32]0; if($c -ne [IntPtr]::Zero){[void]$w::GetWindowThreadProcessId($c,[ref]$p); (Get-Process -Id $p).Path}'

async function windowsAppOf(pid: number, window: number, exec: Run): Promise<GrantedApp | null> {
  const program = await powershell(exec, `(Get-Process -Id ${String(pid)}).Path`)

  if (!FRAME_HOST.test(program)) return windowsApp(program)
  const hosted = window > 0 ? await powershell(exec, hostedPath(window)) : ''

  return FRAME_HOST.test(hosted) ? null : windowsApp(hosted)
}

/** The app behind a process and its window, or null when the system does not say. */
export async function grantedAppOfPid(
  pid: number,
  platform: NodeJS.Platform = process.platform,
  exec: Run = run,
  window = 0,
): Promise<GrantedApp | null> {
  try {
    if (platform === 'win32') return await windowsAppOf(pid, window, exec)

    return await macApp(await exec('ps', ['-p', String(pid), '-o', 'comm=']), exec)
  } catch {
    return null
  }
}

/** The installed app a launch names, told by the driver's own list, with how to start it. */
export function listedApp(
  args: Record<string, unknown>,
  apps: readonly ListedApp[],
  platform: NodeJS.Platform = process.platform,
): (GrantedApp & { launch: Record<string, string> }) | null {
  const wanted = String(args.bundle_id ?? args.name)
  const key = normalizeAppName(wanted)
  const same = (value?: string | null) => !!value && normalizeAppName(value) === key
  const found = apps.find(({ name, bundle_id, launch_path }) =>
    args.bundle_id === undefined
      ? same(name) || same(launch_path) || same(launch_path && appNameFromPath(launch_path))
      : same(bundle_id),
  )

  if (!found) return null
  const { name, bundle_id, launch_path } = found
  const app = {
    bundleId: bundle_id ?? undefined,
    name: name ?? undefined,
    path: launch_path ?? undefined,
  }

  if (platform === 'win32' && launch_path && EXE.test(launch_path))
    return { app, grant: { executable: launch_path }, launch: { path: launch_path } }

  return bundle_id ? { app, grant: { bundle_id }, launch: { bundle_id } } : null
}
