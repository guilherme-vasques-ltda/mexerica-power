// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { locale, t } from '../../i18n'
import { ReadStatus } from '../memory-center/Controls'
import { centerKey } from '../memory-center/queries'

import type { Method, MethodCommand, MethodResult } from './contract'
import type { Owner } from '../memory-center/queries'

export function MemoryMethods({ teamId }: { teamId: string }) {
  const user = useCurrentUser()

  if (!user || !teamId) return null

  return <Methods key={teamId + user.id} owner={{ teamId, userId: user.id }} />
}

function Methods({ owner }: { owner: Owner }) {
  const client = useQueryClient()
  const key = [...centerKey(owner), 'methods']
  const query = useQuery({
    queryKey: key,
    queryFn: () => window.api.memoryMethods(owner.teamId, { kind: 'list' }),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: 'always',
  })
  const write = useMutation({
    mutationFn: (cmd: MethodCommand) => window.api.memoryMethods(owner.teamId, cmd),
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    onSuccess: (data) => client.setQueryData(key, data),
    onError: () => client.invalidateQueries({ queryKey: key }),
  })

  if (!query.data || query.isError) return <ReadStatus query={query} />
  const { items, tasks, paused } = query.data
  const busy = write.isPending || query.isFetching

  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="font-semibold">{t('Private methods')}</h3>
          <p className="text-secondary">
            {paused
              ? t('Memory is paused. You can still withdraw methods.')
              : t(
                  'Paste these steps on separate lines in three private tasks. Confirm each result before approving this revision for private searches.',
                )}
          </p>
          <p className="text-secondary">
            {t(
              'A personal Skill looks up the current method. It cannot authorize actions or publish data.',
            )}
          </p>
        </div>
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => void query.refetch()}>
          {t('Refresh')}
        </Button>
      </div>
      {write.isError && (
        <p role="alert" className="text-status-danger">
          {t('Check the latest revision and Skill before retrying. Edited Skills are preserved.')}
        </p>
      )}
      {!paused && !items.length && (
        <p className="text-tertiary">
          {t(
            'Active Playbooks, repeated workflows you accept in Reviews and ways of working you keep from a chat appear here.',
          )}
        </p>
      )}
      {items.map((item) => (
        <MethodCard
          key={item.revision}
          item={item}
          tasks={tasks}
          busy={busy}
          send={(cmd) => write.mutate(cmd)}
        />
      ))}
    </>
  )
}

function MethodCard({
  item,
  tasks,
  busy,
  send,
}: {
  item: Method
  tasks: MethodResult['tasks']
  busy: boolean
  send: (cmd: MethodCommand) => void
}) {
  const [selected, setSelected] = useState('')
  const [removing, setRemoving] = useState(false)
  const [copy, setCopy] = useState<'ready' | 'copied' | 'failed'>('ready')
  const { id, revision, confirmed, rejectedAt, approved, skill, unavailable } = item
  const choices = tasks.filter(
    (task) =>
      item.eligible.includes(task.recordId) &&
      !confirmed.includes(task.id) &&
      (!rejectedAt || task.completedAt > rejectedAt),
  )
  const task = choices.find((option) => option.recordId === selected)
  const ready = confirmed.length === 3

  return (
    <article className="space-y-3 rounded-xl border border-line-control/60 p-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold">
          {item.title ?? (item.source === 'personal' ? t('Repeated workflow') : t('Team Playbook'))}{' '}
          · {t('Revision {number}', { number: item.sourceRevision })}
        </h4>
        <span role="status" className="text-xs text-secondary">
          {unavailable
            ? t('Unavailable')
            : approved
              ? t('Approved for private use')
              : t('{count} of 3 confirmations', { count: confirmed.length })}
        </span>
      </header>
      {item.origin && <p className="text-xs text-secondary">{t('Suggested by a Bot')}</p>}
      {item.text && <p className="whitespace-pre-wrap break-words text-secondary">{item.text}</p>}
      {item.text && !approved && (
        <Button
          size="sm"
          variant="secondary"
          onClick={() =>
            void navigator.clipboard.writeText(item.text).then(
              () => setCopy('copied'),
              () => setCopy('failed'),
            )
          }
        >
          {copy === 'ready' ? t('Copy') : copy === 'copied' ? t('Copied') : t('Copy failed')}
        </Button>
      )}
      {skill && <p className="break-all font-mono text-xs text-secondary">{skill}</p>}
      {rejectedAt && !approved && (
        <p className="text-xs text-secondary">
          {t('Rejected. Only tasks completed after rejection count.')}
        </p>
      )}
      {!unavailable &&
        !ready &&
        (choices.length ? (
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1 basis-52 space-y-1 text-xs text-secondary">
              <span>{t('Completed private task')}</span>
              <AppSelect
                ariaLabel={t('Completed private task')}
                placeholder={t('Choose a task')}
                size="sm"
                disabled={busy}
                value={task?.recordId ?? ''}
                onValueChange={setSelected}
                options={choices.map((option) => ({
                  value: option.recordId,
                  label: option.title,
                  description:
                    new Date(option.completedAt).toLocaleString(locale) +
                    ' · ' +
                    option.id.slice(-6),
                }))}
              />
            </div>
            <Button
              size="sm"
              variant="secondary"
              disabled={!task || busy}
              onClick={() =>
                task &&
                send({
                  kind: 'confirm',
                  id,
                  revision,
                  taskId: task.id,
                  recordId: task.recordId,
                  attested: true,
                })
              }
            >
              {t('I verified this method worked')}
            </Button>
          </div>
        ) : (
          <p className="text-xs text-tertiary">
            {t('No other completed private tasks are available.')}
          </p>
        ))}
      <div className="flex flex-wrap gap-2">
        {!unavailable && ready && !approved && (
          <Button size="sm" disabled={busy} onClick={() => send({ kind: 'approve', id, revision })}>
            {t('Approve this revision')}
          </Button>
        )}
        {approved && !skill && (
          <Button size="sm" disabled={busy} onClick={() => send({ kind: 'promote', id, revision })}>
            {t('Create personal Skill')}
          </Button>
        )}
        {(approved || unavailable) && (
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => send({ kind: 'withdraw', id, revision })}
          >
            {skill ? t('Withdraw method and Skill') : t('Withdraw approval')}
          </Button>
        )}
        {!unavailable && (!rejectedAt || confirmed.length > 0) && (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => send({ kind: 'reject', id, revision })}
          >
            {t('Reject and clear confirmations')}
          </Button>
        )}
        {item.origin && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setRemoving(true)}>
            {t('Remove')}
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={removing}
        title={t('Remove this method?')}
        description={t('Its confirmations, approval and personal Skill are removed too.')}
        confirmLabel={t('Remove')}
        destructive
        onClose={() => setRemoving(false)}
        onConfirm={() => {
          setRemoving(false)
          send({ kind: 'remove', id, revision })
        }}
      />
    </article>
  )
}
