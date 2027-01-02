// The question a cloud computer's work opens with: give it the project's keys, or go on without. On a
// device that is not in the person's Vault it says where the yes is given, since it cannot be here.
import { useQuery } from '@tanstack/react-query'
import { KeyRound } from 'lucide-react'
import { useState } from 'react'

import { parseAtlasError } from '../../api/errors'
import { Button } from '../../components/ui/button'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { refreshInputRequests } from '../../lib/inputRequestRefresh'
import { vaultStatusQuery } from '../../lib/query/vault'
import { answeringInbox } from '../../views/inbox/useInbox'
import { localizedServerError } from '../serverErrors'
import { vaultIsOn } from '../vault-card/vaultSecretModel'

import { Leaf, Segments } from './marks'

import type { CloudKeysAsk } from '../../../shared/mexerica/cloud-keys'

export function CloudKeysCard({
  teamId,
  requestId,
  ask,
  onWithout,
}: {
  teamId: string | undefined
  requestId: string
  ask: CloudKeysAsk
  onWithout: () => unknown
}) {
  const userId = useCurrentUser()?.id ?? ''
  const vault = useQuery({ ...vaultStatusQuery(userId), enabled: Boolean(userId) })
  const [giving, setGiving] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const count = ask.items.length
  const without = (variant: 'ghost' | 'secondary') => (
    <Button size="sm" variant={variant} disabled={giving} onClick={onWithout}>
      {t('Continue without keys')}
    </Button>
  )

  async function give() {
    if (!teamId) return
    setGiving(true)
    setFailed(null)
    try {
      await answeringInbox(requestId, window.api.cloudKeysGive(teamId, ask, false))
      refreshInputRequests()
    } catch (error) {
      const { code, message } = parseAtlasError(error)

      setFailed(localizedServerError(code, message))
    } finally {
      setGiving(false)
    }
  }

  if (vault.isPending) return null
  if (vaultIsOn(vault.data) !== true)
    return (
      <div
        role="group"
        aria-label={t('Waiting for a device of yours')}
        className="flex items-start gap-3 rounded-xl border border-line-control p-4"
      >
        <Segments />
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-main">{t('Waiting for a device of yours')}</p>
          <p className="mt-1 text-[13px] text-secondary">
            {t('Open Mexerica on a device of yours to release this project’s keys.')}
          </p>
          <p className="mt-1 text-[13px] text-secondary">
            {t('The job starts by itself after that.')}
          </p>
          <div className="mt-2.5">{without('secondary')}</div>
        </div>
      </div>
    )
  const rows = [
    [t('Project'), ask.projectName],
    [t('Job'), ask.taskTitle],
    [t('Where'), t('Mexerica Cloud, new computer')],
  ]

  return (
    <div
      role="group"
      aria-labelledby={`${requestId}-title`}
      className="rounded-xl surface-raised bg-surface-raised p-4"
    >
      <div className="flex items-center gap-3">
        <span className="relative grid size-9 flex-none place-items-center rounded-[10px] border border-line-control bg-surface-sunken text-secondary">
          <KeyRound aria-hidden className="size-[18px]" strokeWidth={1.8} />
          <Leaf className="absolute -end-0.5 -top-0.5" />
        </span>
        <h2 id={`${requestId}-title`} className="text-[17px] font-semibold text-main">
          {t('Release the keys for this job?')}
        </h2>
      </div>
      <dl className="mt-3">
        {rows.map(([term, value]) => (
          <div
            key={term}
            className="flex justify-between gap-4 border-t border-line-control py-1.5 text-[13.5px]"
          >
            <dt className="flex-none text-secondary">{term}</dt>
            <dd className="min-w-0 break-words text-end text-main">{value}</dd>
          </div>
        ))}
      </dl>
      <ul className="mt-1 flex flex-wrap gap-1.5">
        {ask.items.map(({ id, name }) => (
          <li
            key={id}
            dir="ltr"
            className="break-all rounded-[7px] border border-line-control bg-surface-sunken px-2 py-1 font-mono text-[12.5px] font-bold text-main"
          >
            {name}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[13px] text-secondary">
        {t(
          'It is only for this computer and ends when it is deleted. The value does not show in the conversation.',
        )}
      </p>
      {failed && (
        <p role="alert" className="mt-2 text-[13px] text-error">
          {failed}
        </p>
      )}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        {without('ghost')}
        <Button size="sm" disabled={giving || !teamId} onClick={() => void give()}>
          {count === 1 ? t('Release 1 key') : t('Release {count} keys', { count })}
        </Button>
      </div>
    </div>
  )
}
