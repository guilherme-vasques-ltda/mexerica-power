import { useState } from 'react'

import { Modal } from '../../src/components/Modal'
import { ModalBody } from '../../src/mexerica/dialog/ModalLayout'
import { TriggerEditModal } from '../../src/mexerica/trigger-editor/TriggerEditModal'

export function QuoteDemo() {
  const [job, setJob] = useState<string>()
  const [open, setOpen] = useState(true)

  return (
    <>
      {open && (
        <TriggerEditModal
          teamId="demo"
          triggerId="t1"
          onOpenConversation={setJob}
          onClose={() => setOpen(false)}
        />
      )}
      <Modal
        open={Boolean(job)}
        title={job ? `Pedido ${job.replace('job-', '')}` : ''}
        onClose={() => setJob(undefined)}
      >
        <ModalBody>
          {job === 'job-482'
            ? 'Relato do Agente: documento gerado. Nenhuma versão deste pedido pôde ser aberta.'
            : 'Histórico do trabalho disponível para conferência.'}
        </ModalBody>
      </Modal>
    </>
  )
}
