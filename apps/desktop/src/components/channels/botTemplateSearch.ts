// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { foldForSearch } from '../../mexerica/search/inboxMatch.ts'

import type { BotTemplateCard } from './botTemplates'

const fold = (text: string) => foldForSearch(text).replaceAll('e-mail', 'email')

/** The templates whose name, category, summary, highlights or commands and integrations hold every word typed. */
export function filterBotTemplates<
  T extends Pick<BotTemplateCard, 'name' | 'category' | 'summary' | 'author' | 'highlights'> & {
    integrations: { name: string }[]
    commands?: { key: string }[]
  },
>(templates: T[], query: string) {
  const words = fold(query).split(/\s+/).filter(Boolean)

  if (words.length === 0) return templates

  return templates.filter((template) => {
    const haystack = fold(
      [
        template.name,
        template.category,
        template.summary,
        template.author,
        ...template.highlights,
        ...(template.commands ?? []).map(({ key }) => `/${key}`),
        ...template.integrations.map((item) => item.name),
      ].join('\n'),
    )

    return words.every((word) => haystack.includes(word))
  })
}

/** One section per category, in the order the catalog first names each one. */
export function groupBotTemplates(templates: BotTemplateCard[]) {
  const groups = new Map<string, BotTemplateCard[]>()

  for (const template of templates) {
    const list = groups.get(template.category)

    if (list) list.push(template)
    else groups.set(template.category, [template])
  }

  return [...groups].map(([category, list]) => ({ category, templates: list }))
}
