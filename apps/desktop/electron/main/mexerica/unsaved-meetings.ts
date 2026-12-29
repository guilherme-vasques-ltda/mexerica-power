const unsavedMeetings = new Set<number>()

/** Whether an automatic restart now would lose a meeting in some window. */
export const meetingUnsaved = () => unsavedMeetings.size > 0

export function meetingStarted(window: number): void {
  unsavedMeetings.add(window)
}

/** Saved, closed, or gone with its page. */
export function meetingEnded(window: number): void {
  unsavedMeetings.delete(window)
}
