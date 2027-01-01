// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  DEFAULT_X_HANDLES,
  matchesXHandle,
  normalizeXPostUrl,
  parseXHandles,
  stripMatchedHandles,
} from '../shared/x-mentions'

import type { XCapturedPost, XMentionPayload } from '../shared/x-mentions'

;(() => {
  const globalObj = window as unknown as { __mexericaXMentionsInstalled?: boolean }

  if (globalObj.__mexericaXMentionsInstalled) return
  globalObj.__mexericaXMentionsInstalled = true

  /** Off until the extension says the person is signed in and wants it. */
  let enabled = false
  let handles: string[] = [...DEFAULT_X_HANDLES]
  let lastCaptureKey = ''
  let lastCaptureAt = 0

  const COMPOSER_SELECTOR = '[data-testid^="tweetTextarea_"]'
  const SUBMIT_SELECTOR = '[data-testid="tweetButton"], [data-testid="tweetButtonInline"]'
  const TWEET_SELECTOR = 'article[data-testid="tweet"]'

  function refreshConfig(): void {
    try {
      void chrome.runtime
        .sendMessage<{ enabled?: boolean; handles?: string[] }>({ type: 'x-mentions-config' })
        .then((res) => {
          if (!res) return
          if (typeof res.enabled === 'boolean') enabled = res.enabled
          if (Array.isArray(res.handles)) handles = parseXHandles(res.handles)
        })
        .catch(() => {})
    } catch {
      // Extension context may have been reloaded.
    }
  }

  refreshConfig()

  chrome.runtime.onMessage.addListener((msg: unknown) => {
    const data = msg as { type?: string; enabled?: boolean; handles?: string[] } | null

    if (data?.type === 'x-mentions-config-update') {
      if (typeof data.enabled === 'boolean') enabled = data.enabled
      if (Array.isArray(data.handles)) handles = parseXHandles(data.handles)
    }
  })

  function extractPostFromArticle(article: Element): XCapturedPost | null {
    const textEl = article.querySelector('[data-testid="tweetText"]')
    const text = (textEl?.textContent ?? '').trim()
    const timeEl = article.querySelector('time')
    const statusLink = timeEl?.closest('a[href*="/status/"]') as HTMLAnchorElement | null
    const fallbackLink = article.querySelector('a[href*="/status/"]') as HTMLAnchorElement | null
    const url = normalizeXPostUrl(
      statusLink?.getAttribute('href') ?? fallbackLink?.getAttribute('href'),
    )
    const userNameEl = article.querySelector('[data-testid="User-Name"]')
    const rawUserText = (userNameEl?.textContent ?? '').trim()
    const handleMatch = /@([a-z0-9_]{1,15})/i.exec(rawUserText)
    const authorHandle = handleMatch ? `@${handleMatch[1]}` : '@unknown'
    const authorName = handleMatch
      ? rawUserText.slice(0, handleMatch.index).trim() || undefined
      : undefined
    const timestamp = timeEl?.getAttribute('datetime') ?? timeEl?.textContent?.trim() ?? undefined

    if (!text && !url) return null

    return {
      authorHandle,
      ...(authorName ? { authorName } : {}),
      text: text || '(post sem texto / mídia)',
      ...(url ? { url } : {}),
      ...(timestamp ? { timestamp } : {}),
    }
  }

  function findComposerForTrigger(triggerEl: Element | null): HTMLElement | null {
    if (!triggerEl) return null
    const direct = triggerEl.closest<HTMLElement>(COMPOSER_SELECTOR)

    if (direct) return direct
    const container =
      triggerEl.closest('[role="dialog"]') ??
      triggerEl.closest('[data-testid="inline_reply_offscreen"]') ??
      triggerEl.closest('form') ??
      triggerEl.parentElement?.parentElement?.parentElement ??
      document
    const composers = [...container.querySelectorAll<HTMLElement>(COMPOSER_SELECTOR)]

    for (let i = composers.length - 1; i >= 0; i--) {
      const el = composers[i]!
      const text = (el.innerText ?? el.textContent ?? '').trim()

      if (text) return el
    }

    return null
  }

  function isReplyContext(triggerEl: Element | null, posts: XCapturedPost[]): boolean {
    if (posts.length === 0) return false
    const dialog = triggerEl?.closest('[role="dialog"]')

    if (dialog) return Boolean(dialog.querySelector(TWEET_SELECTOR))
    // On a status thread page, inline replies sit below the main post(s).
    if (/\/status\/\d+/i.test(location.pathname)) return true

    return Boolean(triggerEl?.closest('[data-testid="tweetButtonInline"]'))
  }

  function isButtonDisabled(el: Element | null): boolean {
    if (!el) return false
    if (el.getAttribute('aria-disabled') === 'true') return true
    if (el instanceof HTMLButtonElement && el.disabled) return true

    return false
  }

  function collectContextPosts(triggerEl: Element | null): XCapturedPost[] {
    const dialog = triggerEl?.closest('[role="dialog"]')
    const articles = dialog
      ? [...dialog.querySelectorAll(TWEET_SELECTOR)]
      : [...document.querySelectorAll(TWEET_SELECTOR)]
    const posts: XCapturedPost[] = []
    const seenUrls = new Set<string>()

    for (const article of articles) {
      if (
        !dialog &&
        triggerEl &&
        (triggerEl.compareDocumentPosition(article) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
      ) {
        // Stop before replies below the inline composer on a status page.
        break
      }
      const post = extractPostFromArticle(article)

      if (!post) continue
      const dedupeKey = post.url ?? `${post.authorHandle}:${post.text.slice(0, 80)}`

      if (seenUrls.has(dedupeKey)) continue
      seenUrls.add(dedupeKey)
      posts.push(post)
    }

    return posts.slice(-12)
  }

  function maybeCaptureMention(triggerEl: Element | null): void {
    if (!enabled) return
    if (isButtonDisabled(triggerEl)) return
    const composer = findComposerForTrigger(triggerEl)
    const replyText = (composer?.innerText ?? composer?.textContent ?? '').trim()

    if (!matchesXHandle(replyText, handles)) return
    const posts = collectContextPosts(composer ?? triggerEl)

    if (!isReplyContext(composer ?? triggerEl, posts)) return
    const key = `${location.href}|${replyText}`
    const now = Date.now()

    if (key === lastCaptureKey && now - lastCaptureAt < 5_000) return
    lastCaptureKey = key
    lastCaptureAt = now

    const payload: XMentionPayload = {
      replyText,
      ask: stripMatchedHandles(replyText, handles),
      pageUrl: location.href,
      posts,
      capturedAt: now,
    }

    try {
      void chrome.runtime.sendMessage({ type: 'x-mention-captured', payload }).catch(() => {})
    } catch {
      // Extension reloaded.
    }
  }

  document.addEventListener(
    'click',
    (ev) => {
      const target = ev.target instanceof Element ? ev.target : null
      const submitBtn = target?.closest(SUBMIT_SELECTOR)

      if (!submitBtn) return
      maybeCaptureMention(submitBtn)
    },
    true,
  )

  document.addEventListener(
    'keydown',
    (ev) => {
      if (ev.key !== 'Enter' || (!ev.metaKey && !ev.ctrlKey)) return
      const target = ev.target instanceof Element ? ev.target : null

      if (!target?.closest(COMPOSER_SELECTOR)) return
      maybeCaptureMention(target)
    },
    true,
  )
})()
