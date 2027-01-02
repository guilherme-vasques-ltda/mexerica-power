// ⌘1…⌘9 pick the picker's first models while it is open. The desktop shell turns those keys into
// "select tab" shortcuts before the page sees them, so the open picker claims them there too.

type NumberKey = Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>

/** 0 for ⌘1 (Ctrl+1 off macOS) up to 8 for ⌘9; null for any other key. */
export function numberShortcutIndex(event: NumberKey, mac: boolean): number | null {
  if (event.altKey || event.shiftKey) return null
  if (mac ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey) return null

  return /^[1-9]$/u.test(event.key) ? Number(event.key) - 1 : null
}

/** The index a shell "select-tab-N" shortcut stands for, or null. */
export function tabShortcutIndex(action: string): number | null {
  const match = /^select-tab-([1-9])$/u.exec(action)

  return match ? Number(match[1]) - 1 : null
}

let claims = 0

/** While a claim is held the workspace leaves ⌘1…⌘9 to the picker. Returns the release. */
export function claimNumberShortcuts(): () => void {
  claims += 1
  let released = false

  return () => {
    if (released) return
    released = true
    claims -= 1
  }
}

export function numberShortcutsClaimed(): boolean {
  return claims > 0
}
