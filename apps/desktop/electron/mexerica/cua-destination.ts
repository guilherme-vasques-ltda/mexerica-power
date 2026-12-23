// What Computer Use may do in the window an action names (MEP-1818), judged from what the window
// told about itself, never from what the model says: password, vault and payment places are the
// person's, shells take no typing (local_exec has its own switch), and a browser window takes
// only tab shortcuts, because the page it shows cannot be proven from here.
import { confirmReason } from '../main/mexerica/skyberga/confirm-policy.ts'
import {
  isShellSurface,
  matchesProtectedApp,
  systemApps,
} from '../main/mexerica/skyberga/surface-policy.ts'

import { appNameFromPath, isSensitiveApp, normalizeAppName } from './cua-sensitive-apps.ts'
import { isBrowserApp, isOwnApp } from './own-desktop.ts'

import type { AppIdentity } from './cua-sensitive-apps.ts'
import type { Action } from './cua-lock.ts'

export type SeenElement = {
  element_token?: string
  role?: string
  subrole?: string
  label?: string
  title?: string
  description?: string
  placeholder?: string
  is_password?: boolean
}
/** One window as the driver last described it to this session. */
export type SeenWindow = {
  elements: ReadonlyMap<string, SeenElement>
  /** Every element was listed, with no filter and no cut. */
  complete: boolean
  /** The app describes its window in a way that cannot prove which element has the keyboard. */
  noFocus: boolean
  /** The Mac driver never calls a list complete; here it was read with no filter and no cut. */
  uncut: boolean
}
/** What a read of the window told; `whole` when it asked for every element. */
export function seenWindow(
  facts: Record<string, unknown>,
  whole: boolean,
  platform: NodeJS.Platform,
): SeenWindow {
  const elements = Array.isArray(facts.elements) ? (facts.elements as SeenElement[]) : []

  return {
    elements: new Map(
      elements.flatMap((element) =>
        element.element_token ? [[element.element_token, element] as const] : [],
      ),
    ),
    complete: whole && facts.truncated !== true && facts.elements_complete !== false,
    noFocus:
      whole &&
      facts.truncated !== true &&
      platform === 'win32' &&
      typeof facts.degraded_reason === 'string' &&
      facts.degraded_reason.startsWith('msaa_fallback_partial'),
    uncut: platform === 'darwin' && whole && facts.truncated !== true,
  }
}
export type Place = AppIdentity & { pid: number; title: string }

const PERSON =
  'This is a password, vault or payment place, which only the person fills in, so nothing ran. Ask the person to do this step, then continue with the rest.'
const SHELL =
  'This window takes commands, so Computer Use does not type or click in it and nothing ran. Use local_exec for commands.'
const SYSTEM =
  'Computer Use never changes system settings or protected apps, so nothing ran. Ask the person to do this step.'
const BROWSER =
  'In a browser window Computer Use only changes tabs and scrolls, so nothing ran. For the page itself use the chrome_ tools or local_browser.'
const GLOBAL =
  'This shortcut belongs to the system, not to the window, so nothing ran. Open an app with launch_app and name its window.'
const POINT =
  'This window has a password, vault or payment place, so a point is not enough and nothing ran. Name the element_token of what to click.'
const UNREAD =
  'Computer input is blocked because the destination cannot be verified. Read this window again with get_window_state, without query, and use the element_token it returns.'

/** Programs that run what is typed into them, or that carry a terminal, by file or display name. */
const COMMANDS = new Set(
  [
    ...['cmd', 'powershell', 'powershell_ise', 'pwsh', 'windowsterminal', 'wt', 'conhost'],
    ...['openconsole', 'wsl', 'wslg', 'bash', 'sh', 'mintty', 'git-bash', 'git-cmd', 'conemu'],
    ...['explorer', 'searchhost', 'startmenuexperiencehost', 'regedit', 'mmc', 'taskmgr'],
    ...['wscript', 'mshta', 'msys2', 'ubuntu', 'debian', 'nu', 'cmder', 'far', 'totalcmd'],
    ...['wezterm', 'wezterm-gui', 'alacritty', 'hyper', 'tabby', 'rio', 'kitty', 'warp', 'wave'],
    ...['ghostty', 'terminus', 'termius', 'putty', 'kitty_portable', 'mobaxterm', 'securecrt'],
    ...['xshell', 'bitvise', 'bvssh', 'mremoteng', 'royalts', 'solar-putty', 'extraterm'],
    ...['code', 'visual studio code', 'code - insiders', 'code - oss', 'vscodium', 'codium'],
    ...['cursor', 'windsurf', 'zed', 'antigravity', 'kiro', 'trae', 'void', 'positron', 'pearai'],
    ...['devenv', 'visual studio', 'eclipse', 'netbeans', 'sublime_text', 'emacs', 'runemacs'],
    ...['gvim', 'vim', 'nvim-qt', 'neovide', 'macvim', 'rstudio', 'spyder', 'matlab', 'nova'],
    ...['idea', 'intellij idea', 'intellij idea ce', 'pycharm', 'pycharm ce', 'webstorm'],
    ...['phpstorm', 'goland', 'rider', 'clion', 'rubymine', 'datagrip', 'dataspell', 'rustrover'],
    ...['aqua', 'writerside', 'fleet', 'gateway', 'jetbrains_client', 'android studio', 'studio'],
    ...['code-oss', 'windsurf next', 'sublime text', 'idle', 'python', 'pythonw', 'ttermpro'],
    ...['windowsterminalpreview', 'windsurf-next', 'windsurf - next'],
    ...['tera term', 'fluent terminal', 'fluentterminal.app', 'fluentterminal', 'prompt'],
    ...['docker', 'docker desktop', 'royal ts', 'royalts', 'royal tsx', 'claude', 'codex'],
    // Another computer's screen, where a command window cannot be told apart.
    ...['mstsc', 'msrdc', 'windows app', 'microsoft remote desktop', 'parallels desktop'],
    ...['prl_client_app', 'vmware', 'vmware fusion', 'virtualboxvm', 'virtualbox', 'anydesk'],
    ...['teamviewer_desktop', 'msrdcw', 'vmconnect', 'vmplayer', 'wfica32', 'cdviewer'],
    ...[
      'vncviewer',
      'vnc viewer',
      'utm',
      'teamviewer',
      'rustdesk',
      'screen sharing',
      'com.apple.screensharing',
    ],
    ...['script editor', 'automator', 'shortcuts', 'com.apple.scripteditor2'],
    ...['com.apple.automator', 'com.apple.shortcuts', 'com.apple.spotlight', 'spotlight'],
  ].map(normalizeAppName),
)
/** `idea64`, `PyCharm Community Edition 2026.2` and `Kiro Insiders` are the program without the rest. */
const baseName = (name: string) =>
  name
    .replace(/(?:32|64|_x64|_x86)$/, '')
    .replace(/ (?:community|professional|ultimate|educational)(?: edition)?\b/, '')
    .replace(/(?: - |[ -])(?:insiders?|preview|nightly|beta|canary|dev|eap)$/, '')
    .replace(/ \d+(?:\.\d+)*$/, '')
    .replace(/^python\d+(?:\.\d+)*$/, 'python')
    .trim()
/** The panel an editor names for its terminal, so an editor outside the list is still told apart. */
const TERMINAL_PART = /^(?:terminal|console|powershell|pwsh|bash|zsh|cmd)\b/iu
const WINDOWS_SETTINGS = new Set(['systemsettings', 'control', 'systempropertiesperformance'])

const ids = (app: AppIdentity) =>
  [app.bundleId, app.name, app.path && appNameFromPath(app.path)]
    .filter((value): value is string => typeof value === 'string' && value.trim() !== '')
    .map(normalizeAppName)

/** Why no input at all may reach this app, whatever the window shows. */
export function appRefusal(app: AppIdentity & { pid?: number }, title = ''): string | undefined {
  const names = ids(app)
  const surface = {
    windowId: 1,
    appPid: app.pid ?? 0,
    identity: '',
    category: 'ordinary' as const,
    focused: true,
    bundleId: app.bundleId ?? '',
    windowTitle: isBrowserApp(app) ? '' : title,
  }

  if (isOwnApp(app)) return SYSTEM
  if (
    isSensitiveApp(app) ||
    names.some(
      (name) =>
        WINDOWS_SETTINGS.has(name) ||
        matchesProtectedApp(systemApps, { bundleId: app.bundleId, appName: name }),
    )
  )
    return SYSTEM
  if (
    names.some((name) => COMMANDS.has(name) || COMMANDS.has(baseName(name))) ||
    ['', ...names].some((appName) => isShellSurface({ ...surface, appName }))
  )
    return SHELL
  if (
    confirmReason({ appName: names.join(' '), bundleId: app.bundleId, windowTitle: title }) !== null
  )
    return PERSON

  return undefined
}

const keysOf = (action: Action, platform: NodeJS.Platform): string[] => {
  const { keys, key, modifiers } = action.args
  const all = [
    ...(Array.isArray(keys) ? (keys as unknown[]) : [keys]),
    key,
    ...(Array.isArray(modifiers) ? (modifiers as unknown[]) : [modifiers]),
  ]

  return (
    all
      .filter((value): value is string => typeof value === 'string')
      .flatMap((value) => (value.length > 1 ? value.split('+') : [value]))
      .map((value) => value.trim().toLowerCase())
      .map((value) => ALIASES[value] ?? value)
      // The driver presses the Windows key for `cmd` there.
      .map((value) => (platform === 'win32' && value === 'cmd' ? 'win' : value))
  )
}
const ALIASES: Partial<Record<string, string>> = {
  command: 'cmd',
  control: 'ctrl',
  option: 'alt',
  opt: 'alt',
  escape: 'esc',
  del: 'delete',
  windows: 'win',
  super: 'win',
  meta: 'win',
  lwin: 'win',
  rwin: 'win',
}
const combo = (...keys: string[]) => keys.toSorted((a, b) => a.localeCompare(b)).join(' ')
const SYSTEM_KEYS = new Set([
  combo('cmd', 'space'),
  combo('alt', 'cmd', 'space'),
  combo('ctrl', 'space'),
  combo('cmd', 'tab'),
  combo('cmd', 'shift', 'tab'),
  combo('cmd', 'ctrl', 'q'),
  combo('cmd', 'q', 'shift'),
  combo('alt', 'cmd', 'q', 'shift'),
  combo('alt', 'cmd', 'esc'),
  combo('alt', 'ctrl', 'delete'),
  combo('ctrl', 'esc', 'shift'),
  combo('ctrl', 'esc'),
  combo('alt', 'tab'),
  combo('alt', 'esc'),
])
const tabKeys = (mod: string) =>
  new Set([
    ...Array.from({ length: 9 }, (_, i) => combo(mod, String(i + 1))),
    combo(mod, 't'),
    combo('ctrl', 'tab'),
    combo('ctrl', 'shift', 'tab'),
  ])
const TAB_KEYS = { cmd: tabKeys('cmd'), ctrl: tabKeys('ctrl') }

const locked = (element: SeenElement, place?: Place) =>
  element.is_password === true ||
  element.role === 'AXSecureTextField' ||
  element.subrole === 'AXSecureTextField' ||
  confirmReason({
    role: element.role,
    label: [element.label, element.title, element.description, element.placeholder]
      .filter(Boolean)
      .join(' '),
    appName: place?.name,
    bundleId: place?.bundleId,
    windowTitle: place?.title,
  }) !== null

/** Whether the action goes to the window in front, by itself or by its batch. */
export function inFront(action: Action, batch: Record<string, unknown>): boolean {
  return (
    (action.args.delivery_mode ?? batch.delivery_mode) === 'foreground' ||
    batch.foreground_fallback === true
  )
}

/** Why this action may not run in this window, or undefined once it may. */
export function actionRefusal(
  action: Action,
  place: Place,
  seen: SeenWindow | undefined,
  options: { front: boolean; platform: NodeJS.Platform },
): string | undefined {
  const refused = appRefusal(place, place.title)

  if (refused) return refused
  const keyed = action.tool === 'press_key' || action.tool === 'hotkey'
  const keys = keyed ? keysOf(action, options.platform) : []

  if (keyed && (keys.length === 0 || keys.includes('win') || SYSTEM_KEYS.has(combo(...keys))))
    return GLOBAL
  if (isBrowserApp(place)) {
    const tabs = TAB_KEYS[options.platform === 'darwin' ? 'cmd' : 'ctrl']

    if (action.tool !== 'scroll' && !(keyed && tabs.has(combo(...keys)))) return BROWSER
  }
  const parts = [...(seen?.elements.values() ?? [])]

  if (parts.some((part) => TERMINAL_PART.test(part.label ?? part.title ?? ''))) return SHELL
  if (action.token !== undefined) {
    const element = seen?.elements.get(action.token)

    if (!element) return UNREAD
    if (locked(element, place)) return PERSON
  } else if (!keyed && action.tool !== 'type_text' && action.tool !== 'scroll') {
    // A point does not say what is under it, so the window must have nothing only the person fills in.
    if (!seen?.complete && !seen?.noFocus && !seen?.uncut) return UNREAD
    if (parts.some((part) => locked(part, place))) return POINT
  }
  const typed = action.args.text ?? action.args.value
  // A tab in the text moves on to the next field, and no element at all leaves it to the window.
  const strays =
    (typeof typed === 'string' && typed.includes('\t')) ||
    (action.token === undefined && (keyed || action.tool === 'type_text'))

  if (!strays) return undefined
  if (!seen) return UNREAD
  if (parts.some((part) => locked(part, place))) return PERSON
  if (action.token !== undefined) return seen.complete ? undefined : UNREAD

  return seen.noFocus || (!options.front && seen.complete) ? undefined : UNREAD
}
