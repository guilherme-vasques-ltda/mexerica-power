// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { CircleDot, ExternalLink, GitMerge, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import { Button } from '../components/ui/button'
import { t } from '../i18n'
import { githubReviewEnabled } from '../mexerica/github-review/preference'
import { ReviewSummary, ReviewSummaryNotice } from '../mexerica/github-review/ReviewSummary'
import { useReviewSnapshot } from '../mexerica/github-review/useReviewSnapshot'
import { filesDrawnAtOnce } from '../mexerica/turn-changes/useDrawnNearScreen'

import { ChangedFile } from './github-repo/ChangedFile'
import { ChangedFilesTree } from './github-repo/ChangedFilesTree'
import { openOnGithub } from './github-repo/openOnGithub'
import { PullRequestConversation } from './github-repo/PullRequestConversation'
import { pullRequestStatus } from './github-repo/pullRequestStatus'
import { TONE_BADGE } from './github-repo/toneClasses'
import { useGithubPull } from './github-repo/useGithubPull'

import type { GithubInstallation, GithubPRDetail, GithubRepository } from '../types'
import type { StatusTone } from './github-repo/pullRequestChecks'

type Props = {
  teamId: string
  installation: GithubInstallation
  repo: GithubRepository
  pullNumber: number
  refreshKey: number
  onCount: (count: number) => void
  onLoaded: (title: string) => void
}

function StateBadge({ pull }: { pull: GithubPRDetail }) {
  let Icon = X
  let label: string = pull.state === 'closed' ? t('Closed') : pull.state
  let tone: StatusTone = 'error'

  if (pull.merged) {
    Icon = GitMerge
    label = t('Merged')
    tone = 'merged'
  } else if (pull.state === 'open') {
    Icon = CircleDot
    label = pull.draft ? t('Draft') : t('Open|state')
    tone = pull.draft ? 'neutral' : 'success'
  }

  return (
    <span
      className={clsx(
        'inline-flex self-start items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold capitalize ring-1 ring-inset',
        TONE_BADGE[tone],
      )}
    >
      <Icon className="h-3 w-3" strokeWidth={2} />
      {label}
    </span>
  )
}

function BranchChip({ name }: { name: string }) {
  return (
    <span
      className="inline-block max-w-[220px] truncate rounded bg-surface-muted px-1.5 py-0.5 align-bottom font-mono text-[11px] text-primary"
      title={name}
    >
      {name}
    </span>
  )
}

function mergeSummary(pull: GithubPRDetail): string {
  const commits = pull.commits
  const one = commits === 1

  if (pull.merged) {
    return one
      ? t('merged {count} commit into', { count: commits })
      : t('merged {count} commits into', { count: commits })
  }
  if (pull.state === 'closed') {
    return one
      ? t('wanted to merge {count} commit into', { count: commits })
      : t('wanted to merge {count} commits into', { count: commits })
  }

  return one
    ? t('wants to merge {count} commit into', { count: commits })
    : t('wants to merge {count} commits into', { count: commits })
}

export function GithubPullRequestView({
  teamId,
  installation,
  repo,
  pullNumber,
  refreshKey,
  onCount,
  onLoaded,
}: Props) {
  const [selectedTab, setTab] = useState<'conversation' | 'files' | 'review'>('conversation')
  const showReview = githubReviewEnabled.use()
  const tab = selectedTab === 'review' && !showReview ? 'conversation' : selectedTab
  const { query, queryKey } = useGithubPull(
    teamId,
    installation.installationId,
    repo,
    pullNumber,
    refreshKey,
  )
  const pull = query.data
  const review = useReviewSnapshot(queryKey, query)
  const status = useMemo(() => (pull ? pullRequestStatus(pull) : null), [pull])

  useEffect(() => onCount(0), [onCount])
  useEffect(() => {
    if (pull) onLoaded(pull.title)
    else if (pull === null) onLoaded('')
  }, [onLoaded, pull])

  if (!pull && (query.isError || query.isPaused)) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
        <p role="alert" className="text-[12.5px] text-secondary">
          {t("Couldn't load from GitHub")}
        </p>
        <Button
          variant="secondary"
          size="sm"
          disabled={query.isPaused}
          onClick={() => void query.refetch()}
        >
          {t('Retry')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => openOnGithub(`${repo.htmlUrl}/pull/${String(pullNumber)}`)}
        >
          <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.8} />
          {t('Open in GitHub')}
        </Button>
      </div>
    )
  }
  if (!pull || !status) {
    return (
      <div className="flex flex-1 items-center justify-center text-[12.5px] text-tertiary">
        {t('Loading…')}
      </div>
    )
  }

  const activityCount = status.timeline.length
  const drawnAtOnce = filesDrawnAtOnce(pull.files)
  const tabs = {
    conversation: t('Conversation ({count})', { count: activityCount }),
    files: t('Files changed ({count})', { count: pull.changedFiles }),
    ...(showReview ? { review: t('Review summary') } : {}),
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-line-control/70">
        <div className="mx-auto w-full max-w-6xl px-3 pb-3 pt-3 @sm:px-4 @xl:px-5 @xl:pt-4">
          <div className="flex min-w-0 flex-col gap-2 @sm:flex-row @sm:items-start @sm:gap-3">
            <StateBadge pull={pull} />
            <div className="min-w-0 flex-1">
              <h1 className="break-words text-[16px] font-semibold leading-5 text-main @xl:text-[17px] @xl:leading-6">
                {pull.title} <span className="font-normal text-tertiary">#{pull.number}</span>
              </h1>
              <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-[11.5px] text-tertiary">
                <span className="font-medium text-secondary">{pull.author}</span>
                <span className="whitespace-nowrap">{mergeSummary(pull)}</span>
                <BranchChip name={pull.baseRef} />
                <span>{t('from')}</span>
                <BranchChip name={pull.headRef} />
                <span className="ml-1.5 inline-flex items-center gap-2 whitespace-nowrap">
                  <span className="font-medium text-success">+{pull.additions}</span>
                  <span className="font-medium text-error">−{pull.deletions}</span>
                </span>
              </div>
            </div>
          </div>
          <div className="mt-3 flex items-center gap-1 overflow-x-auto scrollbar-thin">
            {(Object.keys(tabs) as (keyof typeof tabs)[]).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={tab === value}
                onClick={() => setTab(value)}
                className={clsx(
                  'h-7 shrink-0 whitespace-nowrap rounded-md px-2.5 text-[12px] transition-colors',
                  value !== 'review' && 'capitalize',
                  tab === value
                    ? 'bg-surface-sunken text-main'
                    : 'text-tertiary hover:text-secondary',
                )}
              >
                {tabs[value]}
              </button>
            ))}
          </div>
          {showReview && (
            <ReviewSummaryNotice
              review={review}
              repository={repo.fullName}
              onReviewAgain={
                tab === 'review' || query.isPaused || review.capture === 'checking'
                  ? undefined
                  : () => {
                      setTab('review')
                      void review.refresh()
                    }
              }
            />
          )}
        </div>
      </div>

      {tab === 'review' ? (
        <ReviewSummary review={review} paused={query.isPaused} />
      ) : tab === 'conversation' ? (
        <PullRequestConversation
          pull={pull}
          status={status}
          pullRef={{
            owner: repo.fullName.split('/')[0],
            repo: repo.name,
            number: pull.number,
            headSha: pull.headSha,
          }}
          onChanged={() => void query.refetch()}
        />
      ) : (
        <div className="flex min-h-0 flex-1">
          <aside className="hidden w-64 shrink-0 overflow-y-auto border-r border-line-control/70 px-1.5 scrollbar-thin @3xl:block">
            <ChangedFilesTree files={pull.files} />
          </aside>
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto scrollbar-thin">
            <div className="mx-auto max-w-6xl space-y-3 px-3 py-3 @sm:px-4 @sm:py-4 @xl:space-y-4 @xl:px-5 @xl:py-5">
              {pull.files.map((file, index) => (
                <ChangedFile key={file.filename} file={file} drawAtOnce={index < drawnAtOnce} />
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
