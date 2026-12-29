import { useEffect, useState } from 'react'

import { RESTART_IDLE_PROBE } from '../../../shared/mexerica/restart-activity'
import { reportFrontendError } from '../../lib/frontendErrorReporter'
import { coverOpen } from '../legal-consent/consentCover'

import { loadNews, VERSIONS } from './news'
import { OPEN_WHATS_NEW } from './open'
import { markNewsSeen, startAccount, useUnreadNews } from './seen'
import { WhatsNewDialog } from './WhatsNewDialog'

import type { NewsPage } from './news'

/** Lets the window finish opening, with what a Bot is doing and any question it has. */
const SETTLE_MS = 3000

/** The news is inside the app, so this is a broken build; no window opens without it. */
const notLoaded = (err: unknown) =>
  reportFrontendError({
    source: 'window-error',
    phase: 'whats_new_load_failed',
    message: String(err),
  })

/** The page answers as it does before an update's restart: nothing written, running or open. */
const nothingGoingOn = () =>
  document.hasFocus() &&
  !coverOpen() &&
  !window.dispatchEvent(new Event(RESTART_IDLE_PROBE, { cancelable: true }))

/** Opens the news by itself once after an update, when the person arrives and nothing is going on.
 * Only closing it counts as reading it, so a restart meanwhile loses nothing. */
export function WhatsNewHost({ userId }: { userId: string }) {
  const unread = useUnreadNews(userId)
  const [view, setView] = useState<{
    id: number
    news: NewsPage[]
    asked: boolean
    open: boolean
  } | null>(null)
  // Read in another window of the app, it closes here too.
  const open = Boolean(view?.open && (view.asked || unread.length > 0))

  const show = (news: NewsPage[], asked: boolean) =>
    setView({ id: performance.now(), news, asked, open: true })

  useEffect(() => startAccount(userId), [userId])

  useEffect(() => {
    const openAll = () =>
      void loadNews(VERSIONS)
        .then((news) => show(news, true))
        .catch(notLoaded)

    window.addEventListener(OPEN_WHATS_NEW, openAll)

    return () => window.removeEventListener(OPEN_WHATS_NEW, openAll)
  }, [])

  useEffect(() => {
    if (open || unread.length === 0) return
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const arrive = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        void loadNews(unread)
          .then((news) => {
            if (live && nothingGoingOn()) show(news, false)
          })
          .catch(notLoaded)
      }, SETTLE_MS)
    }

    arrive()
    window.addEventListener('focus', arrive)

    return () => {
      live = false
      clearTimeout(timer)
      window.removeEventListener('focus', arrive)
    }
  }, [open, unread])

  if (!view) return null

  return (
    <WhatsNewDialog
      key={view.id}
      open={open}
      news={view.news}
      startAt={view.asked ? view.news.length - 1 : 0}
      onClose={() => {
        markNewsSeen(userId)
        setView({ ...view, open: false })
      }}
    />
  )
}
