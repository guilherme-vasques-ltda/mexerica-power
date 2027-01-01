import { useEffect, useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { SeatedMexeriquinha } from '../SeatedMexeriquinha'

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
        className="update-notif-enter fixed end-4 bottom-4 z-40 w-[348px] max-w-[calc(100vw-2rem)] rounded-[14px] border border-line-control bg-surface-raised px-5 pt-8 pb-5 shadow-lg"
      >
        <SeatedMexeriquinha className="start-4" />
        <h2 id="usage-data-question" className="text-[15px] font-semibold text-primary">
          {t('Will you help me make Mexerica better?')}
        </h2>
        <p className="mt-1.5 text-[13px] leading-5 text-secondary">
          {t(
            'We are a small team. Knowing what gets stuck and what is used most shows us what to fix first.',
          )}
        </p>
        <p className="mt-2 text-[13px] leading-5 text-secondary">
          {t(
            'Only a usage summary is sent, such as screens opened, times and types of error. Never what you write, names, files or your account.',
          )}
        </p>
        <button
          type="button"
          className="mt-2 cursor-pointer rounded-sm text-[13px] text-action-primary underline-offset-4 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-line-focus"
          onClick={() => setListing(true)}
        >
          {t('See everything that is sent')}
        </button>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Button disabled={saving} onClick={turnOn}>
            {t('I want to help')}
          </Button>
          <Button variant="secondary" disabled={saving} onClick={() => setAsking(false)}>
            {t('Not now')}
          </Button>
        </div>
      </section>
      <UsageDataList open={listing} onClose={() => setListing(false)} />
    </>
  )
}
