// The hands of Computer Use on this computer (MEP-1818): one driver per conversation, started with
// the destination lock and only the apps the conversation has reached. A window is read and acted
// on through the same driver, because an element is known only to the one that read it. A new app
// restarts the driver with the longer list, and the elements read before are forgotten with it.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { grantedAppOfPid, listedApp } from '../../mexerica/cua-app-identity.ts'
import { actionRefusal, appRefusal, inFront, seenWindow } from '../../mexerica/cua-destination.ts'
import {
  localFile,
  lockManifest,
  lockPolicy,
  planInput,
  UNVERIFIED,
} from '../../mexerica/cua-lock.ts'
import { CuaHost, failed } from '../local-runtime/cua-host.ts'

import type { GrantedApp, ListedApp } from '../../mexerica/cua-app-identity.ts'
import type { Place, SeenWindow } from '../../mexerica/cua-destination.ts'
import type { Action, AppGrant, InputPlan } from '../../mexerica/cua-lock.ts'
import type {
  CuaCall,
  CuaElicitation,
  CuaToolResult,
  ServerConfig,
} from '../local-runtime/cua-host.ts'

type Args = Record<string, unknown>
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
  host: (
    session: string,
    config: ServerConfig,
    onExit: () => void,
  ) => Pick<CuaHost, 'run' | 'close'>
  appOf: (pid: number, window: number) => Promise<GrantedApp | null>
  platform: NodeJS.Platform
}

const NOT_FOUND =
  'No installed app has this name, so nothing ran. Call list_apps and use the name or bundle_id it shows.'
const GONE =
  'Computer input is blocked because the destination cannot be verified. This window is no longer there; call list_windows and use a current one.'
const NOT_ALLOWED = 'The person did not allow this app in this conversation, so nothing ran.'
const NO_FILES_HERE =
  'On Windows launch_app only opens the app, so nothing ran. Open it without urls, then use its own Open command.'

const structured = (result: CuaToolResult): Args => (result as Structured).structuredContent ?? {}
const rows = <T>(result: CuaToolResult, field: string): T[] => {
  const value = structured(result)[field]

  return Array.isArray(value) ? (value as T[]) : []
}
const windowKey = (pid: unknown, window: unknown) => `${String(pid)}:${String(window)}`
const grantKey = (grant: AppGrant) => JSON.stringify(grant)

export class CuaHands {
  private host: Pick<CuaHost, 'run' | 'close'> | undefined
  private queue: Promise<unknown> = Promise.resolve()
  private readonly grants = new Map<string, AppGrant>()
  private readonly agreedApps = new Set<string>()
  private readonly files = new Set<string>()
  private readonly seen = new Map<string, SeenWindow>()
  private readonly session: string
  private readonly deps: HandsDeps

  constructor(session: string, deps: Partial<HandsDeps> = {}) {
    this.session = session
    this.deps = {
      host: (name, config, onExit) => new CuaHost(name, config, onExit),
      appOf: (pid, window) => grantedAppOfPid(pid, process.platform, undefined, window),
      platform: process.platform,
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
    const result = await this.send(turn, 'get_window_state', { ...rest, tree_format: 'both' })

    if (result.isError || args.include_accessibility_tree === false) return result
    this.seen.set(
      windowKey(args.pid, args.window_id),
      seenWindow(structured(result), args.query === undefined, this.deps.platform),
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

    return await this.send(turn, 'launch_app', {
      ...target.launch,
      ...(urls.length ? { urls } : {}),
    })
  }

  private async act(
    turn: HandsTurn,
    plan: Extract<InputPlan, { kind: 'act' }>,
  ): Promise<CuaToolResult> {
    const open = rows<{ pid: number; window_id: number; title?: string }>(
      await turn.look('list_windows', {}),
      'windows',
    )
    const grants: AppGrant[] = []
    const owners = new Map<string, Promise<GrantedApp | null>>()

    for (const action of plan.actions) {
      const shown = open.find(
        ({ pid, window_id }) => pid === action.pid && window_id === action.window_id,
      )
      const key = windowKey(action.pid, action.window_id)
      const owner = owners.get(key) ?? this.deps.appOf(action.pid, action.window_id)

      owners.set(key, owner)
      const known = shown && (await owner)

      if (!known) return failed(GONE)
      const place: Place = { ...known.app, pid: action.pid, title: shown.title ?? '' }
      const refused = actionRefusal(action, place, this.seen.get(key), {
        front: inFront(action, plan.args),
        platform: this.deps.platform,
      })

      if (refused) return failed(refused)
      if (!(await this.agreed(turn, known))) return failed(NOT_ALLOWED)
      grants.push(known.grant)
    }
    await this.reach(grants)
    const { observe, ...args } = plan.args
    const done = await this.send(turn, plan.tool, args)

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
    if (fresh) await this.close()
  }

  private async send(turn: HandsTurn, tool: string, args: Args): Promise<CuaToolResult> {
    const { call, signal, elicit, allowed } = turn

    this.host ??= this.start(turn.config)

    return await this.host.run(
      { ...call, code: undefined, tool, arguments: { ...args, session: this.session } },
      signal,
      elicit,
      allowed,
    )
  }

  private start(config: ServerConfig): Pick<CuaHost, 'run' | 'close'> {
    const folder = mkdtempSync(path.join(os.tmpdir(), 'mexerica-hands-'))
    const manifest = path.join(folder, 'apps.yaml')
    const policy = path.join(folder, 'rule.yaml')

    writeFileSync(manifest, lockManifest([...this.grants.values()], [...this.files]), {
      mode: 0o600,
    })
    writeFileSync(policy, lockPolicy(this.deps.platform === 'win32'), { mode: 0o600 })
    const host = this.deps.host(
      this.session,
      {
        ...config,
        env: {
          ...config.env,
          CUA_DRIVER_PERMISSION_MODE: 'bounded',
          CUA_DRIVER_CAPABILITY_MANIFEST_FILE: manifest,
          CUA_DRIVER_CAPABILITY_MANIFEST_APPROVED: '1',
          CUA_DRIVER_POLICY_FILE: policy,
        },
      },
      () => {
        this.forget(host)
        rmSync(folder, { recursive: true, force: true })
      },
    )

    return host
  }

  private forget(host: Pick<CuaHost, 'run' | 'close'> | undefined): void {
    if (this.host !== host) return
    this.host = undefined
    this.seen.clear()
  }
}
