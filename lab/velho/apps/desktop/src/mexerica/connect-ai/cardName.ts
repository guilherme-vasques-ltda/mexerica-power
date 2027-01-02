import { t } from '../../i18n'

import { CONNECT_AI_PROVIDERS } from './catalog'

import type { CardId } from './connectAiDraft'

/** The name a card shows, and the runtime it adds is named. */
export function cardName(id: CardId): string {
  if (id === 'mexerica') return t('Mexerica AI')
  if (id === 'other') return t('Other compatible AI')

  return CONNECT_AI_PROVIDERS.find((provider) => provider.id === id)?.name ?? id
}

/** What a card being filled in is called: an address of the person's own goes by its host. */
export function cardTitle(id: CardId | null, url: string): string {
  return id && id !== 'other' ? cardName(id) : URL.parse(url.trim())?.hostname || cardName('other')
}
