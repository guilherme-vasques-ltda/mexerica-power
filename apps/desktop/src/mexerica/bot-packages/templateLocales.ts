import type { BotTemplate } from '../../api/bot-import-types.ts'

import type { CatalogMessages } from './packageLocales.ts'

export function localizeTemplateCard(
  template: BotTemplate,
  messages: CatalogMessages = {},
): BotTemplate {
  const tr = (value: string) => messages[value] ?? value

  return {
    ...template,
    name: tr(template.name),
    category: tr(template.category),
    summary: tr(template.summary),
    highlights: template.highlights.map(tr),
    examples: template.examples.map(tr),
    integrations: template.integrations.map((item) => ({ ...item, reason: tr(item.reason) })),
    ...(template.routines && {
      routines: template.routines.map(({ key, name }) => ({ key, name: tr(name) })),
    }),
  }
}
