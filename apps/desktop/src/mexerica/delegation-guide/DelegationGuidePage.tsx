import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { AdminOnlyHint, LoadFailed, SectionHeader } from '../../views/settings/shared'
import { EditableText } from '../berga/director/DirectorTexts'
import { PageCrumbs } from '../shell/PageCrumbs'

import { delegationGuideKey, readDelegationGuide, saveDelegationGuide } from './client'
import { defaultGuide } from './defaultGuide'

import type { DelegationGuideView, GuideScope } from './contract'

function GuideBlock({
  teamId,
  scope,
  view,
  busy,
  onSave,
}: {
  teamId: string
  scope: GuideScope
  view: DelegationGuideView
  busy: boolean
  onSave: (scope: GuideScope, text: string | null) => void
}) {
  const saved = view[scope]
  const text = saved?.text ?? defaultGuide()
  const team = scope === 'team'
  const label = team ? t('Team guide') : t('Your guide')
  const id = `delegation-guide-${scope}`

  return (
    <section className="space-y-2 rounded-lg border border-line-control bg-surface p-4">
      <p className="text-[12px] text-secondary">
        {team
          ? t('Applies to everyone on the team.')
          : t('Only for you. It comes first when it differs from the team guide.')}
      </p>
      {team && !view.canEditTeam ? (
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <h3 id={id} className="min-w-0 flex-1 text-[12.5px] font-semibold text-primary">
              {label}
            </h3>
            {!saved && <span className="text-[11px] text-tertiary">{t('Default')}</span>}
          </div>
          <p
            aria-labelledby={id}
            className="whitespace-pre-wrap rounded-md bg-surface-sunken px-3 py-2 text-[12.5px] text-main"
          >
            {text}
          </p>
          <AdminOnlyHint teamId={teamId} />
        </div>
      ) : (
        <EditableText
          key={`${scope}-${saved?.updatedAt ?? 'default'}`}
          id={id}
          label={label}
          value={text}
          isDefault={!saved}
          max={view.maxLength}
          rows={6}
          busy={busy}
          resetLabel={t('Restore default')}
          onSave={(value) => onSave(scope, value)}
        />
      )}
    </section>
  )
}

/** Settings › AI for Bots › Guide for choosing an AI: a page, never a window. */
export function DelegationGuidePage({
  teamId,
  userId,
  onBack,
}: {
  teamId: string
  userId: string
  onBack: () => void
}) {
  const key = delegationGuideKey(teamId, userId)
  const guide = useQuery({ queryKey: key, queryFn: () => readDelegationGuide(teamId) }, queryClient)
  const [busy, setBusy] = useState(false)

  const save = async (scope: GuideScope, text: string | null) => {
    setBusy(true)
    try {
      queryClient.setQueryData(key, await saveDelegationGuide(teamId, scope, text))
      toast.success(text === null ? t('Default guide restored') : t('Guide saved'))
    } catch (cause) {
      toast.apiError(t('Could not save the guide'), cause, {
        fallback: t('Try again in a moment.'),
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-5" data-testid="delegation-guide-page">
      <PageCrumbs
        home={t('AI for Bots')}
        onHome={onBack}
        trail={[{ label: t('Guide for choosing an AI') }]}
      />
      <SectionHeader
        title={t('Guide for choosing an AI')}
        description={t(
          'Tell Berga in your own words which AI to use for each kind of work when it hands tasks to your Bots. It is only a preference: it never turns on a Bot or a model that is off.',
        )}
      />
      {guide.isPending && <p className="text-[13px] text-tertiary">{t('Loading…')}</p>}
      {guide.isError && (
        <LoadFailed message={t('Could not load the guide.')} onRetry={() => void guide.refetch()} />
      )}
      {guide.data && (
        <div className="space-y-4">
          <GuideBlock
            teamId={teamId}
            scope="personal"
            view={guide.data}
            busy={busy}
            onSave={(which, text) => void save(which, text)}
          />
          <GuideBlock
            teamId={teamId}
            scope="team"
            view={guide.data}
            busy={busy}
            onSave={(which, text) => void save(which, text)}
          />
        </div>
      )}
    </div>
  )
}
