// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useRef, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { changeDocument, readRecovery } from './client'
import { WikiWithdrawal } from './WikiWithdrawal'

import type { DriveChoices, DriveGrant, DriveRecovery } from './contract'

type Props = {
  teamId: string
  id: string
  wiki: boolean
  choices?: DriveChoices
  onDone: () => void
}

// Never synthesize an empty editable document when the object store is offline.
export function AccessRecovery({ teamId, id, wiki, choices, onDone }: Props) {
  const [data, setData] = useState<DriveRecovery>()
  const [target, setTarget] = useState<DriveGrant | 'wiki'>()
  const running = useRef(false)
  const [pending, setPending] = useState(false)
  const [generation, reload] = useState(0)

  useEffect(() => {
    let active = true

    void readRecovery(teamId, id, wiki).then(
      (value) => {
        const isPublic = 'withdrawKey' in value

        if (active && value.id === id && wiki === isPublic) setData(value)
      },
      () => {
        /* The parent already offers a retry. */
      },
    )

    return () => {
      active = false
    }
  }, [teamId, id, wiki, generation])

  if (!data) return null
  if ('withdrawKey' in data)
    return (
      <WikiWithdrawal teamId={teamId} id={id} withdrawKey={data.withdrawKey} onWithdrawn={onDone} />
    )

  const { version, sequence: expectedSequence, grants } = data

  if (!grants.length && !data.publishedVersion) return null

  function access(grant: DriveGrant) {
    const people = grant.kind === 'user' ? choices?.users : choices?.bots
    const name = people?.find((person) => person.id === grant.id)?.name ?? grant.id

    return t('Access for {name}', { name })
  }

  async function revoke() {
    if (!target || running.current) return
    running.current = true
    setPending(true)
    try {
      await changeDocument(
        teamId,
        id,
        version,
        target === 'wiki'
          ? { action: 'unpublish', expectedSequence }
          : {
              action: 'share',
              expectedSequence,
              grants: grants.filter((grant) => grant !== target),
            },
      )
      onDone()
    } catch (error) {
      toast.apiError(t('Could not update the document'), error, { fallback: t('Try again.') })
      setData(undefined)
      reload((n) => n + 1)
    } finally {
      running.current = false
      setTarget(undefined)
      setPending(false)
    }
  }

  return (
    <section className="max-h-80 w-full max-w-sm space-y-3 overflow-auto rounded-lg border border-line-control p-4">
      <h2 className="truncate font-medium text-main">{data.title}</h2>
      {data.publishedVersion && (
        <Button size="xs" variant="secondary" disabled={pending} onClick={() => setTarget('wiki')}>
          {t('Unpublish')}
        </Button>
      )}
      {grants.map((grant) => (
        <div className="flex items-center justify-between gap-2" key={grant.kind + grant.id}>
          <span className="truncate">{access(grant)}</span>
          <Button size="xs" variant="secondary" disabled={pending} onClick={() => setTarget(grant)}>
            {t('Revoke')}
          </Button>
        </div>
      ))}
      {target && (
        <ConfirmDialog
          open
          title={target === 'wiki' ? t('Remove from the Wiki?') : access(target)}
          description={
            target === 'wiki'
              ? t(
                  'The team will lose access to the published snapshot. Document access stays the same.',
                )
              : data.title
          }
          confirmLabel={target === 'wiki' ? t('Unpublish') : t('Revoke')}
          destructive
          onConfirm={revoke}
          onClose={() => {
            if (!running.current) setTarget(undefined)
          }}
        />
      )}
    </section>
  )
}
