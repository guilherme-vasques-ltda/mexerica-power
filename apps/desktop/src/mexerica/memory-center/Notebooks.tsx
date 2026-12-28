// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useState } from 'react'

import { useDebouncedValue } from '../../components/agent/panel/historyPageHooks'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { ReadStatus } from './Controls'
import { EntryList } from './NotebookEntries'
import { useCenterRead } from './queries'

import type { NotebookState, NotebookTarget } from './contract'
import type { Owner } from './queries'

type Props = {
  owner: Owner
  filter: string
  onCount?: (count: number) => void
  /** Inside another section: entries are its rows, and its own action is not the main one. */
  inset?: boolean
}

function Entries({
  owner,
  target,
  filter,
  onCount,
  inset,
  state,
  failed,
}: Props & { target: NotebookTarget; state: NotebookState; failed: boolean }) {
  const { sessionId } = target
  const query = useDebouncedValue(filter, 220)
  const ready = query === filter.trim() && query.length <= 256
  const entries = useCenterRead(owner, { op: 'entries', sessionId, state, query }, ready)
  const read = ready && !failed && !entries.isError && entries.data !== undefined
  const items = read ? (entries.data?.items ?? []) : []

  useEffect(() => onCount?.(items.length), [items.length, onCount])

  // Always the same list, so an entry being written outlives a failed read or a search.
  const status =
    filter.trim().length > 256 ? (
      <p role="alert">{t('Search with up to 256 characters.')}</p>
    ) : (
      !read && !failed && <ReadStatus query={entries} />
    )

  return (
    <EntryList
      owner={owner}
      items={items}
      target={target}
      state={state}
      inset={inset}
      status={failed || status}
    />
  )
}

/** One notebook, open on its active entries. */
export function Notebook({
  target,
  failed = false,
  ...props
}: Props & {
  target: NotebookTarget
  /** The list of notebooks could not be read: only an entry being written stays, and the caller says why. */
  failed?: boolean
}) {
  const [state, setState] = useState<NotebookState>('active')
  const states = [
    { value: 'active', label: t('Active') },
    { value: 'expired', label: t('Expired') },
    { value: 'forgotten', label: t('Forgotten') },
  ] as const

  return (
    <>
      {target.canWrite && (
        <div className="flex flex-wrap gap-1">
          {states.map(({ value, label }) => (
            <Button
              key={value}
              size="xs"
              aria-pressed={state === value}
              variant={state === value ? 'secondary' : 'ghost'}
              onClick={() => setState(value)}
            >
              {label}
            </Button>
          ))}
        </div>
      )}
      <Entries key={state} {...props} target={target} state={state} failed={failed} />
    </>
  )
}

export function Notebooks(props: Props) {
  const query = useCenterRead(props.owner, { op: 'targets' })
  const [picked, setPicked] = useState('')
  const targets = query.data?.targets ?? []
  const target = picked ? targets.find((row) => row.sessionId === picked) : targets[0]
  const { onCount } = props

  useEffect(() => {
    if (!target) onCount?.(0)
  }, [target, onCount])

  if (!query.data || (query.isError && !targets.length)) return <ReadStatus query={query} />
  if (!targets.length)
    return <p className="text-secondary">{t('No private bot or channel notebooks available.')}</p>

  return (
    <>
      {query.isError ? (
        <ReadStatus query={query} />
      ) : (
        <AppSelect
          size="sm"
          ariaLabel={t('Notebook')}
          value={target?.sessionId ?? ''}
          onValueChange={setPicked}
          options={targets.map((row) => ({
            value: row.sessionId,
            label: `${row.scope === 'bot' ? t('Bot') : t('Channel')} · ${row.title}`,
          }))}
        />
      )}
      {target && (
        <Notebook
          {...props}
          key={JSON.stringify([target.sessionId, target.scope, target.canWrite])}
          target={target}
          failed={query.isError}
        />
      )}
    </>
  )
}
