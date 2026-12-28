// Visuals in answers (owner's request, 19/12/2026): when a picture explains an idea better than
// words, a Bot or Berga adds one. On by default; a team administrator turns it off in Settings →
// General (the `visuals` switch beside link previews and maps).
import { mongoChatPreviewSettingsStore } from './previews-settings'

import type { ChatPreviewSettingsStore } from './previews-settings'

const LINES = [
  'Add a visual only when it helps. Give the answer in words too.',
  'Use ```mermaid for flows. If available, prefer render_chart for data and render_ui for boards, layouts and estimates.',
  'Screens: screenshot the original or a small HTML mockup with fictional data. Illustrate only with your own model, never another service.',
  'Save up to 8 PNG/JPEG/GIF/WebP images under 5 MB each in root `assets/`. Show each alone on a line: `![what it shows](assets/name.png)`.',
  'Use the person’s language. Never include secrets, tokens, personal or real customer data.',
]

/** The visuals guide for a Bot's or Berga's turn, or null when the team turned visuals off. */
export async function chatVisualsGuide(
  teamId: string | null | undefined,
  store: ChatPreviewSettingsStore = mongoChatPreviewSettingsStore(),
): Promise<string | null> {
  if (!teamId) return null
  const on = await store
    .read(teamId)
    .then((settings) => settings.visuals)
    .catch(() => false)

  if (!on) return null

  return `# Visuals in your answers\n${LINES.join('\n')}`
}
