import labels from './guide-labels.json'

type Names = Record<string, Record<string, string>>

const names: Names = labels
const languages = Object.keys(Object.values(names)[0] ?? {})

/** The app language closest to the person's: `pt_br` is `pt-BR`, and `fr-CA` reads `fr`. */
function languageOf(locale: string): string | undefined {
  const wanted = locale.replaceAll('_', '-').toLowerCase()

  return (
    languages.find((code) => code.toLowerCase() === wanted) ??
    languages.find((code) => code.toLowerCase() === wanted.split('-')[0]) ??
    languages.find((code) => code.split('-')[0] === wanted.split('-')[0])
  )
}

/** The buttons and screens a guide names in bold, as the person sees them. */
export function guideLabels(
  content: string,
  locale: string,
): { labels?: Record<string, string | undefined>; labelsNote?: string } {
  const language = languageOf(locale)

  if (!language) return {}
  const bold = new Set(
    [...content.matchAll(/\*\*([^*\n]+)\*\*/gu)].flatMap(([, text = '']) =>
      text.split(' → ').map((name) => name.trim()),
    ),
  )
  const found = Object.entries(names).filter(([name]) => bold.has(name))

  if (found.length === 0) return {}

  return {
    labels: Object.fromEntries(found.map(([name, words]) => [name, words[language]])),
    labelsNote: `Desktop names in ${language}, from this server's release. Use them exactly and never translate a name yourself. The person's app version and current choices are unknown: if they cannot see an option, ask which app and version they use.`,
  }
}
