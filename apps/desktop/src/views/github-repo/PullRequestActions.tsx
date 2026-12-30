// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useEffect, useState } from 'react'

import { isGithubCommitSha } from '../../../shared/types/github-pr-detail'
import { api } from '../../api'
import { Avatar } from '../../components/Avatar'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { CopyPromptLinkButton } from '../../mexerica/prompt-link/CopyPromptLinkButton'

import type {
  GithubCliResult,
  GithubCliViewer,
  GithubMergeMethod,
  GithubPRDetail,
  GithubPullRef,
} from '../../types'

const MERGE_METHODS = [
  { value: 'squash', label: t('Squash and merge') },
  { value: 'merge', label: t('Create a merge commit') },
  { value: 'rebase', label: t('Rebase and merge') },
]

type ReviewHead = { sha: string; status: 'confirmed' | 'changed' | 'rejected' }

// Writes go through the user's own `gh` login, never the Nuphos GitHub App, so
// GitHub records them as that person. Without a login the controls stay off.
export function PullRequestActions({
  pull,
  pullRef,
  canUseCurrentVersion,
  onChanged,
}: {
  pull: GithubPRDetail
  pullRef: GithubPullRef
  canUseCurrentVersion: boolean
  onChanged: () => void
}) {
  // undefined while checking, null when gh is missing or signed out.
  const [viewer, setViewer] = useState<GithubCliViewer | null | undefined>(undefined)
  const [body, setBody] = useState('')
  const [method, setMethod] = useState<GithubMergeMethod>('squash')
  const [busy, setBusy] = useState(false)
  const [reviewHead, setReviewHead] = useState<ReviewHead>({
    sha: pullRef.headSha,
    status: 'confirmed',
  })

  // Polling can replace the proposal while the draft below still belongs to its old head.
  if (reviewHead.sha !== pullRef.headSha) {
    setReviewHead({ sha: pullRef.headSha, status: 'changed' })
  }

  const loadViewer = useCallback(
    () => api.githubCliViewer().then(setViewer, () => setViewer(null)),
    [],
  )

  useEffect(() => {
    void loadViewer()
  }, [loadViewer])

  const run = async (done: string, failed: string, action: () => Promise<GithubCliResult>) => {
    setBusy(true)
    try {
      const result = await action()

      if (result.ok) {
        setBody('')
        toast.success(done)
        onChanged()
      } else if (result.code === 'head_changed') {
        setReviewHead((current) =>
          current.sha === pullRef.headSha ? { ...current, status: 'rejected' } : current,
        )
        toast.error(failed, t('A newer version is available. Review it before trying again.'))
        onChanged()
      } else if (result.code === 'head_unverified') {
        toast.error(failed, t('Could not verify the current version on GitHub.'))
      } else {
        toast.error(failed, result.message)
      }
    } catch (err) {
      toast.apiError(failed, err)
    } finally {
      setBusy(false)
    }
  }

  const disabled = !viewer || busy
  const actionsDisabled = disabled || !canUseCurrentVersion
  const verifiedHead = isGithubCommitSha(pullRef.headSha)
  const versionNeedsConfirmation =
    reviewHead.sha !== pullRef.headSha || reviewHead.status !== 'confirmed'
  const decisionsDisabled = actionsDisabled || !verifiedHead || versionNeedsConfirmation
  const isAuthor = viewer?.login === pull.author
  const open = pull.state === 'open' && !pull.merged
  const [actingBefore, actingAfter] = t('Acting as {login} through your GitHub CLI').split(
    '{login}',
  )

  return (
    <section className="divide-y divide-line-control/70 overflow-hidden rounded-lg border border-line-control/80 bg-state-selected">
      <div className="flex items-center gap-2 px-3 py-2 text-[12px] text-tertiary">
        {viewer ? (
          <>
            <Avatar src={viewer.avatarUrl} name={viewer.login} size={20} className="rounded-full" />
            <span className="min-w-0 truncate">
              {actingBefore}
              <span className="font-medium text-main">{viewer.login}</span>
              {actingAfter}
            </span>
          </>
        ) : (
          <>
            <span className="min-w-0 flex-1">
              {viewer === undefined
                ? t('Checking your GitHub CLI login…')
                : t(
                    'Install the GitHub CLI and run `gh auth login` to comment, review or merge from here.',
                  )}
            </span>
            {viewer === null && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setViewer(undefined)
                  void loadViewer()
                }}
              >
                {t('Check again')}
              </Button>
            )}
          </>
        )}
      </div>

      {open && (!verifiedHead || versionNeedsConfirmation) && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2">
          <p role="status" className="min-w-0 flex-1 text-[12px] text-secondary">
            {verifiedHead
              ? t('A newer version is available. Review it before trying again.')
              : t('Could not verify the current version on GitHub.')}
          </p>
          {verifiedHead && reviewHead.status === 'changed' && (
            <Button
              variant="secondary"
              size="sm"
              disabled={actionsDisabled}
              onClick={() => setReviewHead({ sha: pullRef.headSha, status: 'confirmed' })}
            >
              {t('Confirm current version')}
            </Button>
          )}
        </div>
      )}

      <div className="space-y-2 p-3">
        <div className="flex justify-end">
          <CopyPromptLinkButton
            input={{
              prompt: pull.title,
              title: pull.title,
              repo: `${pullRef.owner}/${pullRef.repo}`,
              pr: pullRef.number,
            }}
            label={t('Copy request link')}
            variant="secondary"
          />
        </div>
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          disabled={disabled}
          placeholder={t('Leave a comment')}
          rows={4}
          className="w-full resize-y rounded-md border border-line-control bg-surface-sunken px-2.5 py-1.5 text-[12.5px] text-main outline-none transition-colors placeholder:text-tertiary focus:border-line-control disabled:opacity-50"
        />
        <div className="flex flex-wrap justify-end gap-2">
          {!isAuthor && open && (
            <>
              <Button
                variant="secondary"
                size="sm"
                disabled={decisionsDisabled || !body.trim()}
                onClick={() =>
                  void run(t('Changes requested'), t('Review not submitted'), () =>
                    api.githubCliReview(pullRef, 'REQUEST_CHANGES', body),
                  )
                }
              >
                {t('Request changes')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={decisionsDisabled}
                onClick={() =>
                  void run(t('Pull request approved'), t('Review not submitted'), () =>
                    api.githubCliReview(pullRef, 'APPROVE', body),
                  )
                }
              >
                {t('Approve')}
              </Button>
            </>
          )}
          <Button
            variant="primary"
            size="sm"
            disabled={actionsDisabled || !body.trim()}
            onClick={() =>
              void run(t('Comment posted'), t('Comment not posted'), () =>
                api.githubCliComment(pullRef, body),
              )
            }
          >
            {t('Comment')}
          </Button>
        </div>
      </div>

      {open && !pull.draft && (
        <div className="flex flex-wrap items-center justify-end gap-2 px-3 py-2">
          <AppSelect
            value={method}
            onValueChange={(value) => setMethod(value as GithubMergeMethod)}
            options={MERGE_METHODS}
            disabled={actionsDisabled}
            ariaLabel={t('Merge method')}
            className="w-48"
            triggerClassName="h-8"
          />
          <Button
            variant="primary"
            size="sm"
            disabled={decisionsDisabled}
            onClick={() =>
              void run(t('Pull request merged'), t('Merge not completed'), () =>
                api.githubCliMerge(pullRef, method),
              )
            }
          >
            {t('Merge')}
          </Button>
        </div>
      )}
    </section>
  )
}
