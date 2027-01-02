// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 434] -- The own-app page check sits with the other browser checks. */
import { isProbed } from './surface-probe.ts'
import {
  canCapture,
  isActionIntent,
  isSkybergaGrant,
} from '../../../../../../packages/skyberga/src/v1.2.ts'
import type {
  BrowserBinding,
  CuaGateResult,
  SkybergaGrant,
} from '../../../../../../packages/skyberga/src/v1.2.ts'

import {
  TypedLineTracker,
  bank,
  destructive,
  isShellSurface,
  isSurfaceIdentity,
  isTerminal,
  matchesProtectedApp,
  normalize,
  safeExec,
  systemApps,
} from './surface-policy.ts'
import { isBrowserApp, isOwnSurface, isOwnWebPage } from '../../../mexerica/own-desktop.ts'
import {
  blocksBrowserWrite,
  browserNavigationKey,
  browserTextRisk,
  isExecutionSurface,
} from './browser-execution.ts'
import { isQuickShortcut } from './quick-input.ts'
import { keyEffect } from './typed-guard-keys.ts'
import type { LivePointPaste } from './point-reply.ts'
export {
  isSurfaceIdentity,
  isTerminal,
  matchesProtectedApp,
  sameSurface,
} from './surface-policy.ts'

const ALLOWED = Object.freeze({ kind: 'allowed' } as const)
const DENIED = Object.freeze({ kind: 'policy_denied', status: 403 } as const)
const BUSY = Object.freeze({ kind: 'busy_human', status: 409 } as const)
const OFFLINE = Object.freeze({ kind: 'comm_error' } as const)

export type SurfaceIdentity = {
  windowId: number
  appPid: number
  /** Stable, unredacted identity available from trusted metadata before AX or pixel capture. */
  identity: string
}
export type WindowAddress = Pick<SurfaceIdentity, 'appPid' | 'windowId'>
export type Surface = SurfaceIdentity & {
  bundleId: string
  appName: string
  windowTitle: string
  /** The pages a browser window shows, as the browser itself reports them. */
  pages?: unknown
  pageTakesExecution?: boolean
  pageTimedOut?: boolean
  /** The helper proved this run of the app is Apple's Notes or TextEdit: its titles are the person's words. */
  noteApp?: boolean
  /** When its app started, and the helper's number for the tab in it, for crops. */
  startTime?: string
  tab?: string
  /** A password field had the keyboard when the window was looked at. */
  secureInput?: boolean
  category: 'ordinary' | 'credentials' | 'finance' | 'privacy' | 'unknown'
  focused: boolean
}
export type GuardHealth = { tapActive: boolean; secureInput: boolean; human: boolean }
export type CaptureSurface = SurfaceIdentity & Partial<Pick<Surface, 'bundleId' | 'appName'>>
export type CaptureAdmission =
  { kind: 'allowed'; surface: CaptureSurface } | Exclude<CuaGateResult, { kind: 'allowed' }>
const nativeReads = ['get_window_state', 'list_windows', 'list_apps', 'get_guide'] as const

type NativeRead = (typeof nativeReads)[number]
type LegacyScope = { grant: SkybergaGrant; turnId: string }
export type LegacyRequest =
  | (LegacyScope & { route: 'local_exec'; operation: 'exec'; command: string })
  | (LegacyScope & { route: 'local_cua'; operation: NativeRead; intent: unknown })
  | (LegacyScope & { route: 'local_browser'; operation: 'get_browser_state'; intent: unknown })

export function isLegacyRequest(value: unknown): value is LegacyRequest {
  if (
    !value ||
    typeof value !== 'object' ||
    (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)
  )
    return false
  const request = value as Record<string, unknown>
  const { route, operation, grant, turnId, command, intent } = request
  const keys = [
    'route',
    'operation',
    'grant',
    'turnId',
    route === 'local_exec' ? 'command' : 'intent',
  ]

  if (
    Reflect.ownKeys(request).length !== keys.length ||
    !keys.every((key) => Object.hasOwn(request, key)) ||
    !isSkybergaGrant(grant) ||
    typeof turnId !== 'string' ||
    !/^[a-zA-Z0-9._:-]{1,128}$/.test(turnId)
  )
    return false
  if (route === 'local_exec')
    return (
      operation === 'exec' &&
      grant.mode === 'act' &&
      typeof command === 'string' &&
      command.length > 0 &&
      command.length <= 8192
    )
  if (!isActionIntent(intent) || !sameGrant(grant, intent.grant)) return false
  if (route === 'local_cua')
    return nativeReads.some((read) => operation === read) && intent.action === 'show'

  return (
    route === 'local_browser' &&
    operation === 'get_browser_state' &&
    intent.action === 'get_browser_state'
  )
}

export type SafetyDependencies = {
  enabled: () => boolean
  currentGrant: () => SkybergaGrant | null
  health: () => GuardHealth
  surface: (target?: WindowAddress) => Surface | null
  probe?: (signal: AbortSignal, target?: WindowAddress) => Promise<Surface | null>
  mandatoryApps?: () => readonly string[]
  userForbiddenApps?: () => readonly string[]
  browserAllowed: (binding: BrowserBinding, grant: SkybergaGrant, windowId: number) => boolean
  /** The page a browser window shows, told by the browser and never by the title; null when unproven. */
  browserPage?: (surface: Surface) => string | null
  hadSurfaceRead: (grant: SkybergaGrant, turnId: string) => boolean
  /** A trusted, single-use grant for these exact bytes and turn. */
  consumeExecApproval: (grant: SkybergaGrant, turnId: string, command: string) => boolean
}

export function sameGrant(a: SkybergaGrant, b: SkybergaGrant): boolean {
  return (
    a.sessionId === b.sessionId &&
    a.generation === b.generation &&
    a.deviceId === b.deviceId &&
    a.userId === b.userId &&
    a.conversationId === b.conversationId &&
    a.mode === b.mode
  )
}

/** The window a background step was told to use, which may be behind another one. */
const covered = (grant: SkybergaGrant, seen: Surface | null | undefined, behind: boolean) =>
  behind && grant.mode === 'background' && seen ? seen : undefined

export class SafetyGate {
  private readonly deps: SafetyDependencies
  readonly typedLine = new TypedLineTracker()
  constructor(deps: SafetyDependencies) {
    this.deps = deps
  }
  private restricted(surface: Surface) {
    const page = isBrowserApp(surface) ? this.deps.browserPage?.(surface) : undefined

    return {
      page,
      systemForbidden:
        isOwnSurface(surface, page) ||
        surface.category !== 'ordinary' ||
        matchesProtectedApp(systemApps, surface) ||
        matchesProtectedApp(this.deps.mandatoryApps?.() ?? [], surface) ||
        bank.test(normalize(surface.appName + ' ' + surface.windowTitle)),
      userForbidden: matchesProtectedApp(this.deps.userForbiddenApps?.() ?? [], surface),
    }
  }

  /** Separate facts from permission so Point & Ask can report the specific blocker. */
  pointPasteTarget(): LivePointPaste | null {
    const { secureInput, tapActive, human } = this.deps.health()
    const surface = this.deps.surface()

    if (
      !isSurfaceIdentity(surface) ||
      ![secureInput, tapActive, human, surface.focused].every((value) => typeof value === 'boolean')
    )
      return null
    const { systemForbidden, userForbidden, page } = this.restricted(surface)

    return {
      currentWindow: {
        appPid: surface.appPid,
        windowId: surface.windowId,
        surfaceIdentity: surface.identity,
      },
      targetProtected:
        systemForbidden ||
        userForbidden ||
        isTerminal(surface) ||
        isExecutionSurface(surface, page),
      sensitiveInput: secureInput || surface.secureInput === true,
      allowed: this.deps.enabled() && tapActive && !human && surface.focused,
    }
  }

  /**
   * Surface facts are trusted metadata only. Call before requesting AX, geometry or pixels.
   * `seen` is the window the caller has just looked at; without it, the gate looks itself.
   * `behind`: in the background that window may be covered by another one.
   */
  capture(grant: SkybergaGrant, seen?: Surface | null, behind = false): CaptureAdmission {
    const admitted = this.inspect(grant, covered(grant, seen, behind), seen)

    if (admitted.kind !== 'allowed') return admitted
    const { windowId, appPid, identity, bundleId, appName } = admitted.surface

    return { kind: 'allowed', surface: { windowId, appPid, identity, bundleId, appName } }
  }

  /**
   * Opening an app or a site reads and drives no window, so whatever is in front stays as it is:
   * none, Mexerica itself or a protected one.
   */
  open(grant: SkybergaGrant): CuaGateResult {
    try {
      return this.idle(grant) ? ALLOWED : this.inspect(grant)
    } catch {
      return OFFLINE
    }
  }

  /**
   * What the browser itself asks over a page, which hides the address of that page meanwhile: the
   * `site` it asks about stands for it.
   */
  prompt(grant: SkybergaGrant, site?: string): CuaGateResult {
    try {
      const current = this.deps.currentGrant()

      if (!this.deps.enabled() || !isSkybergaGrant(grant) || !current || !sameGrant(current, grant))
        return DENIED
      const { secureInput, tapActive } = this.deps.health()
      const surface = this.deps.surface()

      if (!tapActive || secureInput || !isSurfaceIdentity(surface) || !surface.focused)
        return OFFLINE
      if (surface.secureInput) return OFFLINE
      const names = [surface.appName, surface.windowTitle, site?.replaceAll('.', ' ') ?? '']
      const apps = [
        ...systemApps,
        ...(this.deps.mandatoryApps?.() ?? []),
        ...(this.deps.userForbiddenApps?.() ?? []),
      ]

      return surface.category !== 'ordinary' ||
        matchesProtectedApp(apps, surface) ||
        bank.test(normalize(names.join(' '))) ||
        (site !== undefined && isOwnWebPage('https://' + site + '/'))
        ? DENIED
        : ALLOWED
    } catch {
      return OFFLINE
    }
  }

  /** The session may act now, whatever is on the screen. */
  private idle(grant: SkybergaGrant): boolean {
    const current = this.deps.currentGrant()
    const { secureInput, tapActive, human } = this.deps.health()

    return (
      this.deps.enabled() &&
      isSkybergaGrant(grant) &&
      current !== null &&
      sameGrant(current, grant) &&
      tapActive &&
      !secureInput &&
      !human
    )
  }

  private inspect(grant: SkybergaGrant, backgroundTarget?: WindowAddress, seen?: Surface | null) {
    try {
      const current = this.deps.currentGrant()

      if (!this.deps.enabled() || !isSkybergaGrant(grant) || !current || !sameGrant(current, grant))
        return DENIED
      const { secureInput, tapActive, human } = this.deps.health()

      if (!tapActive || secureInput) return OFFLINE
      if (human) return BUSY
      const surface = seen === undefined ? this.deps.surface(backgroundTarget) : seen

      if (!isSurfaceIdentity(surface)) return OFFLINE
      // The helper at rest may not have told it yet.
      if (surface.secureInput) return OFFLINE
      if (surface.pageTimedOut === true && isBrowserApp(surface)) return OFFLINE
      if (!backgroundTarget && !surface.focused) return DENIED
      const { page, ...restrictions } = this.restricted(surface)

      if (!canCapture({ ...restrictions, secureInput, tapActive })) return DENIED

      return { ...ALLOWED, surface, page }
    } catch {
      return OFFLINE
    }
  }

  async review(value: unknown, signal: AbortSignal): Promise<CuaGateResult> {
    if (signal.aborted || !isActionIntent(value)) return DENIED
    if (!this.deps.probe || !isProbed(value.grant.mode)) return this.action(value)
    try {
      const target = value.grant.mode === 'background' ? value.target : undefined
      const seen = this.idle(value.grant) ? await this.deps.probe(signal, target) : null

      return signal.aborted ? DENIED : this.checkAction(value, seen)
    } catch {
      return OFFLINE
    }
  }

  action(value: unknown): CuaGateResult {
    return this.checkAction(value)
  }

  private checkAction(value: unknown, seen?: Surface | null): CuaGateResult {
    try {
      if (!isActionIntent(value)) return DENIED
      const target = value.grant.mode === 'background' ? value.target : undefined
      const admitted = this.inspect(value.grant, target, seen)

      if (admitted.kind !== 'allowed') return admitted
      const { surface, page } = admitted

      if (surface.appPid !== value.target.appPid || surface.windowId !== value.target.windowId)
        return DENIED
      if (isTerminal(surface) && value.action !== 'show') return DENIED
      if (blocksBrowserWrite(value, surface, page)) return DENIED
      const typing = value.action === 'type_text' || value.action === 'browser_type'
      const textRisk = page && !value.browser ? browserTextRisk : destructive

      if (
        typing &&
        this.typedLine.isDenied(value.target, value.args.text, textRisk, isShellSurface(surface))
      )
        return DENIED
      if (
        value.browser &&
        (isOwnWebPage(value.browser.url) ||
          bank.test(normalize(new URL(value.browser.url).hostname.replaceAll('.', ' '))) ||
          !this.deps.browserAllowed(value.browser, value.grant, surface.windowId))
      )
        return DENIED
      if (value.action === 'browser_navigate') {
        const destination = new URL(value.args.url)

        if (
          destination.origin !== value.browser.origin ||
          bank.test(normalize(destination.hostname.replaceAll('.', ' ')))
        )
          return DENIED
      }

      return ALLOWED
    } catch {
      return OFFLINE
    }
  }

  /** A Live key for the front window follows the same rules as text typed there. */
  key(
    grant: SkybergaGrant,
    keys: string,
    target: WindowAddress,
    seen?: Surface | null,
    behind = false,
  ): CuaGateResult {
    try {
      const admitted = this.inspect(grant, covered(grant, seen, behind), seen)

      if (admitted.kind !== 'allowed') return admitted
      const { surface, page } = admitted

      if (surface.appPid !== target.appPid || surface.windowId !== target.windowId) return DENIED
      if (isTerminal(surface)) return isQuickShortcut(keys) ? ALLOWED : DENIED
      if (isExecutionSurface(surface, page)) return browserNavigationKey(keys) ? ALLOWED : DENIED
      const { types } = keyEffect(keys)
      const textRisk = page ? browserTextRisk : destructive

      return types !== undefined &&
        this.typedLine.isDenied(target, types, textRisk, isShellSurface(surface))
        ? DENIED
        : ALLOWED
    } catch {
      return OFFLINE
    }
  }

  /** After a key left for the window; `certain` is false when it may not have arrived. */
  recordKey(keys: string, target: WindowAddress, certain: boolean, behind = false): void {
    this.typedLine.recordKey(target, keys, certain, () => {
      const surface = this.deps.surface(behind ? target : undefined)
      const same = surface?.appPid === target.appPid && surface.windowId === target.windowId

      return !same || isShellSurface(surface)
    })
  }

  /** Use before a legacy route can dispatch, even if its own Full Access check passed. */
  legacy(request: unknown): CuaGateResult {
    try {
      if (!isLegacyRequest(request)) return DENIED
      const admitted = this.capture(request.grant)

      if (admitted.kind !== 'allowed') return admitted
      if (request.route !== 'local_exec') return this.action(request.intent)
      if (!safeExec(request.command) || destructive(request.command)) return DENIED
      if (
        this.deps.hadSurfaceRead(request.grant, request.turnId) &&
        !this.deps.consumeExecApproval(request.grant, request.turnId, request.command)
      )
        return DENIED

      return ALLOWED
    } catch {
      return OFFLINE
    }
  }
}
