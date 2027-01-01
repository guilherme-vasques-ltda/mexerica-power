// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Globe } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { BrowserTabControls } from '../mexerica/browser-live/BrowserLive'
import { ProfileMenu } from '../mexerica/browser-profiles/ProfileMenu'
import { useProfile } from '../mexerica/browser-profiles/useProfile'
import { addressFor, remember } from '../mexerica/browser-profiles/library'
import { Button } from '../components/ui/button'
import { PageMeta } from '../app/pageMeta'
import { registerBrowserView } from '../app/workspace/watchedDockTabs'
import { BrowserLoadingProgress } from '../components/BrowserLoadingProgress'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { useWorkspaceTab } from '../hooks/useWorkspaceTab'
import { t } from '../i18n'
import { BROWSER_HOME_URL, normalizeBrowserUrl } from '../lib/browserUrl'
import { createBrowserWebview } from '../mexerica/browser-audio/webview'

import { HistoryButtons } from '../mexerica/browser-profiles/HistoryButtons'
import { localPreviewRecorder } from './browser/localPreviewRecorder'
import { focusOpenedPage } from './browser/pageFocus'
import { PageMarkLayer } from '../mexerica/page-drawing/PageMarkLayer'
import { PageActions } from '../mexerica/browser-toolbar/PageActions'
import { useNarrowToolbar } from '../mexerica/browser-toolbar/useNarrowToolbar'
import { usePageComments } from '../mexerica/prototypes/usePageComments'

import type { WebviewTag } from 'electron'

/** Each mounted dock tab owns its webview and navigation history. */
export function BrowserView({
  teamId,
  url,
  onNavigate,
  onComment,
}: {
  teamId: string
  url?: string
  onNavigate?: (url: string) => void
  onComment?: (text: string, filePaths: string[]) => void
}) {
  const [initialUrl] = useState(() => normalizeBrowserUrl(url ?? BROWSER_HOME_URL))
  const lastUrl = useRef(initialUrl)
  const [committed, setCommitted] = useState(initialUrl)
  const onNavigateRef = useRef(onNavigate)

  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<WebviewTag | null>(null)
  const { isActive, tabId, conversationId, browserZoom } = useWorkspaceTab()
  const zoomRef = useRef(browserZoom)

  const activeRef = useRef(isActive)

  useEffect(() => {
    onNavigateRef.current = onNavigate
    zoomRef.current = browserZoom
    activeRef.current = isActive
  }, [isActive, browserZoom, onNavigate])
  const userId = useCurrentUser()?.id
  const { profile, failure, retry } = useProfile(teamId, userId)
  const current = profile?.current
  const bot = current?.kind === 'bot'
  const [human, setHuman] = useState(false)
  const locked = bot && !human
  const previewRef = useRef<ReturnType<typeof localPreviewRecorder> | null>(null)
  const [address, setAddress] = useState(initialUrl)
  const [title, setTitle] = useState(t('Browser'))
  const [nav, setNav] = useState({ back: false, forward: false })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [guestId, setGuestId] = useState<number | null>(null)
  const { ref: barRef, narrow, tiny } = useNarrowToolbar()
  const comments = usePageComments(viewRef, teamId, committed, onComment, userId, activeRef)
  const { reset: resetComments, resetPick, discardDrawing, moved, leave } = comments

  // A drawing never follows to another tab. Neither it nor a comment being sent changes
  // conversation, team or account.
  useEffect(() => discardDrawing, [isActive, discardDrawing])
  useEffect(() => leave, [conversationId, teamId, userId, leave])

  useEffect(() => {
    const host = hostRef.current

    if (!host || !profile) return
    const { view, detachAudio } = createBrowserWebview(tabId, initialUrl, profile.partition)
    const preview = localPreviewRecorder(
      view,
      userId && profile.current.kind === 'personal' ? { userId, teamId } : undefined,
    )

    previewRef.current = preview

    const sync = () => {
      const currentUrl = view.getURL()

      if (/^https?:\/\//i.test(currentUrl)) {
        lastUrl.current = currentUrl
        setCommitted(currentUrl)
        setAddress(currentUrl)
        onNavigateRef.current?.(currentUrl)
      }
      setNav({ back: view.canGoBack(), forward: view.canGoForward() })
    }
    const onDocument = () => {
      resetComments()
      sync()
      if (!['temporary', 'bot'].includes(profile.current.kind)) {
        try {
          remember(profile.current.id, view.getURL())
        } catch {
          /* History is optional when local storage is full. */
        }
      }
    }
    const onInPage = (event: Electron.DidNavigateInPageEvent) => {
      if (!event.isMainFrame) return
      if (lastUrl.current.includes('/mexerica-storage/objects/')) resetComments()
      else moved(event.url)
      sync()
      void preview.navigatedInPage(activeRef.current)
    }
    let unregister: (() => void) | undefined
    const onReady = () => {
      unregister?.()
      unregister = registerBrowserView(tabId, view)
      setReady(true)
      setGuestId(view.getWebContentsId())
      view.setZoomFactor(zoomRef.current ?? 1)
      sync()
    }
    const onStart = () => {
      if (lastUrl.current.includes('/mexerica-storage/objects/')) resetComments()
      else resetPick()
      preview.invalidate()
      setLoading(true)
      setError(null)
    }
    // An event that does not say which document moved counts as the main one.
    const onNavigation = (event: { isMainFrame?: boolean; isInPlace?: boolean }) => {
      if (event.isMainFrame !== false && !event.isInPlace) discardDrawing()
    }
    const onStop = () => {
      setLoading(false)
      sync()
    }
    const onFail = (event: Electron.DidFailLoadEvent) => {
      if (event.isMainFrame && event.errorCode !== -3) {
        setError(event.errorDescription)
        setLoading(false)
      }
    }
    const onTitle = ({ title }: Electron.PageTitleUpdatedEvent) => setTitle(title || t('Browser'))

    view.addEventListener('dom-ready', onReady)
    view.addEventListener('did-navigate', onDocument)
    view.addEventListener('did-navigate-in-page', onInPage)
    view.addEventListener('did-start-loading', onStart)
    view.addEventListener('did-start-navigation', onNavigation)
    view.addEventListener('did-stop-loading', onStop)
    view.addEventListener('did-fail-load', onFail)
    view.addEventListener('page-title-updated', onTitle)
    host.appendChild(view)
    viewRef.current = view
    if (activeRef.current && profile.current.kind !== 'bot') focusOpenedPage(view, document)

    return () => {
      detachAudio()
      unregister?.()
      preview.dispose()
      previewRef.current = null
      view.removeEventListener('dom-ready', onReady)
      view.removeEventListener('did-navigate', onDocument)
      view.removeEventListener('did-navigate-in-page', onInPage)
      view.removeEventListener('did-start-loading', onStart)
      view.removeEventListener('did-start-navigation', onNavigation)
      view.removeEventListener('did-stop-loading', onStop)
      view.removeEventListener('did-fail-load', onFail)
      view.removeEventListener('page-title-updated', onTitle)
      view.remove()
      viewRef.current = null
    }
  }, [initialUrl, resetComments, resetPick, discardDrawing, moved, tabId, teamId, userId, profile])

  useEffect(() => {
    if (isActive && ready && !loading && !error) void previewRef.current?.capture()
  }, [error, isActive, loading, ready])

  useEffect(() => {
    if (!url || url === lastUrl.current || !viewRef.current) return
    const next = normalizeBrowserUrl(url)

    lastUrl.current = next
    viewRef.current.src = next
  }, [url])

  if (failure)
    return (
      <Button size="sm" variant="secondary" onClick={retry}>
        {t('Try again.')}
      </Button>
    )
  const buttonClass =
    'flex h-7 w-7 shrink-0 items-center justify-center rounded text-secondary hover:bg-state-hover hover:text-main disabled:opacity-30'
  const markable = comments.available && !bot && current?.kind !== 'temporary'

  return (
    <PageMeta pageKey="team.browser" title={title} icon={<Globe className="h-3.5 w-3.5" />}>
      <div className="flex h-full min-h-0 w-full flex-col">
        {bot && (
          <BrowserTabControls
            team={teamId}
            session={conversationId}
            dockTab={tabId}
            onControl={setHuman}
          />
        )}
        <form
          ref={barRef}
          inert={locked}
          className="relative flex items-center gap-1 border-b border-line-control px-2 py-1.5"
          onSubmit={(event) => {
            event.preventDefault()
            const url = addressFor(current?.id, address)

            setAddress(url)
            setError(null)
            if (!viewRef.current) return
            viewRef.current.src = url
            viewRef.current.focus()
          }}
        >
          <HistoryButtons
            compact={narrow}
            tiny={tiny}
            viewRef={viewRef}
            nav={nav}
            buttonClass={buttonClass}
            ready={ready}
            loading={loading}
          />
          <input
            aria-label={t('Search or enter URL')}
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            onFocus={(event) => event.target.select()}
            spellCheck={false}
            className="ms-1 h-7 min-w-0 flex-1 rounded-md bg-surface-sheet px-2.5 text-xs text-main outline-none focus:ring-1 focus:ring-line-control"
            placeholder={t('Search or enter URL')}
          />
          {current && userId && (
            <ProfileMenu
              team={teamId}
              user={userId}
              guestId={guestId}
              tabId={tabId}
              profile={current}
              address={committed}
              view={viewRef}
              compact={narrow}
            />
          )}
          <PageActions
            narrow={narrow}
            reload={tiny ? { loading } : undefined}
            tabId={tabId}
            guestId={guestId}
            url={address}
            active={isActive}
            ready={ready}
            canGoForward={nav.forward}
            marks={
              markable
                ? { comments, disabled: !ready || loading || !!error || comments.saving }
                : undefined
            }
            buttonClass={buttonClass}
            viewRef={viewRef}
          />
          <BrowserLoadingProgress loading={loading} failed={error !== null} />
        </form>
        {comments.toolbar}
        {error && (
          <div
            role="alert"
            className="border-b border-error/30 bg-error/10 px-3 py-2 text-xs text-error"
          >
            {t('Could not load this page: {error}. Check the address or reload to retry.', {
              error,
            })}
          </div>
        )}
        <div className="relative min-h-0 flex-1">
          <div inert={locked || comments.drawing} ref={hostRef} className="h-full" />
          <PageMarkLayer comments={comments} zoom={browserZoom ?? 1} />
        </div>
      </div>
    </PageMeta>
  )
}
