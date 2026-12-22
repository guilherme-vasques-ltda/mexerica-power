// Whether a recording becomes a summary as soon as it stops, on this computer. On by default.
const KEY = 'mexerica.meetings.summary'

/** Only the stored value "0" turns it off. */
export function readMeetingSummaryPref(): boolean {
  try {
    return localStorage.getItem(KEY) !== '0'
  } catch {
    return true
  }
}

export function saveMeetingSummaryPref(next: boolean): void {
  try {
    localStorage.setItem(KEY, next ? '1' : '0')
  } catch {
    // Without storage the choice is only for this recording.
  }
}
