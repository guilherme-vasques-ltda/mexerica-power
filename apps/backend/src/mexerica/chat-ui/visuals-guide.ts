// Visuals in answers (owner's request, 19/12/2026): when a picture explains an idea better than
// words, a Bot or Berga adds one. On by default; a team administrator turns it off in Settings →
// General (the `visuals` switch beside link previews and maps).
import { mongoChatPreviewSettingsStore } from './previews-settings'

import type { ChatPreviewSettingsStore } from './previews-settings'

const WHEN =
  'When a visual makes an idea easier to grasp, especially a UI or UX change, a new screen, a before-and-after comparison or a complex flow, add one to your answer instead of describing it at length. Skip it for simple answers, short lists and messages to send.'

const DIAGRAM =
  '- Flow, sequence, states or architecture: a ```mermaid code block. The app draws it as a diagram the reader can enlarge.'

const FILE_KINDS = [
  '- Screen idea, before and after, simple mockup: a small HTML page with fictional data, captured as a PNG with a headless browser (for example Playwright, or Chromium with --screenshot). For a before and after, put one column per idea side by side, the current screen on top and the screen with the idea below, labelled in the person’s language (for example “Hoje” and “Com a ideia”).',
  '- Numbers to compare: a chart saved as a PNG, or a nuphos-visualize block when the reader should interact with it.',
  '- A screen that already exists in the project: a screenshot of the app running from this working folder.',
  '- An illustration: only when your own model generates images. Never sign up for, or call, another image service to do it.',
]

const FILES = [
  'Save each image in an `assets/` folder at the root of the working folder (create it when missing), with a short descriptive name, as PNG, JPEG, GIF or WebP (export SVG to PNG), under 5 MB and at most 8 per answer.',
  'Show it where it belongs in the answer with `![what it shows](assets/name.png)` on a line of its own: the app uploads it and shows it inline on Desktop, iOS and Android, and a click enlarges it. If the image line stays as text in your answer, send the file with the file-transfer skill instead.',
]

const SAFE =
  'Write the alt text and every label in the person’s language. Never put secrets, tokens, personal data, internal addresses or real customer data in an image; mockups use fictional data.'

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
  const body = [
    WHEN,
    'Pick the lightest visual that does the job:',
    DIAGRAM,
    ...FILE_KINDS,
    ...FILES,
    SAFE,
  ]

  return `# Visuals in your answers\n${body.join('\n')}`
}
