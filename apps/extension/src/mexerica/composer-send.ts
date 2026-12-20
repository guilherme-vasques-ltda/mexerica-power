export type ComposerSendKeyMode = 'enter-to-send' | 'enter-for-newline'

export function readComposerSendKeyMode(value: unknown): ComposerSendKeyMode {
  return value === 'enter-for-newline' ? value : 'enter-to-send'
}

type ComposerKey = Pick<
  KeyboardEvent,
  | 'key'
  | 'isComposing'
  | 'keyCode'
  | 'defaultPrevented'
  | 'shiftKey'
  | 'altKey'
  | 'metaKey'
  | 'ctrlKey'
  | 'repeat'
>

export function composerKeyAction(
  key: ComposerKey,
  mode: ComposerSendKeyMode,
  mac: boolean,
  running: boolean,
): 'send' | 'consume' | 'native' {
  if (
    key.key !== 'Enter' ||
    key.shiftKey ||
    key.defaultPrevented ||
    key.isComposing ||
    key.keyCode === 229
  )
    return 'native'
  if (mode === 'enter-for-newline') {
    const modifier = mac ? key.metaKey && !key.ctrlKey : key.ctrlKey && !key.metaKey

    if (!modifier || key.altKey) return 'native'
    if (running) return 'consume'
  }

  return key.repeat ? 'consume' : 'send'
}
