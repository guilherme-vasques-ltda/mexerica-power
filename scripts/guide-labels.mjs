// Names, in every language, of the buttons and screens that these guide sections mention in bold.
// Berga reads the guides in English and answers with the names on the person's own screen.
// Run `node scripts/guide-labels.mjs` after changing one of the sections or a label they use.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = new URL('../apps/', import.meta.url)
const GUIDES = 'backend/src/lib/agent/builtin-skills/skills/mexerica/references/'
const LOCALES = 'desktop/src/i18n/locales/'

export const OUTPUT = new URL('backend/src/mexerica/berga/guide-labels.json', root)

/** Each guide file and the headings whose labels are kept. */
export const SECTIONS = {
  'automations-calendar-loops': [
    'Test automation savings',
    'Email when a private routine finishes',
    'Use a time range in a new Google Calendar event',
  ],
  'bots-sessions-tasks': ['Attach files to an answer', 'Quoting part of a message (Desktop)'],
  'client-surfaces': ['Find an Appearance setting on Desktop', 'Locate an unread reply on Desktop'],
  'memories-and-skills': ['Review a skill update on Desktop'],
}

const read = (path) => readFileSync(new URL(path, root), 'utf8')

export function sectionOf(markdown, heading) {
  const lines = markdown.split('\n')
  const start = lines.findIndex((line) => /^#{2,6} /u.test(line) && line.endsWith(` ${heading}`))

  if (start === -1) throw new Error(`No section "${heading}"`)
  const level = lines[start].indexOf(' ')
  const length = lines
    .slice(start + 1)
    .findIndex((line) => /^#{2,6} /u.test(line) && line.indexOf(' ') <= level)

  return lines.slice(start, length === -1 ? undefined : start + 1 + length).join('\n')
}

/** "**Settings → Appearance**" names two places. */
export const boldNames = (text) =>
  [...text.matchAll(/\*\*([^*\n]+)\*\*/gu)].flatMap(([, bold]) =>
    bold.split(' → ').map((name) => name.trim()),
  )

export function guideLabels() {
  const locales = readdirSync(new URL(LOCALES, root))
    .filter((file) => file.endsWith('.json'))
    .sort()
    .map((file) => [file.slice(0, -5), JSON.parse(read(LOCALES + file))])
  const names = Object.entries(SECTIONS).flatMap(([guide, headings]) =>
    headings.flatMap((heading) => boldNames(sectionOf(read(`${GUIDES}${guide}.md`), heading))),
  )

  return Object.fromEntries(
    [...new Set(names)].sort().map((name) => {
      const missing = locales.filter(([, words]) => !words[name]).map(([code]) => code)

      if (missing.length > 0)
        throw new Error(`"${name}" is not on a Desktop screen in ${missing.join(', ')}`)

      return [name, Object.fromEntries(locales.map(([code, words]) => [code, words[name]]))]
    }),
  )
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  writeFileSync(OUTPUT, `${JSON.stringify(guideLabels(), null, 2)}\n`)
