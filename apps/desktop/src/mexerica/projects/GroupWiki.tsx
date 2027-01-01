import { useRef, useState } from 'react'
import { Button } from '../../components/ui/button'
import { Modal } from '../../components/Modal'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { t } from '../../i18n'
import { ProjectNotes } from './ProjectNotes'
import { useCapability } from './queries'
import type { NoteInProgress } from './ProjectNotes'

export function GroupWiki({
  teamId,
  projectId,
  onNavigate,
}: {
  teamId: string
  projectId: string
  onNavigate: (filter: string) => void
}) {
  const decisions = useCapability(teamId, 'decisions')
  const wiki = useCapability(teamId, 'projectWiki')
  const book = useCapability(teamId, 'projectWikiPages')
  const [open, setOpen] = useState(false)
  const [warning, setWarning] = useState<string | null>(null)
  const ref = useRef<NoteInProgress>(null)

  if (!wiki && !decisions && !book) return null

  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          if (book) onNavigate(`${projectId}/book`)
          else if (decisions) onNavigate(`${projectId}/wiki`)
          else setOpen(true)
        }}
      >
        {t('Wiki')}
      </Button>
      {open && wiki && (
        <Modal
          open
          title={t('Wiki')}
          width={680}
          onClose={() => (ref.current?.unsaved ? setWarning(ref.current.unsaved) : setOpen(false))}
        >
          <div className="max-h-[70vh] overflow-auto p-4">
            <ProjectNotes ref={ref} teamId={teamId} projectId={projectId} />
          </div>
        </Modal>
      )}
      {warning && (
        <ConfirmDialog
          open
          destructive
          title={t('Discard changes?')}
          description={warning}
          confirmLabel={t('Discard')}
          cancelLabel={t('Keep editing')}
          onClose={() => setWarning(null)}
          onConfirm={() => {
            ref.current?.discard()
            setOpen(false)
            setWarning(null)
          }}
        />
      )}
    </>
  )
}
