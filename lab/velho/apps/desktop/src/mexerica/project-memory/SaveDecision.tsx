// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Brain } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { useMemoryProjects } from './projects'

import type { MemoryProject } from './contract'

export function SaveDecision({
  teamId,
  text,
  sessionId,
  messageId,
}: {
  teamId: string
  text: string
  sessionId: string
  messageId: string
}) {
  const { projects, replace } = useMemoryProjects(teamId)
  const [draft, setDraft] = useState<string>()
  const [project, select] = useState<MemoryProject>()
  const [busy, setBusy] = useState(false)
  const label = t('Save to project memory')
  const close = () => {
    setDraft(undefined)
    select(undefined)
  }

  if (!projects.length || !text.trim()) return null
  async function save() {
    if (!project || !draft?.trim() || busy) return
    setBusy(true)
    try {
      const result = await window.api.projectMemory(teamId, {
        kind: 'remember',
        id: project.id,
        revision: project.revision,
        text: draft.trim(),
        sessionId,
        messageId,
      })

      if (result.sensitive) return toast.error(t('Keep secrets out of project notes.'))
      replace(result.projects)
      if (result.conflict) {
        select(undefined)

        return toast.error(t('Project settings changed. Reopen to review them.'))
      }
      close()
      toast.success(t('Saved'))
    } catch (error) {
      toast.apiError(t('Could not update project memory'), error, { fallback: t('Try again.') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        className="size-7 text-tertiary"
        title={label}
        aria-label={label}
        onClick={() => setDraft(text)}
      >
        <Brain className="size-3.5" />
      </Button>
      {draft !== undefined && (
        <Modal
          open
          title={label}
          onClose={busy ? undefined : close}
          closeOnBackdrop={false}
          description={t('Review the text before saving it to your private project memory.')}
        >
          <div className="space-y-3 px-5 pb-5">
            <AppSelect
              ariaLabel={t('Choose a project')}
              value={project?.id ?? ''}
              placeholder={t('Choose a project')}
              options={projects.map((p) => ({
                value: p.id,
                label: p.name,
                description: p.folders[0],
                disabled: (p.decisions?.length ?? 0) >= 24,
              }))}
              onValueChange={(id) => select(projects.find((p) => p.id === id))}
            />
            <textarea
              rows={6}
              className={`${fieldClass} resize-y p-3`}
              value={draft}
              aria-label={t('Project decisions')}
              onChange={(event) => setDraft(event.target.value)}
            />
            <div className="flex items-center justify-between">
              <span className="text-xs tabular-nums text-secondary">
                {draft.trim().length} / 500
              </span>
              <Button
                size="sm"
                disabled={busy || !project || !draft.trim() || draft.trim().length > 500}
                onClick={() => void save()}
              >
                {t('Save')}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
