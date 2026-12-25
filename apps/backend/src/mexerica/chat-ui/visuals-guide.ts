// Visuals in answers (owner's request, 19/12/2026): when a picture explains an idea better than
// words, a Bot or Berga adds one. On by default; a team administrator turns it off in Settings →
// General (the `visuals` switch beside link previews and maps).
import { mongoChatPreviewSettingsStore } from './previews-settings'

import type { ChatPreviewSettingsStore } from './previews-settings'

const LINES = [
  'When a picture explains better than words (a UI change, a new screen, a before-and-after, a complex flow), add one; skip it for simple answers.',
  '- Flows, states, architecture: a ```mermaid block.',
  '- If render_ui offers an interactive draft for the request, use it for a board, place layout or quantity estimate. Include the takeaway in the reply. In a Bot chat always post the answer in words too, for people who cannot see the card.',
  '- Screen ideas: a small HTML mockup with fictional data, captured as PNG with a headless browser. For data, prefer render_chart when available. Use PNG for static exports. Existing screens: a screenshot. Illustrations only when your own model generates images; never another image service.',
  'Save images in `assets/` at the working folder root (PNG/JPEG/GIF/WebP, under 5 MB, at most 8) and show each with `![what it shows](assets/name.png)` on its own line.',
  'Labels in the person’s language; never secrets, tokens, personal data or real customer data in an image.',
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
