/**
 * The time a double click may take, the default of macOS and Windows. A press that comes sooner
 * after a card is shown is not for that card: nobody has read it yet.
 */
const DOUBLE_MS = 500

const soonAfter = (at: number) => performance.now() - at < DOUBLE_MS

/** Whether a card shown at `shownAt` is too new for a key to be meant for it. */
export const justShown = soonAfter

/** An on-screen keyboard may not say which key it was, only what it typed. */
const keyOf = (event: KeyboardEvent) => event.code || event.key

/** The key that answered a card, and when it was last pressed. */
let pressed: { key: string; at: number } | undefined

/** Whether `event` still belongs to the press that answered a card: held, or pressed again at once. */
export function samePress(event: KeyboardEvent) {
  if (pressed?.key !== keyOf(event) || !(event.repeat || soonAfter(pressed.at))) return false
  pressed.at = performance.now()

  return true
}

/**
 * A card was just answered, by a key or by a click: what is left of that press answers no other
 * card, sends no message and presses no other button. The next press of its own ends this, so
 * nobody who means a second answer waits for it.
 */
export function onlyThisPress(event?: KeyboardEvent) {
  if (event) pressed = { key: keyOf(event), at: performance.now() }
  window.addEventListener('click', stopSameClick, true)
  window.addEventListener('keydown', stopSameKey, true)
}

function stop(event: Event) {
  event.preventDefault()
  event.stopImmediatePropagation()
}

/** The system counts the clicks of a double one, by their time and place; a click made by a key counts 0. */
function stopSameClick(event: MouseEvent) {
  if (event.detail === 1) window.removeEventListener('click', stopSameClick, true)
  else if (event.detail > 1) stop(event)
}

function stopSameKey(event: KeyboardEvent) {
  if (['Control', 'Meta', 'Alt', 'Shift'].includes(event.key)) return
  if (samePress(event)) return stop(event)
  pressed = undefined
  window.removeEventListener('keydown', stopSameKey, true)
}
