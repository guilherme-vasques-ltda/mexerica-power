import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { nameProblem, MAX_SECTION_NAME, newSectionId } from './sections'
import { openSessionDialog, useSessionDialog } from './sessionDialogs'
import { useBotSections } from './useBotSections'

import type { NameProblem } from './sections'
import type { SessionDialog } from './sessionDialogs'

const problemText: Record<NameProblem, () => string> = {
  empty: () => t('Give the Session a name'),
  duplicate: () => t('A Session with this name already exists'),
  tooLong: () => t('Use up to 40 characters'),
}

function NameDialog({ dialog }: { dialog: Extract<SessionDialog, { kind: 'create' | 'rename' }> }) {
  const { sections, edit } = useBotSections(dialog.teamId)
  const renaming = dialog.kind === 'rename'
  const [name, setName] = useState(renaming ? dialog.section.name : '')
  const close = () => openSessionDialog(null)

  function save() {
    const problem = nameProblem(name, sections, renaming ? dialog.section.id : undefined)

    if (problem) {
      toast.error(problemText[problem]())

      return
    }
    const trimmed = name.trim()

    if (renaming) void edit({ kind: 'rename', id: dialog.section.id, name: trimmed })
    else
      void edit({
        kind: 'create',
        id: newSectionId(),
        name: trimmed,
        sessionIds: dialog.withSessionId ? [dialog.withSessionId] : [],
      })
    close()
  }

  return (
    <Modal
      open
      title={renaming ? t('Rename Session') : t('New Session')}
      appearance="prompt"
      width={420}
      onClose={close}
    >
      <form
        className="titlebar-no-drag"
        onSubmit={(event) => {
          event.preventDefault()
          save()
        }}
      >
        <div className="flex flex-col items-center px-5 pt-1 pb-5">
          <input
            aria-label={t('Name')}
            placeholder={t('E.g.: Store, Clients, Personal')}
            autoFocus
            maxLength={MAX_SECTION_NAME}
            value={name}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              event.stopPropagation()
              if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault()
              if (event.key === 'Escape') {
                event.preventDefault()
                close()
              }
            }}
            className="w-full rounded-md border border-main bg-main px-3 py-2 text-[13px] text-main outline-none focus:border-line-focus"
          />
        </div>
        <div className="flex justify-end gap-3 px-5 pb-5">
          <Button
            type="button"
            variant="secondary"
            size="md"
            className="h-9 min-w-[72px] !rounded-lg"
            onClick={close}
          >
            {t('Cancel')}
          </Button>
          <Button
            type="submit"
            variant="neutral"
            size="md"
            className="h-9 min-w-[72px] !rounded-lg"
            disabled={!name.trim()}
          >
            {renaming ? t('Save') : t('Create')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function deleteText(count: number) {
  if (count === 0) return t('No Bot is deleted')
  if (count === 1) return t('The Bot goes back to No session. No Bot is deleted')

  return t('The {count} Bots go back to No session. No Bot is deleted', { count })
}

/** The Session dialogs: New, Rename and Delete. Mounted once, with the Bots list. */
export function SessionDialogHost({ listed }: { listed: ReadonlySet<string> }) {
  const dialog = useSessionDialog()
  const teamId = dialog?.teamId ?? ''
  const { edit } = useBotSections(teamId)

  if (!dialog) return null
  if (dialog.kind === 'delete') {
    const count = dialog.section.sessionIds.filter((id) => listed.has(id)).length

    return (
      <AppAlertDialog
        open
        destructive
        title={t('Delete the Session {name}?', { name: dialog.section.name })}
        description={deleteText(count)}
        confirmLabel={t('Delete')}
        onConfirm={() => void edit({ kind: 'delete', id: dialog.section.id })}
        onClose={() => openSessionDialog(null)}
      />
    )
  }

  return (
    <NameDialog
      key={`${dialog.kind}:${dialog.kind === 'rename' ? dialog.section.id : ''}`}
      dialog={dialog}
    />
  )
}
