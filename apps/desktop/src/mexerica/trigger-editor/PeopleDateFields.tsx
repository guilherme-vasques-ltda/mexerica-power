import { useQuery } from '@tanstack/react-query'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { peopleScope, peopleCapabilityQuery, peopleSnapshotQuery } from '../personal-people/client'
import type { ReadsStepDraft } from './readsGate'

export function PeopleDateFields({
  teamId,
  userId,
  step,
  onChange,
}: {
  teamId: string
  userId: string
  step: ReadsStepDraft
  onChange: (next: ReadsStepDraft) => void
}) {
  const scope = peopleScope(teamId, userId)
  const access = useQuery(peopleCapabilityQuery(scope))
  const snapshot = useQuery({ ...peopleSnapshotQuery(scope), enabled: access.data != null })
  const people = access.data != null && !snapshot.isError ? snapshot.data?.people : undefined
  const options = [
    { value: 'all', label: t('Everyone') },
    ...(people ?? []).map((p) => ({
      value: p.id,
      label:
        p.relation && people?.some((other) => other.id !== p.id && other.name === p.name)
          ? p.name + ' · ' + p.relation
          : p.name,
    })),
  ]

  return (
    <>
      <label className="block space-y-1 text-secondary">
        <span>{t('Date label in People')}</span>
        <input
          className={fieldClass + ' block h-9'}
          maxLength={80}
          required
          value={step.category}
          onChange={(e) => onChange({ ...step, category: e.target.value })}
        />
      </label>
      <AppSelect
        ariaLabel={t('People')}
        value={step.target || 'all'}
        options={options}
        onValueChange={(id) => onChange({ ...step, target: id === 'all' ? '' : id })}
      />
      {!snapshot.isPending &&
        (!people || (step.target && !people.some((p) => p.id === step.target))) && (
          <p role="status">{t('Could not load your people. Check your connection.')}</p>
        )}
      <p className="text-xs leading-5 text-secondary">
        {t(
          'Only the day and month for this label are checked. The Bot gets a signal, never the contact details.',
        )}
      </p>
    </>
  )
}
