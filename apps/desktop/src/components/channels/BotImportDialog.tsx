// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n'
import { LocalReview } from '../../mexerica/bot-migration/LocalReview'
import { migrationText } from '../../mexerica/bot-migration/texts'
import { useBotMigration } from '../../mexerica/bot-migration/useBotMigration'
import { ModalBody, ModalFooter } from '../../mexerica/dialog/ModalLayout'
import { Modal } from '../Modal'
import { Button } from '../ui/button'

import { BotImportGuide } from './BotImportGuide'
import { BotImportResults } from './BotImportResults'
import { useBotRuntimeCard } from './BotImportRuntime'

type Flow = ReturnType<typeof useBotMigration>

function localStatus({ checked }: Flow) {
  if (!checked) return null
  if (checked.needsMembers) return migrationText.missingMember()
  if (checked.needsFiles) return migrationText.missingFile()

  return t('{count} selected', { count: checked.pick.bots.length + checked.pick.chats.length })
}

function Actions({ flow, blocked, close }: { flow: Flow; blocked: boolean; close: () => void }) {
  const { local, server, review, action, busy } = flow

  const chooseLabel = flow.readFailed ? t('Try again') : t('Choose ZIP…')

  if (!local)
    return (
      <ModalFooter>
        <Button size="sm" variant="ghost" disabled={busy} onClick={close}>
          {t('Cancel')}
        </Button>
        <Button size="sm" disabled={busy} onClick={flow.choose}>
          {action === 'choose' ? t('Reading export…') : chooseLabel}
        </Button>
      </ModalFooter>
    )
  if (!server || !review)
    return (
      <ModalFooter status={<span role="status">{localStatus(flow)}</span>}>
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="ghost" disabled={busy} onClick={flow.choose}>
            {action === 'choose' ? t('Reading export…') : t('Choose another file')}
          </Button>
          <Button size="sm" disabled={busy || blocked || !flow.canSend} onClick={flow.send}>
            {action === 'send' ? t('Sending…') : t('Send for review')}
          </Button>
        </div>
      </ModalFooter>
    )
  const waiting = server.preview.running
  const canApply = !review.complete && !waiting
  const label = server.results
    ? t('Retry incomplete items')
    : t('Import {n} selected', { n: review.items.length })

  return (
    <ModalFooter>
      <div className="flex flex-wrap justify-end gap-2">
        {!waiting && server.results && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => flow.edit(true)}>
            {t('Create another copy…')}
          </Button>
        )}
        {!server.results && (
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => flow.edit(local.newCopy)}
          >
            {t('Back')}
          </Button>
        )}
        {server.results && (
          <Button
            size="sm"
            variant={canApply ? 'secondary' : 'primary'}
            disabled={busy}
            onClick={close}
          >
            {t('Done')}
          </Button>
        )}
        {canApply && (
          <Button
            size="sm"
            disabled={busy || blocked || review.blocked}
            onClick={(event) => {
              if (event.detail < 2) flow.apply()
            }}
          >
            {action === 'apply' ? t('Importing…') : label}
          </Button>
        )}
      </div>
    </ModalFooter>
  )
}

type Props = { teamId: string; onClose: () => void; onOpen: (id: string) => void }

export function BotImportDialog(props: Props) {
  return <ImportSession key={props.teamId} {...props} />
}

function ImportSession({ teamId, onClose, onOpen }: Props) {
  const flow = useBotMigration(teamId)
  const { local, checked, server, review, busy } = flow
  const host = new URL(window.api.apiUrlSync()).host
  const runtime = useBotRuntimeCard(teamId, server?.preview.target.runtimeId)

  return (
    <Modal
      open
      title={t('Import Bots')}
      width={680}
      closeOnBackdrop={false}
      focusFirstControl={false}
      onClose={busy ? undefined : onClose}
      scrollResetKey={server ? `${server.preview.id}-${server.results}` : local?.preview.id}
      footer={<Actions flow={flow} blocked={runtime.blocked} close={onClose} />}
    >
      <ModalBody className="space-y-4 [overflow-wrap:anywhere]">
        {!local && (
          <BotImportGuide busy={busy} saving={flow.action === 'save'} onSave={flow.save} />
        )}
        {local && (
          <div className="space-y-1">
            {local.newCopy && (
              <p className="font-medium text-status-warning">{t('Create another copy…')}</p>
            )}
            <p className="text-secondary">{t('Uploads go to {server}.', { server: host })}</p>
            {runtime.card}
          </div>
        )}
        {local && checked && !server && (
          <div key={local.preview.id} inert={busy} className="space-y-4">
            <LocalReview
              preview={local.preview}
              choices={local.choices}
              checked={checked}
              change={flow.change}
            />
          </div>
        )}
        {local && server && review && (
          <>
            {review.blocked && (
              <p role="status" className="text-status-warning">
                {migrationText.missingMember()}
              </p>
            )}
            <BotImportResults
              preview={server.preview}
              modelForBot={flow.modelForBot}
              items={review.items}
              results={server.results}
              uncertain={flow.uncertain}
              connections={local.preview.manifest.connections}
              busy={busy}
              onRefresh={flow.refresh}
              onOpen={(id) => {
                onClose()
                onOpen(id)
              }}
            />
          </>
        )}
      </ModalBody>
    </Modal>
  )
}
