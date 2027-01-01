import { t } from '../../i18n/index.ts'

const NAMES: Record<string, () => string> = {
  cwd: () => t('Folder'),
  query: () => t('Search for|data'),
  title: () => t('Title'),
  reponame: () => t('Repository'),
  repository: () => t('Repository'),
  label: () => t('Step'),
}

/** The plain name of a field tools often take; any other keeps the name it came with. */
export function dataName(name: string): string {
  const known = name.toLowerCase().replace(/[^a-z]/gu, '')

  return Object.hasOwn(NAMES, known) ? NAMES[known]!() : name
}

/** The fields by their plain names, the Agent's own note about its step last. Two are never given one name. */
export function namedFacts(input: Record<string, string | number | boolean>) {
  const fields = Object.entries(input)
  const isNote = (name: string) => name === 'label'
  const ordered = [
    ...fields.filter(([name]) => !isNote(name)),
    ...fields.filter(([name]) => isNote(name)),
  ]
  const names = ordered.map(([name]) => dataName(name))

  return ordered.map(([name, value], index) => {
    const shown = names[index]!
    const once = names.indexOf(shown) === names.lastIndexOf(shown) && !(shown in input)

    return [once ? shown : name, String(value)] as const
  })
}
