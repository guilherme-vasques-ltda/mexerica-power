import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'

import { pageExpired } from '../../../shared/mexerica/pages'

import type { ListedPage, PagesOp } from '../../../shared/mexerica/pages'

export function PageDeadline({
  page,
  change,
  now,
}: {
  page: ListedPage
  change: (op: PagesOp) => Promise<void>
  now: number
}) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const { expiresAt, id, version } = page

  if (page.deleting)
    return <span className="text-[12.5px] text-warning">{t('Deletion incomplete')}</span>
  if (!expiresAt) return null
  const expired = pageExpired(page, now)
  const until = new Date(expiresAt * 1000)
  const soon = expiresAt * 1000 - now <= 7 * 86_400_000
  const renew = async () => {
    setBusy(true)
    setFailed(false)
    try {
      await change({ kind: 'renew', id, version, expiresAt })
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-x-2">
      <p className={`m-0 text-[12.5px] ${soon ? 'text-warning' : 'text-secondary'}`}>
        {expired ? t('Expired') : t('Expires: {date}', { date: until.toLocaleDateString(locale) })}
      </p>
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => void renew()}>
        {t('Renew page')}
      </Button>
      {failed && (
        <span role="alert" className="text-[12.5px] text-warning">
          {t('Try again.')}
        </span>
      )}
    </div>
  )
}
