// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { Surface, SurfaceIdentity } from './safety-gate.ts'

export function isSurfaceIdentity(value: unknown): value is SurfaceIdentity {
  if (!value || typeof value !== 'object') return false
  const { windowId, appPid, identity } = value as SurfaceIdentity

  return (
    Number.isSafeInteger(windowId) &&
    windowId > 0 &&
    Number.isSafeInteger(appPid) &&
    appPid > 0 &&
    typeof identity === 'string' &&
    identity.trim().length > 0
  )
}

export function sameSurface(a: SurfaceIdentity, b: SurfaceIdentity): boolean {
  return a.windowId === b.windowId && a.appPid === b.appPid && a.identity === b.identity
}

export { TypedLineTracker } from './typed-guard.ts'

export const normalize = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()

export const systemApps = Object.freeze([
  '1password',
  'com.1password',
  'bitwarden',
  'com.bitwarden',
  'keychain access',
  'acesso as chaves',
  'com.apple.keychainaccess',
  'com.apple.passwords',
  'keepass',
  'lastpass',
  'dashlane',
  'proton pass',
  'com.apple.systempreferences',
  'com.apple.systemsettings',
  'system settings',
  'ajustes do sistema',
  'privacy & security',
  'privacidade e seguranca',
  'internet banking',
  // What macOS itself asks: a password, a permission, whether to open what came from the internet.
  'com.apple.securityagent',
  'com.apple.usernotificationcenter',
  'com.apple.coreservices.uiagent',
  'com.apple.localauthentication',
  'com.apple.localauthenticationuiservice',
  'com.apple.accessibility.universalaccessauthwarn',
  // Windows: Settings, Windows Security and the prompts for a password or for permission.
  'systemsettings',
  'sechealthui',
  'credentialuibroker',
  'credwiz',
  'consent',
  'logonui',
])
const terminals = Object.freeze([
  'terminal',
  'com.apple.terminal',
  'iterm',
  'iterm2',
  'com.googlecode.iterm2',
  'warp',
  'dev.warp.warp',
  'ghostty',
  'com.mitchellh.ghostty',
  'alacritty',
  'org.alacritty',
  'kitty',
  'net.kovidgoyal.kitty',
])

export const bank =
  /\b(?:bank(?:ing)?|banc[oa]|nubank|itau|bradesco|santander|chase|hsbc|revolut|wise|inter banking|caixa economica)\b/u

export function matchesProtectedApp(
  entries: readonly string[],
  surface: Partial<Pick<Surface, 'bundleId' | 'appName'>>,
): boolean {
  const bundle = normalize(surface.bundleId ?? '')
  const name = normalize(surface.appName ?? '')

  return entries.some((entry) => {
    const key = normalize(entry)

    return key !== '' && (bundle === key || bundle.startsWith(key + '.') || name === key)
  })
}

export function isTerminal(surface: Surface): boolean {
  return matchesProtectedApp(terminals, surface)
}

// Apps that embed a shell (IDE terminals, terminals outside macOS), and windows titled like one.
const shellHosts = Object.freeze([
  'com.microsoft.vscode',
  'com.microsoft.vscodeinsiders',
  'code',
  'cursor',
  'com.todesktop.230313mzl4w4u92',
  'windsurf',
  'dev.zed.zed',
  'zed',
  'com.jetbrains',
  'com.google.android.studio',
  'windowsterminal',
  'windows terminal',
  'powershell',
  'powershell_ise',
  'pwsh',
  'conhost',
  'openconsole',
  'wsl',
  'mintty',
  'cmd',
  'wezterm',
  'com.github.wez.wezterm',
  'hyper',
  'co.zeit.hyper',
  'tabby',
  'konsole',
  'gnome-terminal',
  'xterm',
  'tilix',
  'terminator',
])
const shellTitle = /\b(?:terminal|shell|bash|zsh|fish|powershell|pwsh|cmd\.exe|ssh|console)\b/iu

/** A surface where typed text may reach a shell. */
export function isShellSurface(surface: Surface): boolean {
  return (
    isTerminal(surface) ||
    matchesProtectedApp(shellHosts, surface) ||
    (surface.noteApp !== true && shellTitle.test(surface.windowTitle))
  )
}

// Shell syntax and unknown programs have no trustworthy destructive/not-destructive classification.
const safeCommands = [
  /^pwd$/u,
  /^ls(?: -[A-Za-z]+)?$/u,
  /^git status(?: --short| --porcelain)?$/u,
  /^git diff(?: --stat| --name-only)?$/u,
  /^git log(?: -[1-9]\d?)?$/u,
]

export const safeExec = (command: string) => safeCommands.some((pattern) => pattern.test(command))
export const destructive = (text: string) =>
  /\b(?:sudo|doas|rm|shred|dd|diskutil|chmod|chown|mkfs|killall)\b/iu.test(text) ||
  /\bgit\s+(?:reset|clean|push|checkout)\b/iu.test(text) ||
  /\b(?:drop|truncate)\s+(?:table|database)\b/iu.test(text)
