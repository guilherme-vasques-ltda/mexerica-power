import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { LoadFailed, SectionHeader } from '../../views/settings/shared'
import { PageCrumbs } from '../shell/PageCrumbs'

import { delegationGuideKey, readDelegationGuide, saveDelegationGuide } from './client'
import { GuideBlock } from './GuideBlock'

import type { GuideScope } from './contract'

const SKELETON = 'animate-pulse rounded bg-surface-muted motion-reduce:animate-none'

/** The two guides' shape while they load, so the page does not jump. */
function GuideSkeleton() {
  return (
    <div aria-busy="true" aria-label={t('Loading…')} className="space-y-4">
      {[0, 1].map((i) => (
        <div key={i} className="space-y-2 rounded-lg border border-line-control bg-surface p-4">
          <div className={`h-3.5 w-28 ${SKELETON}`} />
          <div className={`h-3 w-64 ${SKELETON}`} />
          <div className={`h-28 w-full ${SKELETON}`} />
          <div className={`h-6 w-40 ${SKELETON}`} />
        </div>
      ))}
    </div>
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
      toast.success(
        text !== null
          ? t('Guide saved')
          : scope === 'team'
            ? t('Default guide restored')
            : t('The team guide applies again'),
      )
    } catch (cause) {
      toast.apiError(t('Could not save the guide'), cause, {
        fallback: t('Try again in a moment.'),
      })
    } finally {
      setBusy(false)
    }
  }
  const block = (scope: GuideScope) =>
    guide.data && (
      <GuideBlock
        key={`${scope}-${guide.data[scope]?.updatedAt ?? 'none'}`}
        teamId={teamId}
        scope={scope}
        view={guide.data}
        busy={busy}
        onSave={(which, text) => void save(which, text)}
      />
    )

  return (
    <div className="max-w-prose space-y-5" data-testid="delegation-guide-page">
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
      {guide.isPending && <GuideSkeleton />}
      {guide.isError && (
        <LoadFailed message={t('Could not load the guide.')} onRetry={() => void guide.refetch()} />
      )}
      {guide.data && (
        <div className="space-y-4">
          {block('personal')}
          {block('team')}
        </div>
      )}
    </div>
  )
}
