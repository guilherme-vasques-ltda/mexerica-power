// A project's rules (MEP-1974): what is in force apart from the drafts, and each rule on its own.
import { useMutation } from '@tanstack/react-query'
import { ChevronRight, Plus } from 'lucide-react'
import { useState } from 'react'

import { RULE_LIMITS } from '../../../../shared/mexerica/project-home'
import { AppAlertDialog } from '../../../components/ui/alert-dialog'
import { Button } from '../../../components/ui/button'
import { fieldClass } from '../../../components/ui/input-group'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { saveProjectRules } from '../../projects/home-client'
import { refreshProjects } from '../../projects/queries'
import { projectSaveFailed } from '../../projects/save-error'
import { PageCrumbs } from '../../shell/PageCrumbs'

import type { ProjectRule } from '../../../../shared/mexerica/project-home'
import type { ServerProject } from '../../projects/contract'

type Props = {
  teamId: string
  project: ServerProject
  ruleId?: string
  onOpen: (ruleId?: string) => void
}

export function RulesPanel({ teamId, project, ruleId, onOpen }: Props) {
  const userId = useCurrentUser()?.id ?? ''
  const rules = project.rules ?? []
  const save = useMutation(
    {
      mutationFn: (next: ProjectRule[]) => saveProjectRules(teamId, project, next),
      onSettled: () => refreshProjects(teamId, userId),
      onError: projectSaveFailed,
    },
    queryClient,
  )
  const open = rules.find((rule) => rule.id === ruleId)
  const write = (next: ProjectRule[], then?: () => void) =>
    save.mutate(next, { onSuccess: () => then?.() })

  if (ruleId === 'new' || open)
    return (
      <RuleDetail
        key={open?.id ?? 'new'}
        rule={open}
        busy={save.isPending}
        canEdit={project.canEdit}
        onSave={(text) =>
          open
            ? write(rules.map((rule) => (rule.id === open.id ? { ...rule, text } : rule)))
            : write([...rules, { id: crypto.randomUUID(), text, active: false }], () => onOpen())
        }
        onActive={(active) =>
          open && write(rules.map((rule) => (rule.id === open.id ? { ...rule, active } : rule)))
        }
        onDelete={() =>
          write(
            rules.filter((rule) => rule.id !== open?.id),
            () => onOpen(),
          )
        }
        onCancel={() => onOpen()}
      />
    )
  const active = rules.filter((rule) => rule.active)
  const drafts = rules.filter((rule) => !rule.active)

  return (
    <div className="project-home-stack">
      <section>
        <h3>{t('In force')}</h3>
        {active.length ? (
          <RuleList rules={active} onOpen={onOpen} />
        ) : (
          <p className="project-home-note">{t('No rules in force yet.')}</p>
        )}
      </section>
      {drafts.length > 0 && (
        <section>
          <h3>{t('Drafts')}</h3>
          <p className="project-home-note">{t('Not in force yet. The Bot does not get them.')}</p>
          <RuleList rules={drafts} onOpen={onOpen} />
        </section>
      )}
      {project.canEdit && rules.length < RULE_LIMITS.count && (
        <div>
          <Button size="sm" variant="secondary" onClick={() => onOpen('new')}>
            <Plus aria-hidden className="size-3.5" />
            {t('New rule')}
          </Button>
        </div>
      )}
    </div>
  )
}

function RuleList({ rules, onOpen }: { rules: ProjectRule[]; onOpen: (id: string) => void }) {
  return (
    <ul className="project-rules">
      {rules.map((rule) => (
        <li key={rule.id}>
          <button type="button" onClick={() => onOpen(rule.id)}>
            <span>{rule.text}</span>
            <ChevronRight aria-hidden className="size-4 shrink-0 text-tertiary rtl:rotate-180" />
          </button>
        </li>
      ))}
    </ul>
  )
}

function RuleDetail({
  rule,
  busy,
  canEdit,
  onSave,
  onActive,
  onDelete,
  onCancel,
}: {
  /** None while a new one is written. */
  rule?: ProjectRule
  busy: boolean
  canEdit: boolean
  onSave: (text: string) => void
  onActive: (active: boolean) => void
  onDelete: () => void
  onCancel: () => void
}) {
  const [text, setText] = useState(rule?.text ?? '')
  const [deleting, setDeleting] = useState(false)
  const trimmed = text.trim()
  const changed = trimmed !== (rule?.text ?? '')

  return (
    <div className="project-home-stack">
      <PageCrumbs
        home={t('Rules')}
        trail={[{ label: rule ? (rule.active ? t('In force') : t('Draft')) : t('New rule') }]}
        onHome={onCancel}
      />
      <textarea
        rows={5}
        readOnly={!canEdit}
        maxLength={RULE_LIMITS.text}
        aria-label={t('Rule')}
        className={`${fieldClass} w-full resize-y p-2.5`}
        placeholder={t('For example: run the tests before proposing a change.')}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {canEdit && (changed || !rule) && (
        <div className="flex justify-end gap-2">
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => (rule ? setText(rule.text) : onCancel())}
          >
            {t('Cancel')}
          </Button>
          <Button size="sm" disabled={busy || !trimmed} onClick={() => onSave(trimmed)}>
            {rule ? t('Save') : t('Save draft')}
          </Button>
        </div>
      )}
      {rule && (changed || !rule.active) && (
        <section>
          <h3>{t('What the Bot gets')}</h3>
          <p className={rule.active ? 'project-rule-sent' : 'project-home-note'}>
            {rule.active ? rule.text : t('Nothing: a draft does not reach the Bot.')}
          </p>
        </section>
      )}
      {rule && canEdit && !changed && (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant={rule.active ? 'secondary' : 'primary'}
            disabled={busy}
            onClick={() => onActive(!rule.active)}
          >
            {rule.active ? t('Back to draft') : t('Put in force')}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDeleting(true)}>
            {t('Delete')}
          </Button>
        </div>
      )}
      <AppAlertDialog
        open={deleting}
        destructive
        title={t('Delete this rule?')}
        description={t('The Bot stops getting it. This cannot be undone.')}
        confirmLabel={t('Delete')}
        onConfirm={onDelete}
        onClose={() => setDeleting(false)}
      />
    </div>
  )
}
