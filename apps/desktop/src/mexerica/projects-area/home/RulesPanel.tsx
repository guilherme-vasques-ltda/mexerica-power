// A project's rules (MEP-1974): what is in force apart from the drafts, and each rule on its own.
import { useMutation } from '@tanstack/react-query'
import { ChevronRight, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'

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

import { dropRuleDraft, keepRuleDraft, readRuleDraft, ruleDraftKey, sameRule } from './rule-drafts'
import { RuleValidity, RuleValidityText } from './RuleValidity'

import type { ProjectRule, RuleExpiry } from '../../../../shared/mexerica/project-home'
import type { ServerProject } from '../../projects/contract'

type Change = { rules: ProjectRule[]; revision: number; draftKey: string }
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
      mutationFn: ({ rules: next, revision }: Change) =>
        saveProjectRules(teamId, { id: project.id, revision }, next),
      onSuccess: (_saved, change) => dropRuleDraft(change.draftKey),
      onSettled: () => refreshProjects(teamId, userId),
      onError: projectSaveFailed,
    },
    queryClient,
  )
  const open = rules.find((rule) => rule.id === ruleId)
  const draftKey = ruleDraftKey(userId, teamId, project.id, ruleId ?? '')
  const write = (next: ProjectRule[], revision: number) =>
    save.mutate({ rules: next, revision, draftKey }, { onSuccess: () => onOpen() })

  if (ruleId === 'new' || open)
    return (
      <RuleDetail
        key={draftKey}
        draftKey={draftKey}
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
        onLeave={() => onOpen()}
        onCancel={() => {
          dropRuleDraft(draftKey)
          onOpen()
        }}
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
              {rule.expiry && <RuleValidityText expiry={rule.expiry} />}
            </span>
            <ChevronRight aria-hidden className="size-4 shrink-0 text-tertiary rtl:rotate-180" />
          </button>
        </li>
      ))}
    </ul>
  )
}

function RuleDetail({
  draftKey,
  rule,
  busy,
  canEdit,
  canSetExpiry,
  revision,
  onSave,
  onActive,
  onDelete,
  onLeave,
  onCancel,
}: {
  draftKey: string
  /** None while a new one is written. */
  rule?: ProjectRule
  busy: boolean
  canEdit: boolean
  canSetExpiry: boolean
  revision: number
  onSave: (text: string, expiry: RuleExpiry | null | undefined, revision: number) => void
  onActive: (active: boolean, revision: number) => void
  onDelete: (revision: number) => void
  /** Goes back to the list, and what was typed waits there. */
  onLeave: () => void
  onCancel: () => void
}) {
  const [original] = useState(() => ({ rule, revision }))
  const [kept] = useState(() => (canEdit ? readRuleDraft(draftKey) : undefined))
  const [text, setText] = useState(kept?.text ?? original.rule?.text ?? '')
  const [expiry, setExpiry] = useState(kept ? kept.expiry : (original.rule?.expiry ?? null))
  const [deleting, setDeleting] = useState(false)
  const trimmed = text.trim()
  const originalExpiry = original.rule?.expiry
  const expiryChanged =
    expiry?.date !== originalExpiry?.date || expiry?.timeZone !== originalExpiry?.timeZone
  const changed = trimmed !== (original.rule?.text ?? '') || expiryChanged
  const [from] = useState(kept ? kept.from : original.rule)

  useEffect(() => {
    if (changed) keepRuleDraft(draftKey, { text, expiry, from })
    else dropRuleDraft(draftKey)
  }, [changed, draftKey, text, expiry, from])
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
        onHome={onLeave}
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
      {rule && kept && changed && !sameRule(kept.from, original.rule) && (
        <section role="status">
          <h3>{t('This rule changed elsewhere')}</h3>
          <p className="project-home-note">
            {t('Current version')}: {rule.text}
          </p>
          {rule.expiry && <RuleValidityText expiry={rule.expiry} />}
        </section>
      )}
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
