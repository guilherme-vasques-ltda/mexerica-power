const OPEN = 'mexerica:open-quick-question'

/** Asks the window's active pane of `teamId` to show the quick question. */
export function openQuickQuestion(teamId: string): void {
  window.dispatchEvent(new CustomEvent(OPEN, { detail: teamId }))
}

export function onOpenQuickQuestion(listener: (teamId: string) => void): () => void {
  const handle = (event: Event) => listener((event as CustomEvent<string>).detail)

  window.addEventListener(OPEN, handle)

  return () => window.removeEventListener(OPEN, handle)
}
