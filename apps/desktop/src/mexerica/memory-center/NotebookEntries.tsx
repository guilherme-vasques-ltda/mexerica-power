// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'

import { kindLabel, removalPrompt } from './notebook-text'
import { NotebookEditor } from './NotebookEditor'
import { useCenterWrite } from './queries'

import type { CenterCommand, NotebookItem, NotebookState, NotebookTarget } from './contract'
import type { NotebookDraft } from './NotebookEditor'
import type { Owner } from './queries'
import type { ReactNode } from 'react'

type Write = Extract<CenterCommand, { op: 'add' | 'edit' | 'remove' | 'share' }>
type Props = {
  owner: Owner
  /** Inside another section: entries are its rows, and its own action is not the main one. */
  inset?: boolean
  items: NotebookItem[]
  target: NotebookTarget
  state: NotebookState
  /** Shown in place of the entries while they cannot be read. */
  status: ReactNode
}

/** A notebook's entries and the form of the one being written, which outlives a failed read. */
export function EntryList({ owner, items, target, state, inset, status }: Props) {
  const { sessionId, canWrite } = target
  const write = useCenterWrite<Write>(owner)
  const [edit, setEdit] = useState<NotebookItem | 'new' | null>(null)
  const [draft, setDraft] = useState<NotebookDraft>()
  const [remove, setRemove] = useState<NotebookItem | null>(null)
  const [sharing, setSharing] = useState<NotebookItem | null>(null)

  // A confirmation hidden by a failed read does not come back by itself.
  if (status && (remove || sharing)) {
    setRemove(null)
    setSharing(null)
  }
  const offer = sharing?.share
  const purge = state === 'forgotten'
  const active = state === 'active'
  const busy = write.isPending
  const editable = (item: NotebookItem) => canWrite && item.canManage
  const current = (item: NotebookItem) =>
    items.find((row) => row.id === item.id && row.version === item.version && editable(row))
  const close = () => {
    setEdit(null)
    setDraft(undefined)
    setRemove(null)
    setSharing(null)
  }
  const send = (cmd: Write) => write.mutate(cmd, { onSuccess: close })
  const editor = (item?: NotebookItem) => (
    <NotebookEditor
      label={kindLabel}
      target={target}
      item={item}
      draft={draft}
      change={setDraft}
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
      {!status && (
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-secondary">
            {target.scope === 'bot'
              ? t('Private to the bot owner.')
              : t('Shared with eligible channel members. Only people can add entries.')}
          </p>
          {canWrite && active && !edit && (
            <Button
              size="sm"
              variant={inset ? 'secondary' : undefined}
              disabled={busy}
              onClick={() => setEdit('new')}
            >
              {t('Add entry')}
            </Button>
          )}
        </div>
      )}
      {edit === 'new' && canWrite && editor()}
      {status}
      {!status && edit && edit !== 'new' && !current(edit) && (
        <div role="alert">
          {t('Entry changed or unavailable.')}{' '}
          <Button variant="ghost" size="xs" onClick={close}>
            {t('Close')}
          </Button>
        </div>
      )}
      {!status && !items.length && !edit && (
        <p className="text-tertiary">{t('No entries found.')}</p>
      )}
      {items.map((item) => {
        if (edit && edit !== 'new' && edit.id === item.id && current(edit))
          return <div key={item.id}>{editor(edit)}</div>

        return (
          <article
            key={item.id}
            className={
              inset
                ? 'space-y-2 border-t border-line-control/60 pt-3'
                : 'space-y-2 rounded-xl border border-line-control/60 px-4 py-3'
            }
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
