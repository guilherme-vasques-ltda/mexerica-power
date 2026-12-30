// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { FileDown, MoreHorizontal } from 'lucide-react'
import { useRef, useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { IconButton } from '../../components/ui/icon-button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'
import { t } from '../../i18n'

import { folderLabel } from './labels'
import { conversationExport } from './conversation-export-preference'
import { useStorageCapabilities } from './use-bot-files'
import { useExportConversation } from './use-export-conversation'

/** The open, owned Agent conversation's desktop menu. No history is fetched by this component. */
export function ConversationExportMenu({
  teamId,
  bot,
  conversationId,
}: {
  teamId: string
  bot: string
  conversationId: string
}) {
  const enabled = conversationExport.use()
  const capabilities = useStorageCapabilities()
  const copy = useExportConversation(teamId, bot, conversationId)
  const [confirm, setConfirm] = useState(false)
  const confirmAfterMenuCloses = useRef(false)

  if (!enabled || !capabilities.backup || !conversationId) return null

  return (
    <>
      <Menu
        onOpenChangeComplete={(open) => {
          if (open || !confirmAfterMenuCloses.current) return
          confirmAfterMenuCloses.current = false
          setConfirm(true)
        }}
      >
        <MenuTrigger
          render={
            <IconButton
              label={t('More actions')}
              icon={<MoreHorizontal aria-hidden="true" />}
              className="titlebar-no-drag data-[popup-open]:bg-state-selected"
            />
          }
        />
        <MenuContent align="end">
          <MenuItem
            icon={<FileDown className="size-3.5" aria-hidden="true" />}
            disabled={copy.isPending}
            onClick={() => {
              confirmAfterMenuCloses.current = true
            }}
          >
            {copy.isPending ? t('Saving the copy…') : t('Export this conversation')}
          </MenuItem>
        </MenuContent>
      </Menu>
      <AppAlertDialog
        open={confirm}
        title={t('Export this conversation')}
        description={t('Save a copy of this conversation in {folder}.', {
          folder: `${t('Files')} / ${folderLabel('conversas')}`,
        })}
        icon={<FileDown className="size-4" />}
        confirmLabel={t('Export')}
        onClose={() => setConfirm(false)}
        onConfirm={() => copy.mutate()}
      />
    </>
  )
}
