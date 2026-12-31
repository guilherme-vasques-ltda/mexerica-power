import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { parseAtlasError } from '../../api/errors'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { BlindStep } from './BlindStep'
import { PickStep } from './PickStep'
import { ResultStep } from './ResultStep'
import { RunStep } from './RunStep'
import { putInstructionComparison, useInstructionComparison } from './queries'
import { compareRefusalText } from './texts'
import { blindCases, firstCaseToChoose } from './view'

import type { ComparisonOffer, ComparisonRef } from '../../../shared/mexerica/instruction-compare'
import type {
  Comparison,
  ComparisonChoice,
  StartComparisonRequest,
} from '../../../shared/mexerica/instruction-compare'

type Stage = 'pick' | 'run' | 'blind' | 'result'

const stageOf = (item: Comparison): Stage =>
  item.status === 'finished' ? 'result' : item.status === 'choosing' ? 'blind' : 'run'

const connectionHint = () => t('Check your connection and try again.')

export function CompareDialog({
  teamId,
  sessionId,
  name,
  offer,
  initial,
  onClose,
  onDone,
  onRestored,
}: {
  teamId: string
  sessionId: string
  name: string
  offer: ComparisonOffer
  initial?: Comparison
  onClose: (activeId?: string) => void
  onDone: () => void
  onRestored?: (instructions: string) => void
}) {
  const bot = { teamId, sessionId }
  const [activeId, setActiveId] = useState(initial?.id)
  const [index, setIndex] = useState(() =>
    initial?.status === 'choosing' ? firstCaseToChoose(initial.cases) : 0,
  )
  const [picked, setPicked] = useState<ReadonlySet<string>>(
    () => new Set(offer.cases.slice(0, 3).map(({ id }) => id)),
  )
  const [votes, setVotes] = useState<Record<string, ComparisonChoice>>(() =>
    Object.fromEntries(
      (initial?.cases ?? []).flatMap((each) => (each.choice ? [[each.id, each.choice]] : [])),
    ),
  )
  const [request, setRequest] = useState<{ key: string; id: string }>()
  const query = useInstructionComparison(bot, activeId, initial)
  const comparison = query.data
  const cases = comparison ? blindCases(comparison.cases) : []
  const current = cases[index]
  const vote = current ? (votes[current.id] ?? current.choice) : undefined
  const selectedIds = offer.cases.filter(({ id }) => picked.has(id)).map(({ id }) => id)
  const requestKey = [
    offer.beforeRevision ?? '',
    offer.afterRevision ?? '',
    selectedIds.join(','),
  ].join(':')

  function explain(title: string, error: unknown) {
    const known = compareRefusalText(parseAtlasError(error).code)

    if (known) toast.error(title, known)
    else toast.apiError(title, error, { fallback: connectionHint() })
  }

  function enter(item: Comparison) {
    putInstructionComparison(teamId, sessionId, item)
    setActiveId(item.id)
    setIndex(item.status === 'choosing' ? firstCaseToChoose(item.cases) : 0)
  }

  const start = useMutation(
    {
      mutationFn: (body: StartComparisonRequest) =>
        window.api.mexericaStartInstructionComparison(body),
      onSuccess: enter,
      onError: (error) => {
        const code = parseAtlasError(error).code

        if (code === 'interview_running') {
          explain(t('Could not start the comparison'), error)
          void window.api.mexericaInstructionComparisons(bot).then(
            (next) => {
              if (next?.comparison) enter(next.comparison)
              else onClose()
            },
            () => onClose(),
          )

          return
        }
        explain(t('Could not start the comparison'), error)
        if (code === 'conflict') onClose()
      },
    },
    queryClient,
  )
  const stop = useMutation(
    {
      mutationFn: (ref: ComparisonRef) => window.api.mexericaStopInstructionComparison(ref),
      onSuccess: (item) => putInstructionComparison(teamId, sessionId, item),
      onError: (error) => explain(t('Could not stop the comparison'), error),
    },
    queryClient,
  )
  const resume = useMutation(
    {
      mutationFn: (ref: ComparisonRef) => window.api.mexericaResumeInstructionComparison(ref),
      onSuccess: (item) => {
        putInstructionComparison(teamId, sessionId, item)
        if (item.status === 'choosing') setIndex(firstCaseToChoose(item.cases))
      },
      onError: (error) => explain(t('Could not continue the comparison'), error),
    },
    queryClient,
  )
  const choose = useMutation(
    {
      mutationFn: (body: { caseId: string; choice: ComparisonChoice }) =>
        window.api.mexericaChooseInstructionComparison({
          ...bot,
          id: activeId ?? '',
          ...body,
        }),
      onSuccess: (item) => {
        putInstructionComparison(teamId, sessionId, item)
        const last = index >= cases.length - 1

        if (!last) setIndex(index + 1)
      },
      onError: (error) => {
        if (parseAtlasError(error).code === 'conflict') {
          toast.error(t('Could not save your choice'), t('This case can no longer be chosen.'))
          void query.refetch()
        } else {
          explain(t('Could not save your choice'), error)
        }
      },
    },
    queryClient,
  )
  const restore = useMutation(
    {
      mutationFn: () =>
        window.api.mexericaRestoreInstructions({
          ...bot,
          revision: comparison?.beforeRevision ?? 0,
          expectedRevision: comparison?.afterRevision ?? 0,
        }),
      onSuccess: (saved) => {
        toast.success(t('The old instructions are back. The new ones stay in Versions.'))
        onRestored?.(saved.instructions)
        onDone()
      },
      onError: (error) => {
        if (parseAtlasError(error).code === 'conflict')
          toast.error(t('The instructions changed elsewhere. Check the versions again.'))
        else
          toast.apiError(t('Could not restore this version'), error, {
            fallback: connectionHint(),
          })
      },
    },
    queryClient,
  )

  if (!activeId) {
    return (
      <PickStep
        name={name}
        offer={offer}
        picked={picked}
        starting={start.isPending}
        onToggle={(id) =>
          setPicked((now) => {
            const next = new Set(now)

            if (next.has(id)) next.delete(id)
            else next.add(id)

            return next
          })
        }
        onCancel={() => onClose()}
        onStart={() => {
          const before = offer.beforeRevision
          const after = offer.afterRevision

          if (selectedIds.length < 3 || before === undefined || after === undefined) return
          const id = request?.key === requestKey ? request.id : crypto.randomUUID()

          if (request?.key !== requestKey) setRequest({ key: requestKey, id })
          start.mutate({
            ...bot,
            id,
            caseIds: selectedIds,
            beforeRevision: before,
            afterRevision: after,
          })
        }}
      />
    )
  }

  if (!comparison) return null
  const stage = stageOf(comparison)
  const leave = () => onClose(activeId)

  if (stage === 'run') {
    return (
      <RunStep
        name={name}
        comparison={comparison}
        stopping={stop.isPending}
        resuming={resume.isPending}
        onStop={() => stop.mutate({ ...bot, id: activeId })}
        onResume={() => resume.mutate({ ...bot, id: activeId })}
        onLeave={leave}
      />
    )
  }

  if (stage === 'blind' && current) {
    return (
      <BlindStep
        cases={cases}
        index={index}
        vote={vote}
        saving={choose.isPending}
        onVote={(choice) => setVotes((now) => ({ ...now, [current.id]: choice }))}
        onBack={() => setIndex(Math.max(0, index - 1))}
        onNext={() => {
          if (current.same) {
            if (index < cases.length - 1) setIndex(index + 1)

            return
          }
          if (!vote) return
          choose.mutate({ caseId: current.id, choice: vote })
        }}
        onClose={leave}
      />
    )
  }

  if (stage === 'result') {
    return (
      <ResultStep
        comparison={comparison}
        restoring={restore.isPending}
        onAdjust={onDone}
        onKeep={() => {
          toast.success(t('The new instructions stay in effect.'))
          onDone()
        }}
        onRestore={() => restore.mutate()}
      />
    )
  }

  return null
}
