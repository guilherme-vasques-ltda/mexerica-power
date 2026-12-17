// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { Surface } from './safety-gate.ts'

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
