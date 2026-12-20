// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { isExecutionMode } from '../../../../../../packages/skyberga/src/v1.2.ts'
import type {
  ActionIntent,
  BrowserBinding,
  SkybergaGrant,
} from '../../../../../../packages/skyberga/src/v1.2.ts'
import { listProcesses, proveChromeEndpoint } from './browser-endpoint.ts'
import type { BrowserProof, Endpoint, ProcessRow } from './browser-endpoint.ts'
export { proveChromeEndpoint } from './browser-endpoint.ts'
import { sameGrant } from './safety-gate.ts'

type Binding = { pid: number; windowId: number; method: 'exact'; browser: BrowserBinding }
const fail = (error: unknown, code: string) => (error as { code?: string })?.code === code

function isOrigin(value: string) {
  try {
    const url = new URL(value)

    return url.origin === value && (url.protocol === 'https:' || url.protocol === 'http:')
  } catch {
    return false
  }
}
type DriverBrowserOptions = {
  current: (grant: SkybergaGrant) => boolean
  attachment: (pid: number) => Binding | null
  hasProfileConsent: (grant: SkybergaGrant, binding: BrowserBinding) => boolean
  /**
   * Open the single direct driver with the supplied private browser profile root in its environment.
   * Keep the returned process handle reachable across failures, including failed browser_prepare.
   */
  driver: (profileRoot: string) => {
    pid: number
    alive: () => boolean
    prepare: (
      input: { session: string; allow_launch: true; profile: { mode: 'isolated_new' } },
      signal: AbortSignal,
    ) => Promise<{
      status: string
      prepared_pid?: number
      endpoint_ownership?: { method: string; owner_pid: number }
    }>
    /** Confirm that this owned executor has exited, including after SIGKILL. */
    retire: () => Promise<boolean>
  }
  inspect?: () => Promise<ProcessRow[]>
  prove?: BrowserProof
}

/** The Spike's browser_prepare route. The driver has no responsibility for cleaning up after its own death. */
export function createBrowserSupervisor(options: DriverBrowserOptions) {
  type Run = {
    root: string
    origin: string
    grant: SkybergaGrant
    driver: ReturnType<DriverBrowserOptions['driver']>
    pid?: number
    endpoint?: Endpoint
    signal: AbortSignal
    abort: () => void
    stopping?: Promise<boolean>
  }
  let live: Run | undefined
  let startup: Promise<Run | null> | undefined
  let cancelStartup = false
  const inspect = options.inspect ?? listProcesses
  const prove = options.prove ?? proveChromeEndpoint

  function owns(root: string, process: ProcessRow) {
    // The root is random, realpath-resolved and contains no regex or whitespace.
    return (
      process.command.includes(' --user-data-dir=' + root + '/') ||
      process.command.includes(' --database=' + root + '/')
    )
  }
  function stop(run: Run): Promise<boolean> {
    run.stopping ??= (async () => {
      try {
        if (!(await run.driver.retire())) return false
        // Every launch occurs below this exclusively owned cookie/profile root.
        for (let sweep = 0; sweep < 75; sweep++) {
          const victims = (await inspect()).filter((row) => owns(run.root, row))

          if (!victims.length) {
            await rm(run.root, { recursive: true, force: true, maxRetries: 2 })
            run.signal.removeEventListener('abort', run.abort)
            if (live === run) live = undefined

            return true
          }
          for (const victim of victims) {
            if (victim.pid <= 1 || victim.pid === process.pid) return false
            try {
              process.kill(victim.pid, 'SIGKILL')
            } catch (error) {
              if (!fail(error, 'ESRCH')) return false
            }
          }
          await delay(25)
        }
      } catch {
        // Keep the root and lock for a subsequent recovery attempt.
      }

      return false
    })()

    return run.stopping.then((ok) => {
      if (!ok) run.stopping = undefined

      return ok
    })
  }
  async function interrupt() {
    cancelStartup = true
    if (startup) await startup

    return !live || stop(live)
  }
  const exact = (a: BrowserBinding, b: BrowserBinding) =>
    a.tab_id === b.tab_id &&
    a.target_id === b.target_id &&
    a.origin === b.origin &&
    a.url === b.url &&
    a.mutation_allowed === b.mutation_allowed &&
    a.profile?.authenticated === b.profile.authenticated &&
    (!a.profile.authenticated ||
      (b.profile.authenticated && a.profile.authorizationId === b.profile.authorizationId))

  function owned(grant: SkybergaGrant, origin: string) {
    const run = live

    if (
      !run?.pid ||
      !run.driver.alive() ||
      run.stopping ||
      run.signal.aborted ||
      run.origin !== origin ||
      !sameGrant(run.grant, grant) ||
      !options.current(grant)
    )
      return null
    const proof = prove(run.root, run.pid, run.driver.pid)

    if (
      !proof ||
      !run.endpoint ||
      proof.profile !== run.endpoint.profile ||
      proof.port !== run.endpoint.port ||
      proof.socketPath !== run.endpoint.socketPath
    )
      return null

    return run
  }

  return {
    ownedPid: (grant: SkybergaGrant, origin: string) => owned(grant, origin)?.pid,
    async start(grant: SkybergaGrant, origin: string, signal: AbortSignal) {
      if (live || startup || signal.aborted || !options.current(grant) || !isOrigin(origin))
        return false
      cancelStartup = false
      startup = (async () => {
        const { realpath } = await import('node:fs/promises')
        const root = await mkdtemp(join(await realpath(tmpdir()), 'mexerica-skyberga-driver-'))

        try {
          if (cancelStartup || signal.aborted || !options.current(grant) || /\s/.test(root)) {
            await rm(root, { recursive: true, force: true })

            return null
          }
          const run: Run = {
            root,
            origin,
            grant: structuredClone(grant),
            driver: options.driver(root),
            signal,
            abort: () => {
              void stop(run)
            },
          }

          live = run
          signal.addEventListener('abort', run.abort, { once: true })

          return run
        } catch {
          await rm(root, { recursive: true, force: true })

          return null
        }
      })().catch(() => null)
      const run = await startup

      startup = undefined
      if (!run) return false
      try {
        if (cancelStartup || signal.aborted || !options.current(grant)) {
          await stop(run)

          return false
        }
        const prepared = await run.driver.prepare(
          { session: grant.sessionId, allow_launch: true, profile: { mode: 'isolated_new' } },
          signal,
        )
        const owner = (await inspect()).find((row) => row.pid === prepared.prepared_pid)

        if (
          !run.stopping &&
          !cancelStartup &&
          !signal.aborted &&
          options.current(grant) &&
          owner &&
          owner.parent === run.driver.pid &&
          owns(run.root, owner) &&
          prepared.status === 'ok' &&
          prepared.endpoint_ownership?.method === 'spawned_by_driver' &&
          prepared.endpoint_ownership.owner_pid === owner.pid
        ) {
          const endpoint = prove(run.root, owner.pid, run.driver.pid)

          if (endpoint) {
            run.endpoint = endpoint
            run.pid = owner.pid

            return true
          }
        }
      } catch {
        /* Cleanup the private root without relying on a successful RPC reply. */
      }
      await stop(run)

      return false
    },
    /** Whether this process is the supervised browser, whose pages Skyberga must classify. */
    runs: (appPid: number) => !!live?.pid && live.pid === appPid,
    /** The page of the supervised browser's bound window, from its exact binding; null otherwise. */
    pageOf(appPid: number, windowId: number): string | null {
      if (!live?.pid || live.pid !== appPid) return null
      const bound = options.attachment(live.pid)

      return bound?.method === 'exact' && bound.pid === appPid && bound.windowId === windowId
        ? bound.browser.url
        : null
    },
    allows(binding: BrowserBinding, grant: SkybergaGrant, windowId?: number, appPid?: number) {
      const run = owned(grant, binding.origin)

      if (!run?.pid) return false
      const bindingNow = options.attachment(run.pid)

      return (
        !!bindingNow &&
        bindingNow.pid === run.pid &&
        (appPid === undefined || appPid === run.pid) &&
        bindingNow.method === 'exact' &&
        (windowId === undefined || windowId === bindingNow.windowId) &&
        exact(binding, bindingNow.browser) &&
        (!binding.profile.authenticated || options.hasProfileConsent(grant, binding))
      )
    },
    beforeWrite(intent: ActionIntent) {
      return (
        !!intent.browser &&
        (intent.browser.url !== 'about:blank' ||
          (intent.action === 'browser_navigate' &&
            intent.args.url === intent.browser.origin + '/')) &&
        this.allows(intent.browser, intent.grant, intent.target.windowId, intent.target.appPid) &&
        (intent.action === 'get_browser_state' ||
          (isExecutionMode(intent.grant.mode) &&
            intent.browser.mutation_allowed &&
            (intent.action !== 'browser_navigate' ||
              new URL(intent.args.url).origin === intent.browser.origin)))
      )
    },
    interrupt,
  }
}
