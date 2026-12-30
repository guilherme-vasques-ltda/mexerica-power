import { t } from '../../i18n'

import { reviewTime } from './frames'

import type { ReviewSource } from './frames'

export type Note = { id: number; time: number; text: string; source: ReviewSource; image?: Blob }

export function reviewDraft(notes: readonly Note[], paths: readonly string[]) {
  const groups: { source: ReviewSource; lines: string[] }[] = []
  let imageIndex = 0

  if (notes.filter(({ image }) => image).length !== paths.length)
    throw new Error('Incomplete frame attachments')

  for (const { time, text, source, image } of notes) {
    const file = image ? paths[imageIndex++]?.split(/[\\/]/u).at(-1) : undefined

    if (image && !file) throw new Error('Missing frame filename')
    const line = [`[${reviewTime(time)}]`, text, file ? `(${file})` : ''].filter(Boolean).join(' ')
    const group = groups.find(
      (entry) => entry.source.key === source.key && entry.source.label === source.label,
    )

    if (group) group.lines.push(line)
    else groups.push({ source, lines: [line] })
  }

  const counts = new Map<string, number>()

  for (const { source } of groups) counts.set(source.label, (counts.get(source.label) ?? 0) + 1)
  const numbered = new Map<string, number>()

  return groups
    .map(({ source: { label }, lines }) => {
      let title = label

      if ((counts.get(label) ?? 0) > 1) {
        const number = (numbered.get(label) ?? 0) + 1

        numbered.set(label, number)
        title = `${label} · ${t('Version')} ${number}`
      }

      return [`${t('Video review')} — ${title}`, ...lines].join('\n')
    })
    .join('\n\n')
}
