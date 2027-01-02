// The name and description at the top of SKILL.md, which an AI reads to know when to use the skill.
import yaml from 'yaml'

const HEADER = /^\uFEFF?---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/u

const textOf = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

export function readHeader(markdown: string): { name: string; description: string } | null {
  const raw = HEADER.exec(markdown)?.[1]

  try {
    const data = yaml.parse(raw ?? '', { logLevel: 'error' }) as Record<string, unknown> | null

    return { name: textOf(data?.name), description: textOf(data?.description) }
  } catch {
    return null
  }
}

/** `markdown` with this description, the rest as it was; null when its header cannot be read. */
export function withDescription(markdown: string, name: string, description: string) {
  const found = HEADER.exec(markdown)
  // `{}` is the header of a file that has none; written as a block once it has fields.
  const document = yaml.parseDocument(found?.[1]?.trim() ? found[1] : '{}', { logLevel: 'error' })

  if (document.errors.length > 0 || !yaml.isMap(document.contents)) return null
  document.contents.flow = false
  if (!textOf(document.get('name'))) document.set('name', name)
  document.set('description', description)
  const body = found ? markdown.slice(found[0].length) : `\n${markdown.replace(/^\uFEFF/u, '')}`

  return `---\n${document.toString({ lineWidth: 0 }).trimEnd()}\n---\n${body}`
}
