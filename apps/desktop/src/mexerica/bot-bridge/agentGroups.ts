// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { BOTS_SECTION, foldKey } from '../../components/sidebar/chat-sections.ts'
import { t } from '../../i18n/index.ts'

import type { Item, Section } from '../../components/sidebar/types'
import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'

/** The one row that holds every chat with a Capy Captain. */
export const CAPY_GROUP_KEY = 'external-agents:capy'

/**
 * Chats with Capy Captains go under one "Capy" row, folded until opened, where the first of
 * them was; a click on the row opens or folds it. Everything else stays as it was.
 */
export function groupAgentChats<T extends Item>(
  items: T[] | undefined,
  links: readonly BridgeLink[],
  toggle: (section: Pick<Section, 'title'>) => void,
): (T | Item)[] | undefined {
  if (!items) return items
  const captains = new Set(
    links
      .filter((link) => link.providerId === 'capy')
      .flatMap((link) =>
        link.conversations
          .filter((grant) => grant.kind === 'direct')
          .map((grant) => `agent-session:${grant.channel}`),
      ),
  )
  const first = items.findIndex((item) => captains.has(item.key))

  if (first < 0) return items
  const count = items.filter((item) => captains.has(item.key)).length
  const group: Item = {
    key: CAPY_GROUP_KEY,
    label: 'Capy',
    channel: true,
    enabled: true,
    note: t('External'),
    preview: count === 1 ? t('1 Captain') : t('{n} Captains', { n: count }),
    time: items[first]?.time,
    onActivate: () => toggle({ title: foldKey({ title: BOTS_SECTION }, CAPY_GROUP_KEY) }),
  }

  return items.flatMap((item, index) => {
    const nested = captains.has(item.key) ? { ...item, parentKey: CAPY_GROUP_KEY } : item

    return index === first ? [group, nested] : [nested]
  })
}
