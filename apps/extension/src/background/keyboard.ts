type KeyDefinition = { key: string; code: string; keyCode: number; text?: string }

const KEYS: Record<string, KeyDefinition> = {
  Enter: { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' },
  Space: { key: ' ', code: 'Space', keyCode: 32, text: ' ' },
  Backspace: { key: 'Backspace', code: 'Backspace', keyCode: 8 },
  Tab: { key: 'Tab', code: 'Tab', keyCode: 9 },
  Escape: { key: 'Escape', code: 'Escape', keyCode: 27 },
  PageUp: { key: 'PageUp', code: 'PageUp', keyCode: 33 },
  PageDown: { key: 'PageDown', code: 'PageDown', keyCode: 34 },
  End: { key: 'End', code: 'End', keyCode: 35 },
  Home: { key: 'Home', code: 'Home', keyCode: 36 },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
  Delete: { key: 'Delete', code: 'Delete', keyCode: 46 },
}

/** Builds the keyDown/keyUp pair Chrome needs to run a key's default action. */
export function keyEvents(name: string): Record<string, unknown>[] {
  const definition = KEYS[name === ' ' ? 'Space' : name]

  if (!definition) {
    return [
      { type: 'keyDown', key: name },
      { type: 'keyUp', key: name },
    ]
  }
  const { key, code, keyCode, text } = definition
  const base = { key, code, windowsVirtualKeyCode: keyCode }

  return [
    text
      ? { ...base, type: 'keyDown', text, unmodifiedText: text }
      : { ...base, type: 'rawKeyDown' },
    { ...base, type: 'keyUp' },
  ]
}
