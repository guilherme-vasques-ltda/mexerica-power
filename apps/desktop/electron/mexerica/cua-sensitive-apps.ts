// Apps whose windows hold passwords, keys or the system's own sign-in prompts.
// Computer Use never reads nor drives them, in any mode, and nothing a Bot or a
// prompt says can take an entry off this list: it lives in code only.

export type AppIdentity = { bundleId?: string; name?: string; path?: string }

type SensitiveApp = { bundleIds: string[]; names: string[] }

export const SENSITIVE_APPS: readonly SensitiveApp[] = [
  { bundleIds: ['com.apple.Passwords'], names: ['Passwords', 'Senhas', 'Contraseñas'] },
  {
    bundleIds: ['com.apple.keychainaccess'],
    names: ['Keychain Access', 'Acesso às Chaves', 'Acceso a Llaveros'],
  },
  { bundleIds: ['com.apple.SecurityAgent'], names: ['SecurityAgent'] },
  { bundleIds: ['com.apple.coreservices.uiagent'], names: ['CoreServicesUIAgent'] },
  {
    bundleIds: ['com.apple.LocalAuthentication.UIAgent', 'com.apple.LocalAuthenticationUIService'],
    names: ['LocalAuthenticationUIAgent', 'LocalAuthenticationUIService'],
  },
  {
    bundleIds: [
      'com.1password.1password',
      'com.agilebits.onepassword7',
      'com.agilebits.onepassword',
    ],
    names: ['1Password', '1Password 7', '1Password 8'],
  },
  { bundleIds: ['com.bitwarden.desktop'], names: ['Bitwarden'] },
  { bundleIds: ['org.keepassxc.keepassxc'], names: ['KeePassXC'] },
  { bundleIds: ['com.dashlane.dashlanephonefinal', 'com.dashlane.Dashlane'], names: ['Dashlane'] },
  { bundleIds: ['com.lastpass.LastPass'], names: ['LastPass'] },
  // Windows: the credential prompt, the elevation prompt and the sign-in screen.
  { bundleIds: [], names: ['CredentialUIBroker', 'consent', 'LogonUI'] },
  {
    bundleIds: [],
    names: ['Credential Manager', 'Gerenciador de Credenciais', 'Administrador de credenciales'],
  },
]

/** Lower case, accents dropped, `.app`/`.exe` dropped, so a localised name matches however it is spelt. */
export function normalizeAppName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\.(app|exe)$/i, '')
    .toLowerCase()
}

/** The app's name as its executable path tells it: `X.app` on a Mac, `X.exe` on Windows. */
export function appNameFromPath(value: string): string | undefined {
  const parts = value.split(/[/\\]/).filter(Boolean)
  const bundle = parts.find((part) => part.toLowerCase().endsWith('.app'))

  return bundle ? bundle.slice(0, -'.app'.length) : parts.at(-1)
}

const BUNDLE_IDS = new Set(
  SENSITIVE_APPS.flatMap((app) => app.bundleIds.map((id) => id.toLowerCase())),
)
const NAMES = new Set(SENSITIVE_APPS.flatMap((app) => app.names.map(normalizeAppName)))

export function isSensitiveApp(app: AppIdentity): boolean {
  if (app.bundleId && BUNDLE_IDS.has(app.bundleId.trim().toLowerCase())) return true
  const names = [app.name, app.path && appNameFromPath(app.path)].filter(
    (name): name is string => typeof name === 'string' && name.trim() !== '',
  )

  return names.some((name) => NAMES.has(normalizeAppName(name)))
}
