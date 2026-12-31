import { useState } from 'react'

import { Modal } from '../components/Modal'
import { Button } from '../components/ui/button'
import { AppSelect } from '../components/ui/select'
import { toast } from '../components/ui/toast'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { useTeamRole } from '../hooks/useTeamRole'
import { t } from '../i18n'
import { WEB_BASE_URL } from '../lib/webBaseUrl'
import { ModalBody, ModalFooter } from '../mexerica/dialog/ModalLayout'
import { addNote } from '../mexerica/projects/client'
import {
  refreshProjects,
  useProjectNotesEnabled,
  useServerProjects,
} from '../mexerica/projects/queries'

export type Target = { teamId: string; path: 'architecture' | 'designs' }

export function VisualProject({ teamId, path, id, name }: Target & { id: string; name: string }) {
  const [open, setOpen] = useState(false)
  const [project, setProject] = useState('')
  const [saving, setSaving] = useState(false)
  const user = useCurrentUser()?.id ?? ''
  const enabled = useProjectNotesEnabled(teamId)
  const projects = useServerProjects(teamId)
  const role = useTeamRole(teamId)

  // The backend refuses a Viewer's note.
  if (role === undefined || role === 'VIEWER' || !enabled || !projects.length) return null
  const url = `${WEB_BASE_URL}/teams/${teamId}/${path}/${id}`
  const save = async () => {
    setSaving(true)
    try {
      await addNote(teamId, project, { kind: 'note', text: `${name}\n${url}` })
      await refreshProjects(teamId, user)
      toast.success(t('Saved'), name)
      setOpen(false)
    } catch (error) {
      toast.apiError(t('Could not save the note'), error)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        {t('Project memory')}
      </Button>
      {open && (
        <Modal
          open
          onClose={() => setOpen(false)}
          title={t('Project memory')}
          appearance="prompt"
          description={t(
            'Everyone who sees the project reads these. They also go into tasks where every reader sees the project.',
          )}
          footer={
            <ModalFooter>
              <Button
                size="sm"
                disabled={saving || !projects.some((p) => p.id === project)}
                onClick={() => void save()}
              >
                {t('Save')}
              </Button>
            </ModalFooter>
          }
        >
          <ModalBody>
            <p className="mb-3 text-sm">
              {t('Link')} · {name}
            </p>
            <AppSelect
              value={project}
              ariaLabel={t('Project')}
              onValueChange={setProject}
              options={[
                { value: '', label: t('Choose a project') },
                ...projects.map((p) => ({ value: p.id, label: p.name })),
              ]}
            />
            <p className="mt-2 text-xs text-secondary">
              {t('Saved items are visible to the team.')}
            </p>
          </ModalBody>
        </Modal>
      )}
    </>
  )
}
