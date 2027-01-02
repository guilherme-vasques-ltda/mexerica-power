import { useContext, useState } from 'react'

import { ConnectCardContext } from '../../components/agent/panel/connectCardContext'
import { Button } from '../../components/ui/button'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { locale, t } from '../../i18n'
import { PocketActions } from '../pocket/Pocket'
import { PocketCard } from '../pocket/PocketCard'
import { PocketFacts } from '../pocket/PocketFacts'
import { PocketLine } from '../pocket/PocketLine'
import { PocketMore } from '../pocket/PocketMore'

import { falBatchId, isVideoBatch } from './fal-batch'
import { useFalBatch, useFalBatchDecision } from './use-fal-batch'

import type { FalBatch, FalBatchItem } from './fal-batch'

const money = (usd: number) =>
  new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: usd < 1 ? 4 : 2,
  }).format(usd)

const number = (value: number) => new Intl.NumberFormat(locale).format(value)

function Request({ item, place }: { item: FalBatchItem; place: number }) {
  return (
    <li className="flex flex-col gap-1 border-t border-main pt-2 first:border-t-0 first:pt-0">
      <p dir="auto" className="whitespace-pre-wrap break-words text-[13px] text-main">
        <span className="text-secondary">{number(place)}. </span>
        {item.prompt || <bdi>{item.model}</bdi>}
      </p>
      <PocketMore>
        <PocketFacts
          facts={[
            [t('Model'), item.model],
            ...(item.files ? [[t('Files'), number(item.files)] as const] : []),
            ...item.settings.map(({ name, value }) => [name, value] as const),
          ]}
        />
      </PocketMore>
    </li>
  )
}

function Terms({ batch }: { batch: FalBatch }) {
  const models = [...new Set(batch.items.map(({ model }) => model))]

  return (
    <div className="flex flex-col gap-3">
      <PocketFacts
        facts={[
          [isVideoBatch(batch) ? t('Videos') : t('Requests'), number(batch.count)],
          [t('Model'), models.join(', ')],
          [
            t('Estimated cost'),
            batch.costUsd === null
              ? t('Cost not provided')
              : t('{cost}, on your fal.ai account', { cost: money(batch.costUsd) }),
          ],
        ]}
      />
      <ol className="flex max-h-64 flex-col gap-2 overflow-y-auto">
        {batch.items.map((item, index) => (
          <Request key={index} item={item} place={index + 1} />
        ))}
      </ol>
    </div>
  )
}

const END = {
  approved: { end: 'done', title: () => t('Batch approved') },
  refused: { end: 'refused', title: () => t('Batch refused') },
  replaced: { end: 'over', title: () => t('A newer batch took its place') },
  expired: { end: 'over', title: () => t('This card expired') },
} as const

/** What would go to fal.ai and what it may cost. The server sends none of it before the yes here. */
export function FalBatchCard({ userId, batch }: { userId: string; batch: FalBatch }) {
  const decision = useFalBatchDecision(userId, batch)
  const send = useContext(ConnectCardContext)?.send
  const [told, setTold] = useState<boolean>()
  const { state } = batch

  if (state !== 'waiting' && state !== 'preparing') {
    const { end, title } = END[state]
    const next = told
      ? t('The Agent was told to continue.')
      : t('Write to the Agent so it continues.')

    return (
      <section aria-label={title()} className="flex flex-col gap-1.5">
        <PocketLine end={end} role="status">
          <span className="text-main">{title()}</span>
          {state !== 'approved' && <> · {t('Nothing was sent to fal.ai.')}</>}
          {state === 'approved' && told !== undefined && <> · {next}</>}
        </PocketLine>
        {batch.items.length > 0 && (
          <PocketMore>
            <Terms batch={batch} />
          </PocketMore>
        )}
      </section>
    )
  }
  const waiting = state === 'waiting'
  const approve = async () => {
    try {
      if ((await decision.mutateAsync('approve')).state !== 'approved') return
    } catch {
      return
    }
    try {
      setTold(send ? (await send(t('I approved the batch. You can send it.'))) !== false : false)
    } catch {
      setTold(false)
    }
  }

  return (
    <PocketCard
      title={
        <span role="status">
          {waiting ? t('Send this batch to fal.ai?') : t('Preparing the batch…')}
        </span>
      }
      note={
        waiting
          ? `${t('Your approval is only for this content, and each request is sent once.')} ${
              batch.costUsd === null
                ? t(
                    'fal.ai did not provide the cost of this batch. Check its prices before you approve.',
                  )
                : t('The cost is an estimate from fal.ai, and the charge may differ.')
            }`
          : t('You can approve it once the Agent has shown every request.')
      }
    >
      {waiting && <Terms batch={batch} />}
      <PocketActions>
        {waiting && (
          <Button size="sm" disabled={decision.isPending} onClick={() => void approve()}>
            {t('Approve batch')}
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          disabled={decision.isPending}
          onClick={() => decision.mutate('refuse')}
        >
          {t('Refuse batch')}
        </Button>
      </PocketActions>
    </PocketCard>
  )
}

export function FalBatchToolPart({ part }: { part: { toolName: string; input?: unknown } }) {
  const userId = useCurrentUser()?.id ?? ''
  const { data: batch, isError, refetch } = useFalBatch(userId, falBatchId(part) ?? '')

  if (batch) return <FalBatchCard userId={userId} batch={batch} />
  if (!isError) return null

  return (
    <div className="flex items-center gap-3">
      <p className="text-[12.5px] text-error">{t('Could not load this batch.')}</p>
      <Button size="xs" variant="secondary" onClick={() => void refetch()}>
        {t('Try again')}
      </Button>
    </div>
  )
}
