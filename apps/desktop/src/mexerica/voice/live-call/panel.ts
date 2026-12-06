/**
 * A call belongs to the panel that shows its conversation. A side panel that closes keeps its chat
 * mounted, so the call bar and its hang-up button vanish with it: the call ends there and then,
 * never left with the microphone open and nothing on screen to show it.
 */
export function endCallWithPanel(
  panel: { visible: boolean },
  sessionId: string,
  end: (sessionId: string) => void,
) {
  if (sessionId && !panel.visible) end(sessionId)
}
