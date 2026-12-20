// Settings and shortcut rules for dictation in other apps, shared by the window and the main
// process. Runtime imports stay free of Electron so this loads under plain `node --test`.

export const MAX_GLOBAL_DICTATION_MS = 5 * 60_000
/**
 * Four keys on purpose: Ctrl/Cmd+Shift+D is taken by VS Code, Chrome, Firefox, Slack and
 * Finder, and a global shortcut swallows the keys for every other app.
 */
export const DEFAULT_GLOBAL_DICTATION_SHORTCUT = 'CommandOrControl+Alt+Shift+D'
export const DEFAULT_GLOBAL_DICTATION_ENABLED = true

export type GlobalDictationSettings = { enabled: boolean; shortcut: string }

const ACCELERATOR_MODIFIERS = new Set([
  'CommandOrControl',
  'Command',
  'Control',
  'Alt',
  'Option',
  'Shift',
])

/** One or more modifiers and one key: a bare key would be swallowed in every app. */
export function isValidShortcut(value: string): boolean {
  const parts = value.trim().split('+')
  const key = parts.at(-1) ?? ''
  const modifiers = parts.slice(0, -1)

  return (
    value.trim().length <= 64 &&
    modifiers.length > 0 &&
    modifiers.every((part) => ACCELERATOR_MODIFIERS.has(part)) &&
    new Set(modifiers).size === modifiers.length &&
    /^([A-Z0-9.,/]|Space|F([1-9]|1\d|2[0-4]))$/.test(key)
  )
}

/** Reads saved settings, falling back to the defaults for anything missing or malformed. */
export function parseGlobalDictationSettings(raw: unknown): GlobalDictationSettings {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>

  return {
    enabled: typeof value.enabled === 'boolean' ? value.enabled : DEFAULT_GLOBAL_DICTATION_ENABLED,
    shortcut:
      typeof value.shortcut === 'string' && isValidShortcut(value.shortcut)
        ? value.shortcut.trim()
        : DEFAULT_GLOBAL_DICTATION_SHORTCUT,
  }
}

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'OS'])

/**
 * Builds an Electron accelerator from a pressed key combination, or null while only
 * modifiers are held or when no modifier is used (a bare key would hijack typing).
 */
export function acceleratorFromKeys(
  event: {
    key: string
    code: string
    ctrlKey: boolean
    metaKey: boolean
    altKey: boolean
    shiftKey: boolean
  },
  mac: boolean,
): string | null {
  if (MODIFIER_KEYS.has(event.key)) return null
  const fromCode = /^Key([A-Z])$/.exec(event.code)?.[1] ?? /^Digit(\d)$/.exec(event.code)?.[1]
  const named: Record<string, string> = { Space: 'Space', Period: '.', Comma: ',', Slash: '/' }
  const key =
    fromCode ?? named[event.code] ?? (/^F([1-9]|1\d|2[0-4])$/.test(event.key) ? event.key : null)

  if (!key) return null
  const modifiers = [
    (mac ? event.metaKey : event.ctrlKey) ? 'CommandOrControl' : null,
    mac && event.ctrlKey ? 'Control' : null,
    event.altKey ? 'Alt' : null,
    event.shiftKey ? 'Shift' : null,
  ].filter((part): part is string => part !== null)

  if (modifiers.length === 0) return null

  return [...modifiers, key].join('+')
}

/** Electron accelerator to the app's 'mod+shift+d' combo form used by Kbd and comboText. */
export function acceleratorToCombo(accelerator: string): string {
  const names: Record<string, string> = {
    CommandOrControl: 'mod',
    Command: 'mod',
    Control: 'ctrl',
    Alt: 'alt',
    Option: 'alt',
    Shift: 'shift',
  }

  return accelerator
    .split('+')
    .map((part) => names[part] ?? part.toLowerCase())
    .join('+')
}
