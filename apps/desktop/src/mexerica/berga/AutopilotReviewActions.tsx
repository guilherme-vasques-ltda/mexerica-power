import { useMutation } from '@tanstack/react-query'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { answerAutopilotReview, BergaError } from './client'
import { directorKeys } from './director/director-queries'
import { bergaKeys } from './queries'

import type { AutopilotReviewDecision } from './contract'

/** The two answers to the monthly question. No answer leaves the automatic checks as they are. */
export function AutopilotReviewActions({
  teamId,
  userId,
  askedAt,
}: {
  teamId: string
  userId: string
  askedAt: string
}) {
  const answer = useMutation(
    {
      mutationFn: (decision: AutopilotReviewDecision) =>
        answerAutopilotReview(teamId, askedAt, decision),
      onError: (error: unknown) => {
        if (error instanceof BergaError && error.status === 409)
          toast.info(t('This question was already answered or is no longer open.'))
        else toast.error(t('Could not update schedule settings.'))
      },
      onSettled: () =>
        Promise.all(
          [
            bergaKeys.attention,
            bergaKeys.autopilotSettings,
            bergaKeys.autopilotAudit,
            directorKeys.view,
          ].map((key) => queryClient.invalidateQueries({ queryKey: key(teamId, userId) })),
        ),
    },
    queryClient,
  )

  return (
    <>
      <Button
        size="xs"
        variant="primary"
        disabled={answer.isPending}
        onClick={() => answer.mutate('keep')}
      >
        {t('Keep')}
      </Button>
      <Button
        size="xs"
        variant="secondary"
        disabled={answer.isPending}
        onClick={() => answer.mutate('pause')}
      >
        {t('Pause')}
      </Button>
    </>
  )
}
