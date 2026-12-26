import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

/** Confirms which Bot goes on with a page whose own Bot was archived. */
export function OtherBotDialog({
  title,
  bots,
  sending,
  onChoose,
  onClose,
}: {
  title: string
  bots: { sessionId: string; title?: string | null }[]
  sending: boolean
  onChoose: (botId: string) => void
  onClose: () => void
}) {
  const [chosen, setChosen] = useState('')

  return (
    <Modal
      open
      onClose={sending ? undefined : onClose}
      title={t('Choose a Bot')}
      description={title}
      width={440}
      footer={
        <ModalFooter>
          <Button variant="ghost" size="sm" disabled={sending} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button size="sm" disabled={!chosen || sending} onClick={() => onChoose(chosen)}>
            {t('Continue')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody className="flex flex-col gap-4 text-[13px]">
        <p className="m-0 text-secondary">
          {t(
            'The Bot that made this page was archived. The newest version is copied to the Drive of the Bot you choose, which takes over the page. The address and what is online stay the same.',
          )}
        </p>
        <AppSelect
          value={chosen}
          onValueChange={setChosen}
          options={bots.map((row) => ({
            value: row.sessionId,
            label: row.title || t('Bot|deviceApps'),
          }))}
          placeholder={t('Choose a Bot')}
          ariaLabel={t('Choose a Bot')}
          disabled={sending}
        />
      </ModalBody>
    </Modal>
  )
}
