// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useState } from 'react'

import { useDebouncedValue } from '../../components/agent/panel/historyPageHooks'
import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { locale, t } from '../../i18n'

import { ReadStatus } from './Controls'
import { NotebookEditor } from './NotebookEditor'
import { useCenterRead, useCenterWrite } from './queries'

import type {
  CenterCommand,
  NotebookInput,
  NotebookItem,
  NotebookState,
  NotebookTarget,
} from './contract'
import type { Owner } from './queries'

type Props = { owner: Owner; filter: string; onCount?: (count: number) => void }
type Write = Extract<CenterCommand, { op: 'add' | 'edit' | 'remove' | 'share' }>
type Kind = NotebookInput['kind']

function kindLabel(kind: Kind) {
  return {
    note: t('Note'),
    decision: t('Decision'),
    summary: t('Summary'),
    deadline: t('Deadline'),
    responsibility: t('Responsibility'),
    pending: t('Pending item'),
  }[kind]
}

function Entries({
  owner,
  target,
  filter,
  onCount,
  state,
}: Props & { target: NotebookTarget; state: NotebookState }) {
  const { sessionId } = target
  const query = useDebouncedValue(filter, 220)
  const ready = query === filter.trim() && query.length <= 256
  const entries = useCenterRead(owner, { op: 'entries', sessionId, state, query }, ready)
  const items = entries.isError || !ready ? [] : (entries.data?.items ?? [])

  useEffect(() => onCount?.(items.length), [items.length, onCount])

  if (filter.trim().length > 256)
    return <p role="alert">{t('Search with up to 256 characters.')}</p>
  if (!ready || entries.isError || !entries.data) return <ReadStatus query={entries} />

  return <EntryList owner={owner} items={items} target={target} state={state} />
}

type ListProps = Pick<Props, 'owner'> & {
  items: NotebookItem[]
  target: NotebookTarget
  state: NotebookState
}

function EntryList({ owner, items, target, state }: ListProps) {
  const { sessionId, canWrite } = target
  const write = useCenterWrite<Write>(owner)
  const [edit, setEdit] = useState<NotebookItem | 'new' | null>(null)
  const [remove, setRemove] = useState<NotebookItem | null>(null)
  const [sharing, setSharing] = useState<NotebookItem | null>(null)
  const offer = sharing?.share
  const purge = state === 'forgotten'
  const active = state === 'active'
  const busy = write.isPending
  const editable = (item: NotebookItem) => canWrite && item.canManage
  const current = (item: NotebookItem) =>
    items.find((row) => row.id === item.id && row.version === item.version && editable(row))
  const close = () => {
    setEdit(null)
    setRemove(null)
    setSharing(null)
  }
  const send = (cmd: Write) => write.mutate(cmd, { onSuccess: close })
  const editor = (item?: NotebookItem) => (
    <NotebookEditor
      label={kindLabel}
      target={target}
      item={item}
      restore={!active}
      pending={busy}
      cancel={close}
      save={(input) =>
        send(
          item
            ? { op: 'edit', sessionId, id: item.id, version: item.version, input }
            : { op: 'add', sessionId, input },
        )
      }
    />
  )

  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-secondary">
          {target.scope === 'bot'
            ? t('Private to the bot owner.')
            : t('Shared with eligible channel members. Only people can add entries.')}
        </p>
        {canWrite && active && !edit && (
          <Button size="sm" disabled={busy} onClick={() => setEdit('new')}>
            {t('Add entry')}
          </Button>
        )}
      </div>
      {edit === 'new' && canWrite && editor()}
      {edit && edit !== 'new' && !current(edit) && (
        <div role="alert">
          {t('Entry changed or unavailable.')}{' '}
          <Button variant="ghost" size="xs" onClick={close}>
            {t('Close')}
          </Button>
        </div>
      )}
      {!items.length && !edit && <p className="text-tertiary">{t('No entries found.')}</p>}
      {items.map((item) => {
        if (edit && edit !== 'new' && edit.id === item.id && current(edit))
          return <div key={item.id}>{editor(edit)}</div>

        return (
          <article
            key={item.id}
            className="space-y-2 rounded-xl border border-line-control/60 px-4 py-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="font-semibold">{kindLabel(item.kind)}</h4>
              <span className="text-xs text-secondary">
                {item.origin === 'bot' ? t('Bot') : t('Human')} ·{' '}
                {item.authorId === owner.userId ? t('You') : item.authorId} ·{' '}
                {new Date(item.updatedAt).toLocaleString(locale)}
              </span>
            </div>
            <p className="whitespace-pre-wrap break-words leading-relaxed">{item.text}</p>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {item.expiresAt && (
                <span className="mr-auto text-xs text-secondary">
                  {t('Valid until')} · {new Date(item.expiresAt).toLocaleString(locale)}
                </span>
              )}
              {editable(item) && !edit && (
                <>
                  <Button
                    size="xs"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => setEdit(item)}
                  >
                    {active ? t('Edit') : t('Restore')}
                  </Button>
                  {active && target.scope === 'channel' && item.share && (
                    <Button
                      size="xs"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => setSharing(item)}
                    >
                      {t('Share with current members')}
                    </Button>
                  )}
                  <Button
                    size="xs"
                    variant="ghost"
                    className="text-status-danger"
                    disabled={busy}
                    onClick={() => setRemove(item)}
                  >
                    {purge ? t('Erase permanently') : t('Forget')}
                  </Button>
                </>
              )}
            </div>
          </article>
        )
      })}
      {sharing && offer && current(sharing)?.share?.audience === offer.audience && (
        <AppAlertDialog
          open
          title={t('Share with current members')}
          description={t(
            'This entry will be visible to all current readers of “{channel}”, including bots and anyone with team-wide access ({count} in total).',
            { channel: target.title, count: offer.readers },
          )}
          confirmLabel={t('Share entry')}
          onClose={close}
          onConfirm={() =>
            send({
              op: 'share',
              sessionId,
              id: sharing.id,
              version: sharing.version,
              audience: offer.audience,
            })
          }
        />
      )}
      {remove && current(remove) && (
        <AppAlertDialog
          open
          destructive
          onClose={close}
          {...removalPrompt(purge)}
          onConfirm={() =>
            send({ op: 'remove', sessionId, id: remove.id, version: remove.version, purge })
          }
        />
      )}
    </>
  )
}

/** One notebook, open on its active entries. */
export function Notebook({ target, ...props }: Props & { target: NotebookTarget }) {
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
      <Entries key={state} {...props} target={target} state={state} />
    </>
  )
}

export function Notebooks(props: Props) {
  const query = useCenterRead(props.owner, { op: 'targets' })
  const [picked, setPicked] = useState('')
  const targets = query.isError ? [] : (query.data?.targets ?? [])
  const target = picked ? targets.find((row) => row.sessionId === picked) : targets[0]
  const { onCount } = props

  useEffect(() => {
    if (!target) onCount?.(0)
  }, [target, onCount])

  if (query.isError || !query.data) return <ReadStatus query={query} />
  if (!targets.length)
    return <p className="text-secondary">{t('No private bot or channel notebooks available.')}</p>

  return (
    <>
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
      {target && (
        <Notebook
          {...props}
          key={JSON.stringify([target.sessionId, target.scope, target.canWrite])}
          target={target}
        />
      )}
    </>
  )
}

function removalPrompt(purge: boolean) {
  return {
    title: purge ? t('Erase permanently') : t('Forget entry'),
    description: purge
      ? t('This entry will be erased permanently. You cannot undo this.')
      : t('You can restore this entry from Forgotten.'),
    confirmLabel: purge ? t('Erase permanently') : t('Forget'),
  }
}
