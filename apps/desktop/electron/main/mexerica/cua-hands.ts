/* eslint max-lines: ["error", 320] -- The life of the drivers of a conversation is kept in one place. */
// The hands of Computer Use on this computer (MEP-1818): one driver per conversation, started with
// the destination lock and only the apps the conversation has reached. A window is read and acted
// on through the same driver, because an element is known only to the one that read it. A new app
// restarts the driver with the longer list, and the elements read before are forgotten with it.
import { grantedAppOfPid, listedApp } from '../../mexerica/cua-app-identity.ts'
import { deliver } from '../../mexerica/cua-delivery.ts'
import { appRefusal, inFront } from '../../mexerica/cua-destination.ts'
import { localFile, planInput, UNVERIFIED } from '../../mexerica/cua-lock.ts'
import { seenWindow } from '../../mexerica/cua-seen.ts'
import { CuaHost, failed } from '../local-runtime/cua-host.ts'

import { lockFiles } from './cua-lock-files.ts'
import { CuaPlaces, rows, windowKey } from './cua-place.ts'

import type { GrantedApp, ListedApp } from '../../mexerica/cua-app-identity.ts'
import type { Action, AppGrant, InputPlan } from '../../mexerica/cua-lock.ts'
import type { SeenWindow } from '../../mexerica/cua-seen.ts'
import type {
  CuaCall,
  CuaElicitation,
  CuaToolResult,
  ServerConfig,
} from '../local-runtime/cua-host.ts'

type Args = Record<string, unknown>
type Host = Pick<CuaHost, 'run' | 'close'>
type Structured = CuaToolResult & { structuredContent?: Args }
export type HandsTurn = {
  call: CuaCall
  signal: AbortSignal
  elicit: (request: CuaElicitation) => Promise<boolean>
  allowed: () => boolean
  config: ServerConfig
  /** A read with no window, on the driver that can only look. */
  look: (tool: string, args: Args) => Promise<CuaToolResult>
}
export type HandsDeps = {
  host: (session: string, config: ServerConfig, onExit: () => void) => Host
  appOf: (pid: number, window: number) => Promise<GrantedApp | null>
  platform: NodeJS.Platform
  wait: (ms: number) => Promise<void>
}

const NOT_FOUND =
  'No installed app has this name, so nothing ran. Call list_apps and use the name or bundle_id it shows.'
const DOUBT =
  'The last typing in this app stopped midway, so nothing ran: a key or a click now could send half a text. Read its window with get_window_state, correct the field with set_value, then go on.'
const NOT_ALLOWED = 'The person did not allow this app in this conversation, so nothing ran.'
const NO_FILES_HERE =
  'On Windows launch_app only opens the app, so nothing ran. Open it without urls, then use its own Open command.'

const structured = (result: CuaToolResult): Args => (result as Structured).structuredContent ?? {}
const grantKey = (grant: AppGrant) => JSON.stringify(grant)

const OUTSIDE = 'outside the capability manifest'

export class CuaHands {
  private host: Host | undefined
  /**
   * On Windows, the driver that opened the last app. For some seconds it gives the front back to the
   * person when that app takes it, also when a text brought the app there: it ends before one goes in.
   */
  private opener: Host | undefined
  private queue: Promise<unknown> = Promise.resolve()
  private readonly grants = new Map<string, AppGrant>()
  private readonly agreedApps = new Set<string>()
  private readonly files = new Set<string>()
  private readonly seen = new Map<string, SeenWindow>()
  /** Apps where typing stopped midway; a read of the window shows what is there. */
  private readonly doubts = new Set<number>()
  private readonly session: string
  private readonly deps: HandsDeps

  constructor(session: string, deps: Partial<HandsDeps> = {}) {
    this.session = session
    this.deps = {
      host: (name, config, onExit) => new CuaHost(name, config, onExit),
      appOf: (pid, window) => grantedAppOfPid(pid, process.platform, undefined, window),
      platform: process.platform,
      wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      ...deps,
    }
  }

  /** One call at a time: a restart for a new app never lands in the middle of another call. */
  run(turn: HandsTurn): Promise<CuaToolResult> {
    const result = this.queue.then(() => this.next(turn))

    this.queue = result.catch(() => {})

    return result
  }

  async close(): Promise<void> {
    await Promise.all([this.restart(), this.opener?.close()])
  }

  private async restart(): Promise<void> {
    const { host } = this

    this.forget(host)
    await host?.close()
  }

  private async next(turn: HandsTurn): Promise<CuaToolResult> {
    if (!turn.allowed()) return failed('The call was cancelled before it ran.')
    if (turn.call.tool === 'get_window_state')
      return await this.read(turn, turn.call.arguments ?? {})
    const planned = planInput(turn.call)

    if ('refusal' in planned) return failed(planned.refusal)

    return planned.plan.kind === 'launch'
      ? await this.launch(turn, planned.plan.args)
      : await this.act(turn, planned.plan)
  }

  private async read(turn: HandsTurn, args: Args): Promise<CuaToolResult> {
    const app = await this.deps.appOf(Number(args.pid), Number(args.window_id))

    if (!app) return failed(UNVERIFIED)
    await this.reach([app.grant])
    // The whole tree comes back to this computer, so every element can be judged later.
    const { since: _since, screenshot_out_file: _file, tree_format: form, ...rest } = args
    const look = { ...rest, tree_format: 'both' }
    let result = await this.send(turn, 'get_window_state', look)

    // The driver may meet an app that has just opened before the system can name it, and then keeps
    // it out for good. The app is one of those allowed, so another driver looks at it once.
    if (result.isError && JSON.stringify(result.content).includes(OUTSIDE) && turn.allowed()) {
      await this.restart()
      result = await this.send(turn, 'get_window_state', look)
    }

    if (result.isError || args.include_accessibility_tree === false) return result
    this.doubts.delete(Number(args.pid))
    this.seen.set(
      windowKey(args.pid, args.window_id),
      seenWindow(
        structured(result),
        args.query === undefined && args.max_depth === undefined,
        this.deps.platform,
      ),
    )
    if (form === 'both' || form === 'elements') return result
    const { elements: _elements, tree_markdown: _tree, ...shown } = structured(result)

    return { ...result, structuredContent: shown } as CuaToolResult
  }

  private async launch(turn: HandsTurn, args: Args): Promise<CuaToolResult> {
    const target = listedApp(
      args,
      rows<ListedApp>(await turn.look('list_apps', {}), 'apps'),
      this.deps.platform,
    )

    if (!target) return failed(NOT_FOUND)
    const refused = appRefusal(target.app)

    if (refused) return failed(refused)
    if (!(await this.agreed(turn, target))) return failed(NOT_ALLOWED)
    const urls = (args.urls ?? []) as string[]

    if (urls.length && this.deps.platform === 'win32') return failed(NO_FILES_HERE)
    await this.reach(
      [target.grant],
      urls.map((url) => localFile(url)).filter((file): file is string => file !== null),
    )

    const opening = { ...target.launch, ...(urls.length ? { urls } : {}) }

    if (this.deps.platform !== 'win32') return await this.send(turn, 'launch_app', opening)
    await this.opener?.close()
    this.opener = this.start(turn.config)

    return await this.send(turn, 'launch_app', opening, this.opener)
  }

  private async act(
    turn: HandsTurn,
    plan: Extract<InputPlan, { kind: 'act' }>,
  ): Promise<CuaToolResult> {
    if (plan.actions.some(({ tool, pid }) => tool !== 'set_value' && this.doubts.has(pid)))
      return failed(DOUBT)
    const { appOf, platform } = this.deps
    const { observe, ...args } = plan.args
    const places = new CuaPlaces({ look: turn.look, appOf, platform, seen: this.seen, batch: args })
    const judged = await places.judge(plan.actions)

    if ('refusal' in judged) return failed(judged.refusal)
    for (const app of judged.apps) if (!(await this.agreed(turn, app))) return failed(NOT_ALLOWED)
    await this.reach(judged.apps.map(({ grant }) => grant))
    if (plan.actions.some((action) => inFront(action, args))) await this.opener?.close()
    const { result: done, doubt } = await deliver<CuaToolResult>(
      { tool: plan.tool, args, actions: plan.actions },
      {
        platform,
        front: (action) => inFront(action, args),
        send: (tool, sent) => this.send(turn, tool, sent),
        refusal: async (actions) => {
          const again = await places.judge(actions)

          return 'refusal' in again ? again.refusal : undefined
        },
        still: (action) => places.still(action),
        answers: (action) => places.answers(action),
        field: (action) => places.field(action),
        raise: async ({ pid, window_id }) =>
          !(await this.send(turn, 'bring_to_front', { pid, window_id })).isError,
        wait: this.deps.wait,
        now: () => performance.now(),
      },
    )

    if (doubt) this.doubts.add(doubt.pid)

    return observe && typeof observe === 'object'
      ? await this.after(turn, plan.actions, observe as Args, done)
      : done
  }

  /** The look a batch asked for at its end, read here so its elements are known too. */
  private async after(
    turn: HandsTurn,
    actions: readonly Action[],
    observe: Args,
    done: CuaToolResult,
  ): Promise<CuaToolResult> {
    const last = actions.at(-1)

    if (!last || !turn.allowed() || done.uncertainExecution) return done
    const look = await this.read(turn, {
      include_screenshot: false,
      ...observe,
      pid: last.pid,
      window_id: last.window_id,
    })

    return { ...done, content: [...done.content, ...look.content] }
  }

  /** The card before each app, once per turn: who asks changes, and the server answers for each. */
  private async agreed(turn: HandsTurn, { app, grant }: GrantedApp): Promise<boolean> {
    const key = `${turn.call.turn}:${grantKey(grant)}`
    const name = app.name ?? app.bundleId ?? ''

    if (!this.agreedApps.has(key)) {
      const yes = await turn.elicit({ message: name, meta: { tool_params: { app: name } } })

      if (!yes || !turn.allowed()) return false
      this.agreedApps.add(key)
    }

    return true
  }

  /** Makes sure the driver may reach these apps, restarting it only when one is new. */
  private async reach(grants: readonly AppGrant[], files: readonly string[] = []): Promise<void> {
    const fresh =
      grants.some((grant) => !this.grants.has(grantKey(grant))) ||
      files.some((file) => !this.files.has(file))

    for (const grant of grants) this.grants.set(grantKey(grant), grant)
    for (const file of files) this.files.add(file)
    if (fresh) await this.restart()
  }

  private async send(
    turn: HandsTurn,
    tool: string,
    args: Args,
    opener?: Host,
  ): Promise<CuaToolResult> {
    const { call, signal, elicit, allowed } = turn

    if (!opener) this.host ??= this.start(turn.config)

    return await (opener ?? this.host!).run(
      { ...call, code: undefined, tool, arguments: { ...args, session: this.session } },
      signal,
      elicit,
      allowed,
    )
  }

  private start(config: ServerConfig): Host {
    const lock = lockFiles([...this.grants.values()], [...this.files], this.deps.platform)
    const host = this.deps.host(
      this.session,
      {
        ...config,
        env: {
          ...config.env,
          ...lock.env,
        },
      },
      () => {
        this.forget(host)
        lock.remove()
      },
    )

    return host
  }

  private forget(host: Host | undefined): void {
    if (this.opener === host) this.opener = undefined
    if (this.host !== host) return
    this.host = undefined
    this.seen.clear()
  }
}
