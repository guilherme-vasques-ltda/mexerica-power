/** Bundled guides use Markdown headings. Keep subsections with their parent.
 * A missing or ambiguous title returns the index instead of an unrelated chapter. */
export function docSection(markdown: string, section: string): string {
  const headings = [...markdown.matchAll(/^(#{2,6}) (.+)$/gmu)]
  const titles = headings.map((heading) => heading[2]!.trim())
  const index = () => titles.map((name, i) => `${i + 1}. ${name}`).join('\n')

  if (section === 'list') return index()
  const numeric = /^[1-9]\d*$/u.test(section)
  const position = numeric ? Number(section) - 1 : titles.indexOf(section)
  const start = headings[position]

  if (!start || (!numeric && titles.lastIndexOf(section) !== position)) return index()
  const end = headings.slice(position + 1).find((heading) => heading[1]!.length <= start[1]!.length)

  return markdown.slice(start.index, end?.index ?? markdown.length).trim()
}
