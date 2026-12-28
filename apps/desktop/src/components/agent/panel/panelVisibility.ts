/** The panel is on screen unless its host says otherwise. */
export function panelVisible(open: boolean | undefined): boolean {
  return open ?? true
}

/** The home is what the user sees: an on-screen panel not showing a conversation. */
export function homeVisible(panelOnScreen: boolean, showingConversationPage: boolean): boolean {
  return panelOnScreen && !showingConversationPage
}
