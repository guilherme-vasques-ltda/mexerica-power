import { useEffect, useState } from 'react'

import { Modal } from '../../components/Modal'
import { t } from '../../i18n'
import { UpdatesSection } from '../../views/settings/UpdatesSection'
import { ModalBody } from '../dialog/ModalLayout'

import { OPEN_UPDATES } from './open'

export function UpdatesDialogHost() {
  const [view, setView] = useState({ open: false, visit: 0 })

  useEffect(() => {
    const show = () => setView((last) => (last.open ? last : { open: true, visit: last.visit + 1 }))

    window.addEventListener(OPEN_UPDATES, show)

    return () => window.removeEventListener(OPEN_UPDATES, show)
  }, [])

  return (
    <Modal
      open={view.open}
      onClose={() => setView((last) => ({ ...last, open: false }))}
      title={t('Updates')}
      width={440}
      focusFirstControl={false}
    >
      <ModalBody className="pb-5">
        <UpdatesSection key={view.visit} />
      </ModalBody>
    </Modal>
  )
}
