import { useTeamMembers } from '../../lib/bindingAccess'
import { locale, t } from '../../i18n'
import { conditionText } from './decision-values'

import type { DecisionProject, DecisionRevision } from '../../../shared/mexerica/project-decisions'

export function DecisionAudience({
  teamId,
  project,
}: {
  teamId: string
  project: DecisionProject
}) {
  const members = useTeamMembers(teamId)
  const names = project.audience.members.map(
    (id) => members.find((member) => member.id === id)?.name,
  )
  const seen =
    project.audience.visibility === 'team'
      ? t('Whole team')
      : project.audience.visibility === 'private'
        ? t('Only the project owner')
        : names.length > 0 && names.every(Boolean)
          ? names.join(', ')
          : t('Project members')

  return (
    <p className="text-[12px] text-secondary">
      {project.name} · {t('Who reads it')} — {seen}
    </p>
  )
}

export function Revision({ teamId, value }: { teamId: string; value: DecisionRevision }) {
  const members = useTeamMembers(teamId)
  const author = members.find((member) => member.id === value.authorId)?.name
  const data = value.decision
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value.changedAt),
  )

  return (
    <div className="min-w-0 space-y-2 break-words text-[13px]">
      {data && <div className="font-semibold">{data.subject}</div>}
      <p className="text-[12px] text-secondary">
        {t('Version {number}', { number: value.version })} · {date}
        {author ? ` · ${author}` : ''}
      </p>
      {(!data || data.legacyText) && (
        <p className="whitespace-pre-wrap">{data?.legacyText ?? value.text}</p>
      )}
      {data?.summary && <p className="whitespace-pre-wrap">{data.summary}</p>}
      <dl className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-baseline gap-x-4 gap-y-1.5 [overflow-wrap:anywhere]">
        {data?.responsible && <RevisionField label={t('Responsible')} value={data.responsible} />}
        {data?.conditions.map((field) => (
          <RevisionField key={field.key} label={field.label} value={conditionText(field)} />
        ))}
        {value.reason && <RevisionField label={t('Reason')} value={value.reason} />}
      </dl>
      {value.restoredFrom && (
        <p className="text-[12px] text-tertiary">
          {t('Restored from version {number}', { number: value.restoredFrom })}
        </p>
      )}
    </div>
  )
}

function RevisionField({ label, value }: { label: string; value: string }) {
  return (
    <div className="contents">
      <dt className="text-[12px] text-secondary" dir="auto">
        {label}
      </dt>
      <dd className="font-medium" dir="auto">
        {value}
      </dd>
    </div>
  )
}
