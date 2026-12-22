// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type {
  ActionIntent,
  BrowserBinding,
  SkybergaGrant,
} from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { CuaHost } from '../../local-runtime/cua-host.ts'
import { driverRecord, exactAttachment, samePage, semanticRef } from './browser-attachment.ts'
import type { Attachment } from './browser-attachment.ts'
import { createBrowserSupervisor } from './browser-supervisor.ts'
import { atomicDriverCall } from './action-runner.ts'
import type { createActionRunner } from './action-runner.ts'
import { isFreshGeometry } from './geometry.ts'
import { isSurfaceIdentity } from './safety-gate.ts'
import type { Surface, WindowAddress } from './safety-gate.ts'

type Runner = Parameters<typeof createActionRunner>[0]
type Supervisor = Parameters<typeof createBrowserSupervisor>[0]
type Options = Pick<Supervisor, 'current' | 'inspect' | 'prove'> & {
  launch: (root: string) => Pick<CuaHost, 'child' | 'run' | 'close'>
  surface: (target?: WindowAddress) => Surface | null
}

export function createBrowserHost({ launch, surface, ...options }: Options) {
  let executor: ReturnType<typeof launch> | undefined
  let bound: Attachment | undefined
  const browser = createBrowserSupervisor({
    ...options,
    attachment: (pid) => (bound?.pid === pid ? bound : null),
    hasProfileConsent: () => false,
    driver(root) {
      const host = launch(root)

      executor = host
      bound = undefined

      return {
        pid: host.child.pid ?? -1,
        alive: () => host.child.exitCode === null && host.child.signalCode === null,
        async prepare(args, signal) {
          const result = driverRecord(
            await host.run(
              {
                session: args.session,
                turn: args.session,
                tool: 'browser_prepare',
                arguments: args,
              },
              signal,
              async () => false,
            ),
          )

          return (result ?? { status: 'failed' }) as { status: string }
        },
        async retire() {
          if (executor === host) {
            executor = undefined
            bound = undefined
          }
          await host.close()

          return host.child.exitCode !== null || host.child.signalCode !== null
        },
      }
    },
  })

  async function bind(
    grant: SkybergaGrant,
    origin: string,
    signal: AbortSignal,
    windowId?: number,
    initial = false,
  ) {
    const host = executor
    const pid = browser.ownedPid(grant, origin)

    if (!host || !pid || signal.aborted) return null
    const target = windowId && grant.mode === 'background' ? { windowId, appPid: pid } : undefined
    const sample = surface(target)

    if (
      !isSurfaceIdentity(sample) ||
      sample.appPid !== pid ||
      sample.bundleId !== 'com.google.Chrome' ||
      (!target && !sample.focused) ||
      (windowId !== undefined && sample.windowId !== windowId)
    )
      return null
    const session = grant.sessionId
    const allowed = () =>
      !signal.aborted && executor === host && browser.ownedPid(grant, origin) === pid
    const reply = await host.run(
      {
        session,
        turn: session,
        tool: 'get_browser_state',
        arguments: { session, pid, window_id: sample.windowId, include_screenshot: false },
      },
      signal,
      async () => false,
      allowed,
    )
    const after = surface(target)

    if (
      !allowed() ||
      !after ||
      after.identity !== sample.identity ||
      after.appPid !== pid ||
      after.windowId !== sample.windowId ||
      (!target && !after.focused)
    )
      return null

    return exactAttachment(pid, sample.windowId, origin, driverRecord(reply), initial)
  }

  async function prepareBrowser(grant: SkybergaGrant, origin: string, signal: AbortSignal) {
    const initial = !browser.ownedPid(grant, origin)

    if (initial && !(await browser.start(grant, origin, signal))) return null
    const host = executor
    const fresh = await bind(grant, origin, signal, undefined, initial).catch(() => null)

    if (!fresh) {
      if (host === executor) await browser.interrupt()

      return null
    }
    bound = fresh

    return structuredClone(fresh)
  }

  async function refresh(
    grant: SkybergaGrant,
    b: BrowserBinding,
    signal: AbortSignal,
    windowId?: number,
  ) {
    const previous = bound

    if (!previous || !browser.allows(b, grant, windowId)) return false
    const fresh = await bind(
      grant,
      b.origin,
      signal,
      previous.windowId,
      previous.browser.url === 'about:blank',
    )

    if (previous !== bound) return false
    bound = fresh ?? undefined
    if (!fresh || !browser.allows(b, grant, previous.windowId)) {
      bound = undefined

      return false
    }

    return true
  }

  async function page(intent: ActionIntent, signal: AbortSignal) {
    const session = intent.grant.sessionId
    const host = executor
    const b = intent.browser
    const allowed = () => !signal.aborted && host === executor && browser.beforeWrite(intent)

    if (!host || !b || !allowed()) return null
    const reply = await host.run(
      {
        session,
        turn: session,
        tool: 'get_browser_state',
        arguments: {
          session,
          tab_id: b.tab_id,
          target_id: b.target_id,
          include_screenshot: false,
          snapshot_format: 'semantic_v2',
        },
      },
      signal,
      async () => false,
      allowed,
    )
    const result = driverRecord(reply)

    return allowed() && samePage(result, b) ? result : null
  }
  const prepare: NonNullable<Runner['prepareBrowserAction']> = (
    intent,
    signal,
    expiresAt,
    control,
  ) => {
    const b = intent.browser
    const host = executor

    if (!host || !browser.beforeWrite(intent)) return null
    const { grant, target } = intent
    const session = grant.sessionId
    const allowed = () =>
      !signal.aborted &&
      executor === host &&
      browser.beforeWrite(intent) &&
      isFreshGeometry(expiresAt, performance.now())
    let dispatched = false
    let attempted = false

    return {
      child: host.child,
      discard: () => {},
      async write(stillAllowed) {
        if (attempted) return null
        attempted = true
        if (!stillAllowed() || !(await refresh(grant, b, signal, target.windowId)) || !allowed())
          return null
        let ref: string | undefined

        if (intent.action === 'browser_click' || intent.action === 'browser_type') {
          ref = semanticRef(await page(intent, signal), intent, control)
          if (!ref) return null
        }
        const exact = atomicDriverCall(intent, '', ref)

        if (!exact || !allowed()) return null

        return driverRecord(
          await host.run(
            { session, turn: session, tool: exact.tool, arguments: exact.args },
            signal,
            async () => false,
            () => {
              dispatched = stillAllowed() && allowed()

              return dispatched
            },
          ),
        )
      },
      async verify(receipt) {
        if (!dispatched) return 'not_dispatched'
        if (!receipt || typeof receipt !== 'object' || signal.aborted) return 'unknown'
        if (intent.action === 'get_browser_state')
          return samePage(receipt, b) ? 'verified' : 'unknown'
        if (intent.action === 'browser_navigate') {
          const next = await bind(grant, b.origin, signal, target.windowId)

          if (
            !next ||
            !next.browser.mutation_allowed ||
            next.browser.tab_id !== b.tab_id ||
            next.browser.target_id !== b.target_id ||
            next.browser.url !== intent.args.url ||
            Reflect.get(receipt, 'url') !== next.browser.url ||
            Reflect.get(receipt, 'status') !== 'ok'
          )
            return 'unknown'
          bound = next

          return 'verified'
        }

        return Reflect.get(receipt, 'status') === 'ok' &&
          Reflect.get(receipt, 'effect') === 'confirmed' &&
          (await page(intent, signal))
          ? 'verified'
          : { verification: 'unknown', evidence: {} }
      },
    }
  }

  return { browser, prepareBrowser, refresh, prepare }
}
