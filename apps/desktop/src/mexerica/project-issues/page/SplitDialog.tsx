// The Agent splits the issue: it reads, suggests, and the person decides what is created.
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Modal } from '../../../components/Modal'
import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { refreshIssues } from '../actions'
import { useBoard } from '../context'

import { botsQuery } from './queries'
import { SplitFooter } from './SplitFooter'
import { createParts, wanted } from './createParts'
import { SplitPartList } from './SplitPartList'
import { SplitStart } from './SplitStart'
import { SplitStatus } from './SplitStatus'
import { useSplit } from './useSplit'

import type { Issue } from '../../../../shared/mexerica/project-issues/model'

export function SplitDialog({
  issue,
  onClose,
  onByHand,
}: {
  issue: Issue
  onClose: () => void
  onByHand: () => void
}) {
  const { at } = useBoard()
  const { phase, parts, setParts, retry } = useSplit(at, issue.id)
  const bots = useQuery(botsQuery(at), queryClient)
  const [start, setStart] = useState(false)
  const [chosen, setChosen] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [tried, setTried] = useState(false)
  const list = bots.data?.bots ?? []
  const botId = chosen ?? list[0]?.id
  const count = parts.filter(wanted).length
  const failed = parts.filter((part) => part.failed)

  const create = async () => {
    if (busy || !count) return
    setBusy(true)
    setTried(true)
    const done = await createParts(parts, {
      at,
      parent: issue,
      botId: start ? botId : undefined,
      changed: setParts,
    })

    setBusy(false)
    refreshIssues(at)
    if (done.some((part) => part.failed)) return
    const made = done.filter((part) => part.created).length

    toast.success(
      made === 1 ? t('1 sub-issue created') : t('{count} sub-issues created', { count: made }),
    )
    onClose()
  }

  return (
    <Modal
      open
      width={540}
      // What is being created is not lost by closing in the middle of it.
      onClose={busy ? undefined : onClose}
      closeOnBackdrop={!tried}
      title={t('The Agent splits the issue')}
      footer={
        <SplitFooter
          phase={phase}
          count={count}
          busy={busy}
          tried={tried}
          again={failed.length > 0}
          blocked={start && !botId}
          onClose={onClose}
          onByHand={onByHand}
          onRetry={retry}
          onCreate={() => void create()}
        />
      }
    >
      <div className="px-5 pb-3">
        <SplitStatus phase={phase} botId={botId} />
        {phase === 'review' && (
          <>
            <SplitPartList
              parts={parts}
              onChange={setParts}
              busy={busy}
              locked={tried}
              starting={start}
            />
            <SplitStart
              on={start}
              onChange={setStart}
              bots={list}
              botId={botId}
              onBot={setChosen}
              loading={bots.isPending}
              failed={bots.isError}
              onRetry={() => void bots.refetch()}
              disabled={busy}
            />
            {!busy && failed.length > 0 && (
              <p role="alert" className="mt-2 text-[12.5px] text-status-danger">
                {failed.every((part) => part.failed === 'start')
                  ? t('All the sub-issues were created, but some Tasks did not start.')
                  : t('Some sub-issues were not created. Trying again does only what is missing.')}
              </p>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
