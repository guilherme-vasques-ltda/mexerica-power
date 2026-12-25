// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Reviewed lists for "open X": what people call an app, and the few sites opened by name.
// A name only ever selects an entry here; nothing the person says becomes part of an address.
import { normalize } from './surface-policy.ts'

/** Case, accents, spaces, hyphens and invisible marks never tell two names apart. */
export const nameKey = (value: string) => normalize(value).replace(/[\s\p{Cf}\p{Pd}]+/gu, '')

const table = <T>(rows: readonly (readonly [names: readonly string[], value: T])[]) =>
  new Map(rows.flatMap(([names, value]) => names.map((name) => [nameKey(name), value] as const)))

/** Nicknames and Portuguese names, by the `.app` file name each one stands for. */
const NICKNAMES = table<readonly string[]>([
  [['notas'], ['Notes']],
  [['calendário', 'agenda'], ['Calendar']],
  [['lembretes'], ['Reminders']],
  [['mensagens'], ['Messages']],
  [['fotos'], ['Photos']],
  [['música', 'músicas'], ['Music']],
  [['mapas'], ['Maps']],
  [['contatos'], ['Contacts']],
  [['calculadora'], ['Calculator']],
  [['relógio'], ['Clock']],
  [['pré-visualização', 'visualização'], ['Preview']],
  [['editor de texto'], ['TextEdit']],
  [['monitor de atividade'], ['Activity Monitor']],
  [['chrome'], ['Google Chrome']],
  [['edge'], ['Microsoft Edge']],
  [['brave'], ['Brave Browser']],
  [['word'], ['Microsoft Word']],
  [['excel'], ['Microsoft Excel']],
  [['powerpoint'], ['Microsoft PowerPoint']],
  [['outlook'], ['Microsoft Outlook']],
  [['teams'], ['Microsoft Teams', 'Microsoft Teams (work or school)', 'Microsoft Teams classic']],
  [['vs code', 'visual studio'], ['Visual Studio Code']],
  [['zoom'], ['zoom.us']],
  [['whats', 'zap'], ['WhatsApp']],
])

/** Sites opened by name when no installed app has it. No bank, payment or sign-in address. */
const SITES = table<string>([
  [['YouTube'], 'https://www.youtube.com/'],
  [['Google'], 'https://www.google.com/'],
  [['Gmail'], 'https://mail.google.com/'],
  [['Google Drive'], 'https://drive.google.com/'],
  [['Google Docs'], 'https://docs.google.com/'],
  [['Google Agenda', 'Google Calendar'], 'https://calendar.google.com/'],
  [['Google Maps'], 'https://www.google.com/maps'],
  [['WhatsApp', 'WhatsApp Web', 'whats', 'zap'], 'https://web.whatsapp.com/'],
  [['Instagram'], 'https://www.instagram.com/'],
  [['Facebook'], 'https://www.facebook.com/'],
  [['LinkedIn'], 'https://www.linkedin.com/'],
  [['Twitter'], 'https://x.com/'],
  [['TikTok'], 'https://www.tiktok.com/'],
  [['Reddit'], 'https://www.reddit.com/'],
  [['Pinterest'], 'https://www.pinterest.com/'],
  [['Wikipedia'], 'https://www.wikipedia.org/'],
  [['Netflix'], 'https://www.netflix.com/'],
  [['Spotify'], 'https://open.spotify.com/'],
  [['GitHub'], 'https://github.com/'],
  [['Notion'], 'https://www.notion.so/'],
  [['Figma'], 'https://www.figma.com/'],
  [['Canva'], 'https://www.canva.com/'],
  [['ChatGPT'], 'https://chatgpt.com/'],
  [['Claude'], 'https://claude.ai/'],
  [['Gemini'], 'https://gemini.google.com/'],
])

export const appFileNames = (name: string): readonly string[] => NICKNAMES.get(nameKey(name)) ?? []

export const knownSite = (name: string): string | null => SITES.get(nameKey(name)) ?? null

export const knownSites = (): readonly string[] => [...new Set(SITES.values())]
