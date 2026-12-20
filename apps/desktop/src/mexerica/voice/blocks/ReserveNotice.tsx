import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

export function ReserveNotice({
  open,
  close,
  confirm,
  notices,
  undo = false,
}: {
  open: boolean
  close: () => void
  confirm: () => void
  notices: { text: string; bots?: string }[]
  undo?: boolean
}) {
  return (
    <Modal
      open={open}
      onClose={close}
      title={undo ? t('Restore the reserve service?') : t('Allow a reserve service?')}
      width={520}
    >
      <div className="space-y-4 px-5 pb-5">
        {notices.map(({ text, bots }) => (
          <div key={`${text}:${bots ?? ''}`} className="space-y-2 text-[13px] text-secondary">
            <p>{text}</p>
            {bots && <p>{t('Bots in this change: {bots}', { bots })}</p>}
          </div>
        ))}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={close}>
            {t('Cancel')}
          </Button>
          <Button onClick={confirm}>{undo ? t('Allow and restore') : t('Allow reserve')}</Button>
        </div>
      </div>
    </Modal>
  )
}
