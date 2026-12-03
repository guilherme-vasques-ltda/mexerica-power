import { derivedMexeriquinha, isMexeriquinha } from '../../mexerica/mexeriquinhas.ts'

import type { BotTemplate } from '../../api/bot-import-types'

/**
 * The Mexeriquinha each template of the shared catalog wears. The catalog still names one of
 * the old characters, which this app no longer offers; it is left as it is.
 */
const TEMPLATE_ROLES: Readonly<Record<string, string>> = {
  // "Nubie the First": shows people around, connects their tools, sets up their first Bots.
  'nuphos-guide': 'pomita',
}

/** A template naming a Mexeriquinha wears it; else its role above, or a default its id picks. */
export function templateRole(template: Pick<BotTemplate, 'id' | 'avatar'>): string {
  if (isMexeriquinha(template.avatar)) return template.avatar

  return TEMPLATE_ROLES[template.id] ?? derivedMexeriquinha(template.id)
}
