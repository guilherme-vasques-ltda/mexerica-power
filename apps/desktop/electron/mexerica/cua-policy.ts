/* eslint-disable max-lines -- the file was near the limit; the browser switch (MEP-1241) adds its lines */
// The Mexerica guard in front of every agent `local_cua` call (MEP-712).
// It runs on this computer, after the standing-access switches, and decides
// from what the call does, never from what the model says it does:
// - observe (the default) only reads; any input or JavaScript is refused;
// - control lets input through, as the existing switches and cards allowed;
// - password, keychain and sign-in apps are refused in both modes;
// - browsers are reachable unless the owner keeps them off limits here (MEP-1241);
// - with allowedApps on, only those apps are reachable and the whole screen is not.
import { execFile } from 'node:child_process'

import { isChromeTool } from '../../src/mexerica/chrome-agent/arguments.ts'

import { appNameFromPath, isSensitiveApp, normalizeAppName } from './cua-sensitive-apps.ts'
import { isBrowserApp, isOwnApp } from './own-desktop.ts'

import type { AppIdentity } from './cua-sensitive-apps.ts'

export type CuaMode = 'observe' | 'control'
type TargetApp = AppIdentity & { pid?: number }

export type CuaPolicyCall = {
  tool?: string
  code?: string
  arguments?: Record<string, unknown>
  computerAccess?: unknown
  /** The allowed apps the server sends with the call, from its own configuration. */
  allowedApps?: unknown
}

export type CuaPolicyContext = {
  mode: CuaMode
  /** Apps this session may reach; empty or absent means the list is off. */
  allowedApps?: readonly string[]
  /** The app the call's `pid` belongs to; null when the lookup failed. */
  target?: TargetApp | null
  /** The apps of every `pid` in a batch; null where the lookup failed. */
  targets?: readonly (TargetApp | null)[]
  /** The app in front, for a capture with no target. */
  frontmost?: TargetApp | null
  /** Whether browsers are reachable; absent reads the switch the host registered. */
  allowBrowsers?: boolean
}

export type CuaVerdict = { allow: true } | { allow: false; reason: string }

/** Tools that only read. Anything else, known or new, counts as input. */
const READ_ONLY = new Set([
  'get_guide',
  'chrome_list_tabs',
  'chrome_read',
  'list_apps',
  'get_window_state',
  'screenshot',
  'capture',
  'get_state',
  'list_windows',
  'read',
])
/** Read-only tools that show no window content. */
const NO_SCREEN = new Set(['get_guide', 'list_apps'])
const APP_ARGUMENTS = ['bundle_id', 'bundleId', 'app', 'app_name', 'appName', 'application', 'name']

const refuse = (reason: string): CuaVerdict => ({ allow: false, reason })

let browserAccess: () => boolean = () => false

/**
 * The Desktop registers its owner's switch (MEP-1241). A host that registers none, such as the
 * CLI on a team Box, keeps browsers off limits.
 */
export function registerBrowserAccess(source: () => boolean): void {
  browserAccess = source
}

/** The owner's switch as the host registered it; off limits when none or when it fails. */
export function browsersAllowedHere(): boolean {
  try {
    return browserAccess()
  } catch {
    return false
  }
}

/** Another agent app's own window (a Nuphos or Mexerica beside this one): never a target. */
function isAgentApp(app: AppIdentity): boolean {
  return [app.bundleId, app.name, app.path && appNameFromPath(app.path)].some(
    (id) => typeof id === 'string' && /nuphos|mexerica/i.test(id),
  )
}

/**
 * A browser this call may not reach: every browser while the owner keeps them off limits, and an
 * agent app's own window always. Password and card fields inside a browser stay refused by the
 * checks on the focused field.
 */
export function blockedBrowser(app: AppIdentity, allowed = browsersAllowedHere()): boolean {
  if (!isBrowserApp(app)) return false

  return isAgentApp(app) || !allowed
}

const OWN_APP =
  'This window belongs to Mexerica itself, where only the person approves cards and permissions, so nothing ran. Work in another window, or ask the person to do this step.'
const BROWSER_PAGE =
  'Computer Use does not read or control browser windows on this computer, because the owner keeps browsers off limits here, so nothing ran. Web pages go through the Mexerica Chrome extension: use the chrome_ tools if they are available. Tell the person, in their language, that web pages are handled by the Chrome extension, and ask them to connect it if the chrome_ tools are not available.'
const SENSITIVE =
  'Computer Use never reads or controls password, keychain or system sign-in apps, so nothing ran.'
const OBSERVE =
  'This call needs app control, but Computer Use is in observe mode here (read only), so nothing ran. The owner can switch on app control for this computer.'
const OUTSIDE_ALLOWED = 'This app is not in the apps allowed for this session, so nothing ran.'
const WHOLE_SCREEN =
  'Only the allowed apps may be seen in this session, so a whole-screen capture is refused. Capture one window of an allowed app instead.'
const UNPROVEN =
  'The app this call would reach could not be identified on this computer, so nothing ran. Name a process (pid) of an ordinary app, or try again.'
const CODE_SCOPED =
  'JavaScript cannot be limited to the allowed apps of this session, so nothing ran. Use a Cua Driver tool on an allowed app.'

/** Control only when the server classified the call as app control; anything else observes. */
export function cuaModeOf(call: CuaPolicyCall): CuaMode {
  return call.computerAccess === 'apps' ? 'control' : 'observe'
}

export function isInputCall(call: CuaPolicyCall): boolean {
  return call.code !== undefined || !call.tool || !READ_ONLY.has(call.tool)
}

/** Every object in the arguments, nested steps included, so a batch is judged as a whole. */
function argumentObjects(value: unknown, depth = 0): Record<string, unknown>[] {
  if (depth > 8 || value === null || typeof value !== 'object') return []
  if (Array.isArray(value)) return value.flatMap((item) => argumentObjects(item, depth + 1))
  const record = value as Record<string, unknown>

  return [record, ...Object.values(record).flatMap((item) => argumentObjects(item, depth + 1))]
}

function namedApps(args: Record<string, unknown> | undefined): TargetApp[] {
  return argumentObjects(args).flatMap((record) =>
    APP_ARGUMENTS.flatMap((key): TargetApp[] => {
      const value = record[key]

      if (typeof value !== 'string' || value.trim() === '') return []

      return key.toLowerCase().includes('bundle') ? [{ bundleId: value }] : [{ name: value }]
    }),
  )
}

/** The process ids the call acts on, in every step. */
export function targetPids(args: Record<string, unknown> | undefined): number[] {
  const pids = argumentObjects(args)
    .map((record) => record.pid)
    .filter((pid): pid is number => typeof pid === 'number' && Number.isInteger(pid))

  return [...new Set(pids)]
}

/** A window named without its process: the server cannot tell whose it is, and neither can this computer. */
function windowWithoutProcess(args: Record<string, unknown> | undefined): boolean {
  return argumentObjects(args).some(
    (record) => record.window_id !== undefined && record.pid === undefined,
  )
}

function hasTarget(args: Record<string, unknown> | undefined): boolean {
  return (
    targetPids(args).length > 0 ||
    argumentObjects(args).some((record) => record.window_id !== undefined) ||
    namedApps(args).length > 0
  )
}

function inAllowed(app: AppIdentity, allowed: readonly string[]): boolean {
  const keys = new Set(allowed.map(normalizeAppName))
  const ids = [app.bundleId, app.name, app.path && appNameFromPath(app.path)].filter(
    (value): value is string => typeof value === 'string' && value.trim() !== '',
  )

  return ids.some((id) => keys.has(normalizeAppName(id)))
}

export function evaluateCuaCall(call: CuaPolicyCall, ctx: CuaPolicyContext): CuaVerdict {
  const input = isInputCall(call)
  const named = namedApps(call.arguments)
  const resolved = [...(ctx.target === undefined ? [] : [ctx.target]), ...(ctx.targets ?? [])]
  const unresolved = resolved.some((app) => app === null)
  const known = [...named, ...resolved.filter((app): app is TargetApp => app !== null)]
  const scoped = (ctx.allowedApps?.length ?? 0) > 0
  const browsers = ctx.allowBrowsers ?? browsersAllowedHere()
  const blocked = (app: AppIdentity) => blockedBrowser(app, browsers)

  if (known.some(isOwnApp)) return refuse(OWN_APP)
  if (known.some(isSensitiveApp)) return refuse(SENSITIVE)
  if (input && ctx.mode !== 'control') return refuse(OBSERVE)
  if (call.code !== undefined && scoped) return refuse(CODE_SCOPED)
  if (isChromeTool(call.tool)) {
    const chrome = { bundleId: 'com.google.Chrome', name: 'Google Chrome' }

    return scoped && !inAllowed(chrome, ctx.allowedApps ?? [])
      ? refuse(OUTSIDE_ALLOWED)
      : { allow: true }
  }

  if (known.some(blocked)) return refuse(BROWSER_PAGE)
  const targeted = hasTarget(call.arguments)
  const capturesScreen = !input && !NO_SCREEN.has(call.tool ?? '')

  // Fail closed: a target whose app is not proven never runs.
  if (unresolved || windowWithoutProcess(call.arguments)) return refuse(UNPROVEN)
  if (!targeted && !NO_SCREEN.has(call.tool ?? '')) {
    // Untargeted input and JavaScript land on the app in front, and a capture shows it.
    // The list of windows shows none of them, so the app in front does not matter to it: the
    // person usually asks from Mexerica itself, and Windows never tells which one it is.
    if (call.tool !== 'list_windows') {
      if (!ctx.frontmost && !ctx.target) return refuse(UNPROVEN)
      if (ctx.frontmost && isOwnApp(ctx.frontmost)) return refuse(OWN_APP)
      if (ctx.frontmost && blocked(ctx.frontmost)) return refuse(BROWSER_PAGE)
      if (ctx.frontmost && isSensitiveApp(ctx.frontmost)) return refuse(SENSITIVE)
    }
    if (scoped && capturesScreen) return refuse(WHOLE_SCREEN)
  }
  if (scoped && (targeted || input) && call.code === undefined) {
    if (
      unresolved ||
      known.length === 0 ||
      !known.every((app) => inAllowed(app, ctx.allowedApps ?? []))
    )
      return refuse(OUTSIDE_ALLOWED)
  }

  return { allow: true }
}

export type CuaPolicyDeps = {
  /** The apps this session may reach; absent or empty leaves the list off. */
  allowedApps?: () => readonly string[] | undefined
  resolvePid?: (pid: number) => Promise<AppIdentity | null>
  frontmost?: () => Promise<AppIdentity | null>
}

/** A list the server sent; entries that are not names never widen it. */
export function sentAllowedApps(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined
  const names = value.filter((entry): entry is string => typeof entry === 'string' && entry !== '')

  return names.length ? names : ['\u0000']
}

export type CuaCallPolicy = (call: CuaPolicyCall) => Promise<CuaVerdict>

const settle = <T>(work: () => Promise<T | null>): Promise<T | null> =>
  work().then(
    (value) => value ?? null,
    () => null,
  )

/** The gate the agent's Computer Use host runs before a call reaches the driver. */
export function cuaCallPolicy(deps: CuaPolicyDeps = {}): CuaCallPolicy {
  const resolvePid = deps.resolvePid ?? appOfPid
  const frontmost = deps.frontmost ?? frontmostApp

  return async (call) => {
    const pids = targetPids(call.arguments)
    const targets = await Promise.all(
      pids.map(async (pid) => {
        const app = await settle(() => resolvePid(pid))

        return app && { ...app, pid }
      }),
    )
    const front =
      !isChromeTool(call.tool) && !hasTarget(call.arguments) ? await settle(frontmost) : undefined

    return evaluateCuaCall(call, {
      mode: cuaModeOf(call),
      allowedApps: deps.allowedApps?.() ?? sentAllowedApps(call.allowedApps),
      targets,
      frontmost: front,
    })
  }
}

function run(command: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(command, args, { timeout: 2_000, encoding: 'utf8' }, (error, stdout) => {
      if (error) reject(new Error(error.message))
      else resolve(stdout)
    })
  })
}

/** The executable behind a process id, read from the system's process list. */
export async function appOfPid(
  pid: number,
  platform: NodeJS.Platform = process.platform,
): Promise<AppIdentity | null> {
  if (platform === 'win32') {
    const line = (await run('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'])).trim()
    const image = /^"([^"]+)"/.exec(line)?.[1]

    return image ? { path: image } : null
  }
  const path = (await run('ps', ['-p', String(pid), '-o', 'comm='])).trim()

  return path ? { path } : null
}

/** The app in front on a Mac, with its localised name; unknown elsewhere. */
export async function frontmostApp(
  platform: NodeJS.Platform = process.platform,
): Promise<AppIdentity | null> {
  if (platform !== 'darwin') return null
  const front = (await run('lsappinfo', ['front'])).trim()

  if (!front) return null
  const info = await run('lsappinfo', ['info', '-only', 'bundleid', '-only', 'name', front])
  const bundleId = /"CFBundleIdentifier"="([^"]*)"/.exec(info)?.[1]
  const name = /"(?:LSDisplayName|CFBundleName)"="([^"]*)"/.exec(info)?.[1]

  return bundleId || name ? { bundleId, name } : null
}
