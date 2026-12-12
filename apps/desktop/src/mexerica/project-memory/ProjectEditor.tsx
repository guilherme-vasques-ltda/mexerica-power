// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Brain, Folder, Plus, X } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { projectName } from '../../lib/taskProjects'

import { LinkedDocument, LinkedSharedProject } from './LinkedDocuments'
import { useMemoryProjects } from './projects'

import type { MemoryProject, ProjectCommand, ProjectResult } from './contract'

const blank: MemoryProject = {
  id: '',
  revision: '',
  name: '',
  enabled: false,
  folders: [],
  note: '',
  personalId: '',
  wikiId: '',
}

export function ProjectEditor({
  project,
  teamId,
  onClose,
}: {
  project?: MemoryProject
  teamId: string
  onClose: () => void
}) {
  const { projects, replace } = useMemoryProjects(teamId)
  const [draft, setDraft] = useState(project ?? blank)
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [sources, setSources] = useState<ProjectResult['sources']>()
  const { id, revision, folders, enabled } = draft
  const change = (patch: Partial<MemoryProject>) => setDraft((old) => ({ ...old, ...patch }))

  async function send(command: ProjectCommand) {
    if (busy) return
    setBusy(true)
    try {
      const result = await window.api.projectMemory(teamId, command)

      if (result.sensitive) return toast.error(t('Keep secrets out of project notes.'))
      if (result.conflict) {
        replace(result.projects)

        return toast.error(t('Project settings changed. Reopen to review them.'))
      }
      if (command.kind === 'pick') {
        const paths = [...new Set([...folders, ...(result.picked ?? [])])]

        if (paths.length > 8) return toast.error(t('You can link up to 8 folders.'))
        if (projects.some((p) => p.id !== id && p.folders.some((path) => paths.includes(path))))
          return toast.error(t('This folder already belongs to another project.'))
        change({ folders: paths, name: draft.name || (paths.length ? projectName(paths[0]) : '') })
      } else if (command.kind === 'inspect') setSources(result.sources)
      else {
        replace(result.projects)
        onClose()
      }
    } catch (error) {
      toast.apiError(t('Could not update project memory'), error, { fallback: t('Try again.') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={busy ? undefined : onClose}
      width={542}
      title={t('Project memory')}
      headerLeading={<Brain className="size-4 text-secondary" />}
      closeOnBackdrop={false}
      footer={
        <div className="flex items-center gap-2 px-5 py-4">
          {id && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setRemoving(true)}>
              {t('Remove project')}
            </Button>
          )}
          <div className="flex-1" />
          <Button size="sm" variant="secondary" disabled={busy} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button
            size="sm"
            disabled={busy || !draft.name.trim()}
            onClick={() =>
              folders.length
                ? void send({ kind: 'save', project: draft })
                : toast.error(t('Choose at least one folder.'))
            }
          >
            {t('Save')}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 px-5 pt-2 pb-3 text-[13px] text-main">
        <label className="block space-y-1">
          {t('Project name')}
          <input
            className={`${fieldClass} w-full h-9 px-3`}
            maxLength={80}
            value={draft.name}
            onChange={(event) => change({ name: event.target.value })}
          />
        </label>
        <div className="space-y-1.5">
          {folders.map((folder) => (
            <div
              key={folder}
              className="flex items-center gap-2 rounded-lg bg-surface-sunken px-2.5 py-1.5"
            >
              <Folder className="size-4 shrink-0 text-secondary" />
              <span title={folder} className="min-w-0 flex-1 truncate text-[12px]" dir="rtl">
                <bdi>{folder}</bdi>
              </span>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`${t('Remove')} ${folder}`}
                onClick={() => change({ folders: folders.filter((path) => path !== folder) })}
              >
                <X className="size-3.5" />
              </Button>
            </div>
          ))}
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void send({ kind: 'pick' })}
            disabled={busy || folders.length >= 8}
          >
            <Plus className="size-3.5" />
            {t('Add folders')}
          </Button>
        </div>
        <div className="border-t border-line-control pt-4">
          <div className="flex items-center justify-between gap-4 font-medium">
            {t('Use project memory in private tasks')}
            <Switch
              checked={enabled}
              onChange={(value) => change({ enabled: value })}
              label={t('Use project memory in private tasks')}
            />
          </div>
          <p className="mt-1.5 text-[12px] leading-relaxed text-secondary">
            {t(
              'The model receives relevant excerpts from selected folders and linked documents. Local files stay out of Drive.',
            )}
          </p>
        </div>
        <label className="block">
          {t('Private project notes')}
          <textarea
            rows={4}
            maxLength={800}
            className={`${fieldClass} mt-1 w-full resize-y p-2.5`}
            value={draft.note}
            onChange={(event) => change({ note: event.target.value })}
            placeholder={t('Stack, purpose and decisions shared across your tasks in this project')}
          />
        </label>
        {draft.decisions && draft.decisions.length > 0 && (
          <details>
            <summary className="cursor-pointer font-medium">
              {t('Project decisions')} ({draft.decisions.length}/24)
            </summary>
            {draft.decisions.map((decision, index) => (
              <div key={`${decision.sessionId}:${decision.messageId}`} className="mt-2">
                <div className="flex items-center justify-between text-xs text-secondary">
                  <time title={decision.messageId}>
                    {new Date(decision.observedAt).toLocaleString()}
                  </time>
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() =>
                      change({ decisions: draft.decisions?.filter((_, i) => i !== index) })
                    }
                  >
                    {t('Remove')}
                  </Button>
                </div>
                <textarea
                  className={`${fieldClass} resize-y py-2`}
                  maxLength={500}
                  rows={3}
                  value={decision.text}
                  aria-label={`${t('Project decisions')} ${String(index + 1)}`}
                  onChange={(event) =>
                    change({
                      decisions: draft.decisions?.map((d, i) =>
                        i === index ? { ...d, text: event.target.value } : d,
                      ),
                    })
                  }
                />
              </div>
            ))}
          </details>
        )}
        <div className="grid grid-cols-2 gap-3">
          <LinkedDocument
            teamId={teamId}
            wiki={false}
            value={draft.personalId}
            onChange={(personalId) => change({ personalId })}
          />
          <LinkedDocument
            teamId={teamId}
            wiki
            value={draft.wikiId}
            onChange={(wikiId) => change({ wikiId })}
          />
        </div>
        <LinkedSharedProject
          teamId={teamId}
          value={draft.sharedId}
          onChange={(sharedId) => change({ sharedId })}
        />
        {project?.enabled && enabled && project.folders.join('\0') === folders.join('\0') && (
          <>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => void send({ kind: 'inspect', id, revision })}
            >
              {t('View sources')}
            </Button>
            {sources?.map((repo) => (
              <details key={repo.folder} className="rounded-lg bg-surface-sunken p-3 text-xs">
                <summary className="cursor-pointer truncate">
                  {projectName(repo.folder)} · {repo.branch} ({repo.files.length})
                </summary>
                <p className="my-2 whitespace-pre-wrap break-words leading-relaxed">
                  {repo.summary}
                </p>
                {repo.limited && <p>{t('Some sources were skipped or unavailable.')}</p>}
                <div className="max-h-40 overflow-auto text-secondary">
                  {repo.files.map((file) => (
                    <div key={file}>{file}</div>
                  ))}
                </div>
              </details>
            ))}
          </>
        )}
      </div>
      {removing && (
        <AppAlertDialog
          open
          destructive
          title={t('Remove project memory?')}
          description={t(
            'This removes the local grouping, notes and links. Tasks, folders and Drive documents are kept.',
          )}
          onClose={() => setRemoving(false)}
          onConfirm={async () => {
            await send({ kind: 'remove', id, revision })
          }}
        />
      )}
    </Modal>
  )
}
