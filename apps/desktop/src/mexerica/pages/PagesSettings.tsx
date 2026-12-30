import { Tabs } from '@base-ui/react/tabs'

import { t } from '../../i18n'
import { useStorageCapabilities } from '../files/use-bot-files'

import { MyPages } from './MyPages'
import { PrivatePages } from './PrivatePages'

import type { OpenConversation } from './TalkToBot'
import type { OpenLink } from '../../components/agent/panel/LocalUrlChip'

const TAB_STYLE =
  'border-b-2 border-transparent px-1 py-2 text-[13px] font-medium text-secondary outline-none focus-visible:ring-1 focus-visible:ring-line-focus aria-selected:border-action-primary aria-selected:text-main'

export function PagesSettings({
  teamId,
  userId,
  onOpenConversation,
  onOpenPrivatePage,
}: {
  teamId?: string
  userId: string
  onOpenConversation?: OpenConversation
  onOpenPrivatePage?: OpenLink
}) {
  const offers = useStorageCapabilities()
  const privatePages = teamId && offers.pageLibrary && (
    <PrivatePages
      key={`${teamId}:${userId}`}
      teamId={teamId}
      userId={userId}
      onOpen={onOpenPrivatePage}
    />
  )

  if (!privatePages)
    return offers.pages ? <MyPages onOpenConversation={onOpenConversation} /> : null

  return (
    <div className="space-y-4">
      <h1 className="text-[20px] font-semibold text-main">{t('My pages')}</h1>
      {offers.pages ? (
        <Tabs.Root defaultValue="drive">
          <Tabs.List
            aria-label={t('My pages')}
            className="flex flex-wrap gap-6 border-b border-line-control"
          >
            <Tabs.Tab value="drive" className={TAB_STYLE}>
              {t('Drive')}
            </Tabs.Tab>
            <Tabs.Tab value="published" className={TAB_STYLE}>
              {t('Published pages')}
            </Tabs.Tab>
          </Tabs.List>
          <Tabs.Panel value="drive" className="pt-4">
            {privatePages}
          </Tabs.Panel>
          <Tabs.Panel value="published" className="pt-4">
            <MyPages embedded onOpenConversation={onOpenConversation} />
          </Tabs.Panel>
        </Tabs.Root>
      ) : (
        privatePages
      )}
    </div>
  )
}
