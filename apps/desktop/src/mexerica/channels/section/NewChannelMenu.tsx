import { Plus, Search } from 'lucide-react'
import { useState } from 'react'

import { lazyView } from '../../../components/lazyView'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../../components/ui/menu'
import { t } from '../../../i18n'
import { ChannelMark } from '../ChannelMark'
import { useOpenChannels } from '../useOpenChannels'

const NewChannel = lazyView(() =>
  import('../../../components/sidebar/NewGroupChatDialog').then((m) => m.NewGroupChatDialog),
)
const FindChannel = lazyView(() => import('../FindChannel').then((m) => m.FindChannel))

/** "+" on Channels: a new one, or one open to the team to join. */
export function NewChannelMenu({
  teamId,
  titleId,
  onOpen,
}: {
  teamId: string
  /** The section's title, which the button is named after. */
  titleId: string
  onOpen: (sessionId: string) => void
}) {
  const [shown, setShown] = useState<'new' | 'find'>()
  const canFind = useOpenChannels(teamId).available
  const close = () => setShown(undefined)
  const open = (sessionId: string) => {
    close()
    onOpen(sessionId)
  }

  return (
    <>
      <Menu>
        <MenuTrigger
          id={`${titleId}-new`}
          aria-label={t('New')}
          aria-labelledby={`${titleId} ${titleId}-new`}
          title={t('New')}
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-tertiary outline-none hover:bg-state-hover hover:text-main focus-visible:ring-1 focus-visible:ring-line-focus"
        >
          <Plus className="size-4" strokeWidth={1.8} aria-hidden />
        </MenuTrigger>
        <MenuContent>
          <MenuItem icon={<ChannelMark size={16} />} onClick={() => setShown('new')}>
            {t('New Group Chat')}
          </MenuItem>
          {canFind && (
            <MenuItem icon={<Search className="size-3.5" />} onClick={() => setShown('find')}>
              {t('Find a channel')}
            </MenuItem>
          )}
        </MenuContent>
      </Menu>
      {shown === 'new' && (
        <NewChannel key={teamId} teamId={teamId} onClose={close} onCreated={open} />
      )}
      {shown === 'find' && <FindChannel teamId={teamId} onClose={close} onOpen={open} />}
    </>
  )
}
