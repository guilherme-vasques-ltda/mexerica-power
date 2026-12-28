// Which windows have a meeting no note holds yet: recorded, transcribed, saved or kept in the bar.
// Apart from the microphone's bridge, so the updater asks without loading it.

/** Renderers with such a meeting, and since when. */
const unsavedMeetings = new Map<number, number>()

/** Audio kept for longer than this no longer holds an automatic update: past a weekend or a
 * short trip, nobody is coming back for it. */
export const UNSAVED_MEETING_MS = 7 * 24 * 60 * 60_000

/** Whether an automatic restart now would lose a meeting in some window. */
export const meetingUnsaved = () =>
  [...unsavedMeetings.values()].some((since) => Date.now() - since < UNSAVED_MEETING_MS)

/** Told again, a window keeps the time it first said so. */
export function meetingStarted(window: number): void {
  if (!unsavedMeetings.has(window)) unsavedMeetings.set(window, Date.now())
}

/** Saved, closed, or gone with its page. */
export function meetingEnded(window: number): void {
  unsavedMeetings.delete(window)
}
