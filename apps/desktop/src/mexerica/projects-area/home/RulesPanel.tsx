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
import { refreshProjects, useCapability } from '../../projects/queries'
import { projectSaveFailed } from '../../projects/save-error'
import { PageCrumbs } from '../../shell/PageCrumbs'

import { RuleValidity, validityText } from './RuleValidity'

import type { ProjectRule, RuleExpiry } from '../../../../shared/mexerica/project-home'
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
  const canSetExpiry = useCapability(teamId, 'ruleExpiry')
  const save = useMutation(
    {
      mutationFn: ({ rules: next, revision }: { rules: ProjectRule[]; revision: number }) =>
        saveProjectRules(teamId, { id: project.id, revision }, next),
      onSettled: () => refreshProjects(teamId, userId),
      onError: projectSaveFailed,
    },
    queryClient,
  )
  const open = rules.find((rule) => rule.id === ruleId)
  const write = (next: ProjectRule[], revision: number) =>
    save.mutate({ rules: next, revision }, { onSuccess: () => onOpen() })

  if (ruleId === 'new' || open)
    return (
      <RuleDetail
        key={open?.id ?? 'new'}
        rule={open}
        busy={save.isPending}
        canEdit={project.canEdit}
        canSetExpiry={canSetExpiry}
        revision={project.revision}
        onSave={(text, expiry, revision) =>
          write(
            open
              ? rules.map((rule) => (rule.id === open.id ? { ...rule, text, expiry } : rule))
              : [...rules, { id: crypto.randomUUID(), text, active: false, expiry }],
            revision,
          )
        }
        onActive={(active, revision) =>
          open &&
          write(
            rules.map((rule) => (rule.id === open.id ? { ...rule, active } : rule)),
            revision,
          )
        }
        onDelete={(revision) =>
          write(
            rules.filter((rule) => rule.id !== open?.id),
            revision,
          )
        }
        onCancel={() => onOpen()}
      />
    )
  const active = rules.filter((rule) => rule.active && rule.state !== 'expired')
  const ended = rules.filter((rule) => rule.state === 'expired')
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
      {ended.length > 0 && (
        <section>
          <h3>{t('Ended')}</h3>
          <RuleList rules={ended} onOpen={onOpen} />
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
            <span className="min-w-0">
              <span className="block truncate">{rule.text}</span>
              {rule.expiry && (
                <span className="block text-xs text-secondary">{validityText(rule.expiry)}</span>
              )}
            </span>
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
  canSetExpiry,
  revision,
  onSave,
  onActive,
  onDelete,
  onCancel,
}: {
  /** None while a new one is written. */
  rule?: ProjectRule
  busy: boolean
  canEdit: boolean
  canSetExpiry: boolean
  revision: number
  onSave: (text: string, expiry: RuleExpiry | null | undefined, revision: number) => void
  onActive: (active: boolean, revision: number) => void
  onDelete: (revision: number) => void
  onCancel: () => void
}) {
  const [original] = useState(() => ({ rule, revision }))
  const [text, setText] = useState(original.rule?.text ?? '')
  const [expiry, setExpiry] = useState(original.rule?.expiry ?? null)
  const [deleting, setDeleting] = useState(false)
  const trimmed = text.trim()
  const originalExpiry = original.rule?.expiry
  const expiryChanged =
    expiry?.date !== originalExpiry?.date || expiry?.timeZone !== originalExpiry?.timeZone
  const changed = trimmed !== (original.rule?.text ?? '') || expiryChanged
  const expired = rule?.state === 'expired'
  const inForce = rule?.active && !expired

  return (
    <div className="project-home-stack">
      <PageCrumbs
        home={t('Rules')}
        trail={[
          {
            label: expired
              ? t('Ended')
              : inForce
                ? t('In force')
                : rule
                  ? t('Draft')
                  : t('New rule'),
          },
        ]}
        onHome={onCancel}
      />
      <form
        className="project-home-stack"
        onSubmit={(event) => {
          event.preventDefault()
          if (canEdit && trimmed && !busy && (changed || !rule) && (!expiry || expiry.date))
            onSave(trimmed, expiryChanged ? expiry : undefined, original.revision)
        }}
      >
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
        {canSetExpiry && (
          <RuleValidity expiry={expiry} editable={canEdit && !busy} onChange={setExpiry} />
        )}
        {canEdit && (changed || !rule) && (
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
              {t('Cancel')}
            </Button>
            <Button
              size="sm"
              type="submit"
              disabled={busy || !trimmed || Boolean(expiry && !expiry.date)}
            >
              {rule ? t('Save') : t('Save draft')}
            </Button>
          </div>
        )}
      </form>
      {rule && (changed || !inForce) && (
        <section>
          <h3>{t('What the Bot gets')}</h3>
          <p className={inForce ? 'project-rule-sent' : 'project-home-note'}>
            {inForce
              ? rule.text
              : expired
                ? t('This rule no longer accompanies requests.')
                : t('Nothing: a draft does not reach the Bot.')}
          </p>
        </section>
      )}
      {rule && canEdit && !changed && (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant={rule.active ? 'secondary' : 'primary'}
            disabled={busy}
            onClick={() => onActive(!rule.active, original.revision)}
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
        onConfirm={() => onDelete(original.revision)}
        onClose={() => setDeleting(false)}
      />
    </div>
  )
}
