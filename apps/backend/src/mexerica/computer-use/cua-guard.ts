// The server half of the Computer Use guard (MEP-712). It runs before a call
// leaves the server, so it holds with any Desktop, new or old:
// - password, keychain and system sign-in apps named in a call are refused;
// - with allowed apps configured, JavaScript, whole-screen captures and apps
//   outside the list are refused, and every call goes only to a computer
//   that reports it enforces the list itself.
// Observe as the default is the standing-access gate's: app control needs the
// computer's switch or the owner's card, never the model's word.

import { nativeCuaCapability } from './native-cua'

const SENSITIVE = [
  'com.apple.Passwords',
  'Passwords',
  'Senhas',
  'Contraseñas',
  'com.apple.keychainaccess',
  'Keychain Access',
  'Acesso às Chaves',
  'Acceso a Llaveros',
  'com.apple.SecurityAgent',
  'SecurityAgent',
  'com.apple.coreservices.uiagent',
  'CoreServicesUIAgent',
  'com.apple.LocalAuthentication.UIAgent',
  'com.apple.LocalAuthenticationUIService',
  'com.1password.1password',
  'com.agilebits.onepassword7',
  'com.agilebits.onepassword',
  '1Password',
  '1Password 7',
  '1Password 8',
  'com.bitwarden.desktop',
  'Bitwarden',
  'org.keepassxc.keepassxc',
  'KeePassXC',
  'com.dashlane.Dashlane',
  'Dashlane',
  'com.lastpass.LastPass',
  'LastPass',
  'CredentialUIBroker',
  'consent',
  'LogonUI',
  'Credential Manager',
  'Gerenciador de Credenciais',
  'Administrador de credenciales',
]

const APP_ARGUMENTS = ['bundle_id', 'bundleId', 'app', 'app_name', 'appName', 'application', 'name']
const CAPTURES = new Set(['screenshot', 'capture', 'get_state', 'read', 'list_windows'])

export const normalizeApp = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\.(app|exe)$/i, '')
    .toLowerCase()

const SENSITIVE_KEYS = new Set(SENSITIVE.map(normalizeApp))

export type CuaArgs = { tool?: string; code?: string; arguments?: Record<string, unknown> }

function records(value: unknown, depth = 0): Record<string, unknown>[] {
  if (depth > 8 || value === null || typeof value !== 'object') return []
  if (Array.isArray(value)) return value.flatMap((item) => records(item, depth + 1))
  const record = value as Record<string, unknown>

  return [record, ...Object.values(record).flatMap((item) => records(item, depth + 1))]
}

function namedApps(args: CuaArgs): string[] {
  return records(args.arguments).flatMap((record) =>
    APP_ARGUMENTS.map((key) => record[key]).filter(
      (value): value is string => typeof value === 'string' && value.trim() !== '',
    ),
  )
}

const aimsAtProcess = (args: CuaArgs) =>
  records(args.arguments).some(
    (record) => record.pid !== undefined || record.window_id !== undefined,
  )

const REFUSED_SENSITIVE =
  'Computer Use never reads or controls password, keychain or system sign-in apps, so nothing ran.'
const REFUSED_CODE =
  'Only the allowed apps may be used here, and JavaScript cannot be limited to them, so nothing ran.'
const REFUSED_SCREEN =
  'Only the allowed apps may be seen here, so a whole-screen capture is refused. Capture one window of an allowed app instead.'
const REFUSED_OUTSIDE = 'This app is not one of the allowed apps here, so nothing ran.'
const REFUSED_OLD =
  'Only the allowed apps may be used here, and this computer’s app cannot enforce that yet, so nothing ran. Update the app on that computer.'

/** Why the server refuses this call before any computer is asked, if it does. */
export function serverCuaRefusal(
  args: CuaArgs,
  allowedApps: readonly string[],
): string | undefined {
  const named = namedApps(args)

  if (named.some((name) => SENSITIVE_KEYS.has(normalizeApp(name)))) return REFUSED_SENSITIVE
  if (!allowedApps.length) return undefined
  if (args.code !== undefined) return REFUSED_CODE
  const allowed = new Set(allowedApps.map(normalizeApp))

  if (
    nativeCuaCapability(args.tool) === 'chromeProfileV1' &&
    args.tool !== 'chrome_stop' &&
    !allowed.has('google chrome') &&
    !allowed.has('com.google.chrome')
  )
    return REFUSED_OUTSIDE

  if (named.some((name) => !allowed.has(normalizeApp(name)))) return REFUSED_OUTSIDE
  if (CAPTURES.has(args.tool ?? '') && !named.length && !aimsAtProcess(args)) return REFUSED_SCREEN

  return undefined
}

/** With the list on, a call runs only where the computer enforces the list itself. */
export async function deviceGuardRefusal(
  args: CuaArgs,
  allowedApps: readonly string[],
  guarded: () => Promise<boolean>,
): Promise<string | undefined> {
  if (!allowedApps.length) return undefined

  return (await guarded().catch(() => false)) ? undefined : REFUSED_OLD
}

/** What the call frame carries so the computer enforces the same list. */
export const cuaFrameExtras = (allowedApps: readonly string[]): { allowedApps?: string[] } =>
  allowedApps.length ? { allowedApps: [...allowedApps] } : {}
