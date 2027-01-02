// The destination lock of Computer Use (MEP-1818). Input runs only on a driver that was started
// with these two files, together: the manifest names the apps it may reach, and the policy lets
// input to the front window through only with the element it is for. Neither is enough alone.
// What an input call must say about its destination is checked here first, step by step.
export type AppGrant = { bundle_id: string } | { executable: string }

const POINTED = ['click', 'scroll', 'drag']
const TYPED = ['type_text', 'press_key', 'set_value']
const ACTIONS = new Set([...POINTED, ...TYPED])
const RULED = [...POINTED, ...TYPED.filter((tool) => tool !== 'set_value')]
// The last one only makes a window of these apps the active one, and the Bot cannot ask for it.
const FREE = [
  ...['launch_app', 'list_windows', 'get_window_state', 'set_value', 'run_steps'],
  'bring_to_front',
]
const MAX_STEPS = 50
const LAUNCH_KEYS = new Set(['bundle_id', 'name', 'urls', 'session'])
const BATCH_KEYS = new Set([
  ...['steps', 'pid', 'window_id', 'delivery_mode', 'foreground_fallback', 'delay_ms'],
  ...['observe', 'session'],
])
const TOKEN = /^s[\da-f]+:\d+$/
/** Files that run when they are opened. */
const RUNS = new Set(
  (
    'app command tool sh bash zsh fish py rb pl js vbs wsf scpt scptd applescript workflow terminal ' +
    'pkg mpkg dmg jar exe com bat cmd ps1 psm1 lnk url webloc msi msix appx scr cpl hta reg desktop'
  ).split(' '),
)

export const UNVERIFIED = 'Computer input is blocked because the destination cannot be verified.'
const NEXT = {
  code: 'JavaScript is not available for input. Send Cua Driver tools with `tool`, or a batch with run_steps.',
  tool: 'Use click, double_click, right_click, scroll, drag, type_text, press_key, hotkey, set_value, launch_app or run_steps.',
  window: 'Name pid and window_id in every action; list_windows shows them.',
  element:
    'Read the window with get_window_state, then name the element_token it returned (pointer actions may use x and y instead).',
  step: 'Each step of run_steps is {"tool": "...", "args": {...}} with one action and no other field.',
  batch: 'run_steps takes from 1 to 50 steps and only the documented fields.',
  launch:
    'launch_app takes bundle_id or name, and on a Mac optionally urls with local document files.',
}

export type Action = {
  tool: string
  args: Record<string, unknown>
  pid: number
  window_id: number
  token?: string
}
export type InputPlan =
  | { kind: 'launch'; args: Record<string, unknown> }
  | { kind: 'act'; tool: string; args: Record<string, unknown>; actions: Action[] }
export type PlanResult = { plan: InputPlan } | { refusal: string }

export const isPress = (tool: string) => tool !== 'scroll' && POINTED.includes(tool)

const refuse = (why: keyof typeof NEXT): PlanResult => ({ refusal: `${UNVERIFIED} ${NEXT[why]}` })
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
const id = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0
const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''

const MODIFIERS = new Set(
  'cmd command ctrl control alt option opt shift win windows super meta lwin rwin fn'.split(' '),
)

/**
 * The call in the driver's own words. A model, or a server one version behind, may still use the
 * names the driver dropped in 0.86.0, so they are read here and judged as what they really do.
 */
export function currentCall(
  tool: string,
  args: Record<string, unknown>,
): { tool: string; args: Record<string, unknown> } {
  if (tool === 'double_click') return { tool: 'click', args: { ...args, count: 2 } }
  if (tool === 'right_click') return { tool: 'click', args: { ...args, button: 'right' } }
  if (tool !== 'hotkey') return { tool, args }
  const { keys, key, modifiers, ...rest } = args
  const names = [keys, modifiers, key]
    .flat()
    .filter((value): value is string => typeof value === 'string')
    .flatMap((value) => (value.length > 1 ? value.split('+') : [value]))
    .map((value) => value.trim())
  const held = names.filter((name) => MODIFIERS.has(name.toLowerCase()))
  const pressed = names.filter((name) => !MODIFIERS.has(name.toLowerCase()))

  // More than one key is no shortcut the driver knows, so the old name stays and is refused.
  return pressed.length <= 1
    ? { tool: 'press_key', args: { ...rest, key: pressed[0], modifiers: held } }
    : { tool, args }
}

type Judged = { action: Action } | { why: keyof typeof NEXT }

function actionOf(name: string, given: Record<string, unknown>): Judged {
  const { tool, args } = currentCall(name, given)

  if (!ACTIONS.has(tool)) return { why: 'tool' }
  if (!id(args.pid) || !id(args.window_id) || args.target !== undefined) return { why: 'window' }
  const token = args.element_token
  const action = { tool, args, pid: args.pid, window_id: args.window_id }

  if (token !== undefined)
    return typeof token === 'string' && TOKEN.test(token)
      ? { action: { ...action, token } }
      : { why: 'element' }
  const pointed =
    (typeof args.x === 'number' && typeof args.y === 'number') ||
    typeof args.from_x === 'number' ||
    tool === 'scroll'

  // Typing with no element is judged later, against what the window told about itself.
  return (POINTED.includes(tool) && pointed) || (tool !== 'set_value' && TYPED.includes(tool))
    ? { action }
    : { why: 'element' }
}

function launchPlan(args: Record<string, unknown>): PlanResult {
  const named = [args.bundle_id, args.name].filter((value) => value !== undefined)
  const urls = args.urls ?? []

  if (
    named.length !== 1 ||
    !text(named[0]) ||
    !Object.keys(args).every((key) => LAUNCH_KEYS.has(key)) ||
    !Array.isArray(urls) ||
    !urls.every((url) => text(url) && localFile(url) !== null)
  )
    return refuse('launch')

  return { plan: { kind: 'launch', args } }
}

/** A program or a script, told by its extension; trailing dots, spaces and slashes hide nothing. */
function runs(file: string): boolean {
  let end = file.length

  while (end > 0 && '\\/. '.includes(file[end - 1] ?? '')) end--

  return RUNS.has(file.slice(file.lastIndexOf('.', end - 1) + 1, end).toLowerCase())
}

/** The path of a local document `launch_app` may open, or null for anything else. */
export function localFile(url: string): string | null {
  let file = url

  if (/^file:/i.test(url)) {
    try {
      const parsed = new URL(url)

      if (parsed.hostname && parsed.hostname !== 'localhost') return null
      file = decodeURIComponent(parsed.pathname).replace(/^\/([A-Za-z]:)/, '$1')
    } catch {
      return null
    }
  }
  const absolute = /^\/(?!\/)/.test(file) || /^[A-Za-z]:[\\/]/.test(file)

  return absolute && !file.includes('\0') && !runs(file) ? file : null
}

/** What an input call will do, with its whole destination named, or why it may not run. */
export function planInput(call: {
  tool?: string
  code?: string
  arguments?: Record<string, unknown>
}): PlanResult {
  const args = call.arguments ?? {}

  if (call.code !== undefined || !call.tool) return refuse('code')
  if (call.tool === 'launch_app') return launchPlan(args)
  if (call.tool !== 'run_steps') {
    const judged = actionOf(call.tool, args)

    return 'why' in judged
      ? refuse(judged.why)
      : {
          plan: {
            kind: 'act',
            tool: judged.action.tool,
            args: judged.action.args,
            actions: [judged.action],
          },
        }
  }
  const { steps } = args

  if (
    !Array.isArray(steps) ||
    steps.length < 1 ||
    steps.length > MAX_STEPS ||
    !Object.keys(args).every((key) => BATCH_KEYS.has(key))
  )
    return refuse('batch')
  const actions: Action[] = []

  for (const step of steps) {
    if (
      !record(step) ||
      typeof step.tool !== 'string' ||
      !record(step.args) ||
      Object.keys(step).length !== 2
    )
      return refuse('step')
    const judged = actionOf(step.tool, {
      ...(args.pid === undefined ? {} : { pid: args.pid }),
      ...(args.window_id === undefined ? {} : { window_id: args.window_id }),
      ...step.args,
    })

    if ('why' in judged) return refuse(judged.why)
    actions.push(judged.action)
  }
  const { pid: _pid, window_id: _window, ...rest } = args

  return {
    plan: {
      kind: 'act',
      tool: 'run_steps',
      args: { ...rest, steps: actions.map(({ tool, args: named }) => ({ tool, args: named })) },
      actions,
    },
  }
}

const list = (items: readonly string[]) => items.map((item) => `    - ${item}\n`).join('')

/**
 * The apps this driver may reach. `files` are the documents it may hand to an app it opens.
 * The whole screen and the clipboard stay out.
 */
export function lockManifest(apps: readonly AppGrant[], files: readonly string[] = []): string {
  const granted = apps
    .map((app) => {
      const [field, value] = Object.entries(app)[0] as [string, string]

      return `    - ${field}: ${JSON.stringify(value)}\n      launch: true\n      windows: all\n`
    })
    .join('')
  const read = files.map((file) => `      - ${JSON.stringify(file)}\n`).join('')

  return (
    `version: 3\nexpires_after: 8h\nidle_timeout: 30m\nallow:\n  tools:\n${list([...FREE, ...RULED])}` +
    `resources:\n  apps:\n${granted}` +
    (read ? `  files:\n    read:\n${read}` : '') +
    '  desktop:\n    display: false\n'
  )
}

/**
 * Behind other windows, input goes; in front, only with its element. On Windows some apps have
 * no element that can prove its focus, so there a call naming process and window also passes:
 * the driver checks that pair itself.
 */
export function lockPolicy(byWindow: boolean): string {
  const rule = (tool: string, constraints: string) =>
    `    - tool: ${tool}\n      constraints:\n${constraints}`

  return (
    `allow:\n  tools:\n${list(FREE)}  rules:\n` +
    RULED.map(
      (tool) =>
        rule(
          tool,
          '        delivery_mode:\n          optional: true\n          allowed: [background]\n',
        ) +
        rule(tool, '        element_token:\n          pattern: "^s[0-9a-f]+:[0-9]+$"\n') +
        (byWindow
          ? rule(tool, '        pid:\n          min: 1\n        window_id:\n          min: 1\n')
          : ''),
    ).join('')
  )
}
