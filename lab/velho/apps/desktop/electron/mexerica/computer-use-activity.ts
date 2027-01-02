// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Whether a bot is using this computer right now (MEP-1077): the app shows Stop while one is,
// and Resume while the person has paused computer use. Free of Electron so it loads under
// plain `node --test`.

/** A bot counts as using the computer for this long after its last call. */
export const COMPUTER_USE_ACTIVE_MS = 60_000

let lastUse = 0
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

/** Tells everyone watching that the state may have changed (a call, a pause or a resume). */
export function computerUseChanged(): void {
  for (const listener of listeners) listener()
}

export function computerUseActive(now = Date.now()): boolean {
  return lastUse > 0 && now - lastUse < COMPUTER_USE_ACTIVE_MS
}

/** A bot's call is about to run on this computer. */
export function noteComputerUse(now = Date.now()): void {
  const was = computerUseActive(now)

  lastUse = now
  clearTimeout(timer)
  timer = setTimeout(computerUseChanged, COMPUTER_USE_ACTIVE_MS)
  timer.unref?.()
  if (!was) computerUseChanged()
}

export function onComputerUseChange(listener: () => void): () => void {
  listeners.add(listener)

  return () => listeners.delete(listener)
}
