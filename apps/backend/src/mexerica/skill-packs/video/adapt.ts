// The video editing pack: the author's own instructions with our rules in front and our runner
// beside them, which is what holds the version, the folder and the speech model (run.mjs).
import { readFileSync } from 'node:fs'

const ROOT = 'ffmpeg-skill/'
const SKILL = `${ROOT}skills/ffmpeg-skill/`
/** Sections of the author's page whose commands the runner takes. */
const KEPT = [
  '## Change a video or a sound',
  '## Somebody talks: a finished clip',
  '## What needs a tool of its own',
  '## Subtitles with approved timing',
  '## Look',
]
/** Sentences that offer what the runner refuses. */
const DROPPED = [
  '; needs `ffmpeg-skill setup speech`',
  ', `--page` (one HTML file in which a\nperson can change the clip and gets a line to paste back to you)',
  ' `ffmpeg-skill review IN` lets the person edit by hand in the browser.',
]

const own = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8')
const bytes = (text: string) => new TextEncoder().encode(text)

function instructions(page: string): string {
  const sections = page.split(/^(?=## )/mu)
  const kept = KEPT.map((title) => {
    const section = sections.find((text) => text.startsWith(`${title}\n`))

    if (!section) throw new Error(`ffmpeg-skill no longer has the section ${title}`)

    return section
  }).join('')

  return DROPPED.reduce((text, phrase) => {
    if (!text.includes(phrase)) throw new Error(`ffmpeg-skill no longer says ${phrase}`)

    return text.replace(phrase, '')
  }, kept)
}

export function videoEditing(files: Map<string, Uint8Array>): Map<string, Uint8Array> {
  const [page, license] = [`${SKILL}SKILL.md`, `${ROOT}LICENSE`].map((path) => files.get(path))

  if (!page || !license) throw new Error('ffmpeg-skill moved its SKILL.md or LICENSE')

  return new Map([
    ['LICENSE', license],
    ['skills/ffmpeg-skill/LICENSE', license],
    [
      'skills/ffmpeg-skill/SKILL.md',
      bytes(own('start.md') + instructions(new TextDecoder().decode(page))),
    ],
    ['skills/ffmpeg-skill/run.mjs', bytes(own('run.mjs'))],
  ])
}
