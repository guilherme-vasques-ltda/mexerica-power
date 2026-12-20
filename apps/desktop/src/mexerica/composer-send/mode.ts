export type ComposerSendKeyMode = 'enter-to-send' | 'enter-for-newline'

export const DEFAULT_COMPOSER_SEND_KEY_MODE: ComposerSendKeyMode = 'enter-to-send'
export const MOD_ENTER = 'mod+enter'

export function parseComposerSendKeyMode(value: unknown): ComposerSendKeyMode {
  return value === 'enter-for-newline' ? value : DEFAULT_COMPOSER_SEND_KEY_MODE
}

type EnterKey = Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'>

export function hasPrimaryModifier(event: EnterKey, mac: boolean): boolean {
  return mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
}

export function composerSendKey(mode: ComposerSendKeyMode): string {
  return mode === 'enter-for-newline' ? MOD_ENTER : 'enter'
}

export function composerNewlineKeys(mode: ComposerSendKeyMode): string[] {
  return mode === 'enter-for-newline' ? ['enter', 'shift+enter'] : ['shift+enter']
}

export function keyboardSendMode(mode: ComposerSendKeyMode): 'queue' | undefined {
  return mode === 'enter-for-newline' ? 'queue' : undefined
}

export function isComposerSendKey(
  event: EnterKey,
  mode: ComposerSendKeyMode,
  mac: boolean,
): boolean {
  if (event.key !== 'Enter' || event.shiftKey) return false
  if (mode === 'enter-to-send') return true

  return !event.altKey && hasPrimaryModifier(event, mac)
}

export function isComposingKey(
  event: Pick<KeyboardEvent, 'isComposing' | 'keyCode'>,
  composing: boolean,
): boolean {
  return composing || event.isComposing || event.keyCode === 229
}
