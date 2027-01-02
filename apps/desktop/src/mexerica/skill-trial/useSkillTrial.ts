import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { parseAtlasError } from '../../api/errors'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { trialRefusalText } from './texts'

import type { SkillTrial, TrialOffer } from '../../../shared/mexerica/skill-trial.ts'
import type { SkillScope } from '../../api'

const ANSWERS_MS = 1_000
const USE_MS = 30_000

/** Zero when there is nothing to wait for. The next reading of the plan's use takes minutes; the answers take seconds. */
const everyMs = (item: SkillTrial | undefined) => {
  if (item?.status === 'running') return ANSWERS_MS
  const waitsForUse = item?.status === 'marking' || item?.status === 'finished'

  return waitsForUse && !item.spent ? USE_MS : 0
}

/** The newest test of a skill and what can be done with it; `offer` is null where there is none. */
export function useSkillTrial(teamId: string, scope: SkillScope, name: string) {
  const client = useQueryClient()
  const offerKey = ['team', teamId, 'mexerica-skill-trial', scope, name] as const
  const { data: offered } = useQuery({
    queryKey: ['team', teamId, 'mexerica-skill-trial-offered'],
    queryFn: () => window.api.mexericaSkillTrialOffered(teamId),
    retry: false,
  })
  const { data: offer, refetch } = useQuery({
    queryKey: offerKey,
    queryFn: () => window.api.mexericaSkillTrialOffer(teamId, scope, name),
    enabled: offered === true,
    retry: false,
  })
  const first = offer?.item
  const ref = { name, id: first?.id ?? '' }

  useQuery({
    queryKey: [...offerKey, 'item', ref.id],
    queryFn: async () => keep(await window.api.mexericaSkillTrial(teamId, scope, ref)),
    enabled: everyMs(first) > 0,
    refetchInterval: everyMs(first),
    retry: false,
  })

  function keep(item: SkillTrial) {
    client.setQueryData<TrialOffer | null>(
      offerKey,
      (now) => now && { ...now, item, changed: now.item?.id === item.id && now.changed },
    )

    return item
  }
  const act = useMutation({
    mutationFn: (action: () => Promise<SkillTrial>) => action(),
    onSuccess: keep,
    onError: (error) => {
      const title = t('The test could not go on')
      const known = trialRefusalText(parseAtlasError(error).code)

      if (known) toast.error(title, known)
      else
        toast.apiError(title, error, {
          fallback: t('Check your connection and try again.'),
        })
      void refetch()
    },
  })

  return {
    offer: offered ? offer : undefined,
    pending: act.isPending,
    start: (id: string, runtimeId: string, requests: string[]) =>
      act.mutateAsync(() =>
        window.api.mexericaSkillTrialStart(teamId, scope, { name, id, runtimeId, requests }),
      ),
    stop: () => act.mutate(() => window.api.mexericaSkillTrialStop(teamId, scope, ref)),
    resume: () => act.mutate(() => window.api.mexericaSkillTrialResume(teamId, scope, ref)),
    mark: (index: number, side: 'a' | 'b', right: boolean) =>
      act.mutate(() =>
        window.api.mexericaSkillTrialMark(teamId, scope, { ...ref, index, side, right }),
      ),
  }
}
