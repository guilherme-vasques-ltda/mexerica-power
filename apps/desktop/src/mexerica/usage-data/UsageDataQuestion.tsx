import { useEffect, useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { Pocket, PocketActions } from '../pocket/Pocket'

import { UsageDataList } from './UsageDataList'

/** Nothing on top of the work: a dialog, or a window the person is not looking at, waits. */
const canAsk = () => document.hasFocus() && !document.querySelector('[role="dialog"]')

/**
 * Asked once per account on this computer, after some days of use. The main process saves a no as it answers
 * that it is time, so closing the app or ignoring the card is a no too, and it never comes back.
 */
export function UsageDataQuestion({ active }: { active: boolean }) {
  const [asking, setAsking] = useState(false)
  const [listing, setListing] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!active) return
    let live = true
    const ask = () => {
      if (!canAsk()) return
      window.api
        .usageDataAsk()
        .then((time) => {
          if (time && live) setAsking(true)
        })
        .catch(() => {})
    }
    const timer = setTimeout(ask, 60_000)

    window.addEventListener('focus', ask)

    return () => {
      live = false
      clearTimeout(timer)
      window.removeEventListener('focus', ask)
    }
  }, [active])

  const turnOn = () => {
    setSaving(true)
    window.api
      .usageDataSet(true)
      .then(() => setAsking(false))
      .catch((err: unknown) => {
        toast.apiError(t('Could not save privacy settings'), err, { fallback: t('Try again.') })
      })
      .finally(() => setSaving(false))
  }

  if (!asking || !active) return null

  return (
    <>
      <section
        aria-labelledby="usage-data-question"
        className="fixed bottom-4 end-4 z-40 w-[340px] max-w-[calc(100vw-2rem)] rounded-xl border border-line-control bg-surface-raised p-4 shadow-lg"
      >
        <h2 id="usage-data-question" className="text-[14px] font-semibold text-primary">
          {t('Want to help improve Mexerica?')}
        </h2>
        <p className="mt-1.5 text-[13px] leading-5 text-secondary">
          {t(
            'Send usage numbers: which screens you open, how many jobs your Bots finish, how long they take and which kinds of error appear. Never what you write, names, files or your account.',
          )}
        </p>
        <Pocket className="mt-3">
          <PocketActions>
            <Button size="sm" disabled={saving} onClick={turnOn}>
              {t('Turn on')}
            </Button>
            <Button variant="ghost" size="sm" disabled={saving} onClick={() => setAsking(false)}>
              {t('Not now')}
            </Button>
          </PocketActions>
        </Pocket>
        <Button
          variant="ghost"
          size="sm"
          className="-ms-2.5 mt-1 text-action-primary"
          onClick={() => setListing(true)}
        >
          {t('See everything that is sent')}
        </Button>
      </section>
      <UsageDataList open={listing} onClose={() => setListing(false)} />
    </>
  )
}
