// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  maySummarizePage,
  savedPageId,
  savedPageUrl,
  SAVED_PAGE_CATEGORY,
} from '../../../../packages/personal-areas/src/saved-page'
import { MexericaApiError } from '../api/mexerica-client'
import { t } from '../shared/i18n'

import type { MexericaClient } from '../api/mexerica-client'

type Context = { client: MexericaClient; teamId: string; userId: string }
type Tab = Pick<chrome.tabs.Tab, 'title' | 'url' | 'incognito'>

export function captureLink(tab: Tab | null): { url: URL; title: string } | null {
  if (tab?.incognito) return null
  const url = savedPageUrl(tab?.url)

  return url
    ? { url, title: (tab?.title?.replace(/\s+/gu, ' ').trim() || url.hostname).slice(0, 200) }
    : null
}

export async function saveLink(
  { client, teamId, userId }: Context,
  { url, title }: NonNullable<ReturnType<typeof captureLink>>,
  current: () => boolean,
): Promise<'saved' | 'existing' | undefined> {
  const id = await savedPageId(url)

  if (!current()) return
  try {
    await client.applyPersonalNote(teamId, userId, {
      kind: 'note.create',
      id,
      opId: `${Date.now()}-${crypto.randomUUID()}`,
      fields: { title, body: url.href, category: SAVED_PAGE_CATEGORY },
    })

    return 'saved'
  } catch (error) {
    // The create endpoint reports a conflict when this exact ID already exists. Leave the note intact.
    if (error instanceof MexericaApiError && error.code === 'personal_notes_conflict') {
      if (!current()) return
      const existing = await client.readPersonalNote(teamId, userId, id)

      if (existing.body.split('\n', 1)[0]?.trim() === url.href) return 'existing'
    }

    throw error
  }
}

export function mountReadLater({
  root,
  context,
  tab,
  summaryAvailable,
  prepareSummary,
}: {
  root: ParentNode
  context: () => Context | null
  tab: () => Promise<Tab | null>
  summaryAvailable: () => boolean
  prepareSummary: (prompt: string, current: () => boolean) => Promise<boolean>
}): () => void {
  const button = root.querySelector<HTMLButtonElement>('#btn-save-page')!
  const row = root.querySelector<HTMLElement>('#save-page-feedback')!
  const status = row.querySelector<HTMLElement>('[role=status]')!
  const summary = row.querySelector<HTMLButtonElement>('#btn-summary-draft')!
  const close = row.querySelector<HTMLButtonElement>('#btn-close-save-page')!
  let generation = 0

  function current(gen: number, started: Context): boolean {
    const active = context()

    return (
      button.isConnected &&
      gen === generation &&
      active?.client === started.client &&
      active.teamId === started.teamId &&
      active.userId === started.userId
    )
  }

  function feedback(message: string) {
    row.hidden = false
    status.textContent = message
    summary.hidden = true
    summary.disabled = false
    summary.onclick = null
  }

  close.addEventListener('click', () => {
    row.hidden = true
    summary.onclick = null
    button.focus()
  })
  button.addEventListener('click', async () => {
    const started = context()
    const gen = ++generation

    if (!started) return
    const stillCurrent = () => current(gen, started)

    button.disabled = true
    close.disabled = true
    feedback(t('savePagePending'))
    try {
      const link = captureLink(await tab())

      if (!stillCurrent()) return
      if (!link) {
        feedback(t('savePageUnavailable'))

        return
      }
      const result = await saveLink(started, link, stillCurrent)

      if (!result || !stillCurrent()) return
      feedback(t(result === 'saved' ? 'savePageDone' : 'savePageExisting'))
      if (maySummarizePage(link.url) && summaryAvailable()) {
        summary.hidden = false
        summary.onclick = async () => {
          if (!stillCurrent() || row.hidden) return
          summary.disabled = true
          const ready = await prepareSummary(
            t('pageSummaryPrompt', { url: link.url.href }),
            () => stillCurrent() && !row.hidden,
          ).catch(() => false)

          if (!stillCurrent()) return
          summary.disabled = false
          if (ready) row.hidden = true
          else status.textContent = t('pageSummaryDraftUnavailable')
        }
      }
    } catch {
      if (stillCurrent()) feedback(t('savePageFailed'))
    } finally {
      if (stillCurrent()) {
        button.disabled = false
        close.disabled = false
      }
    }
  })

  return () => {
    const started = context()
    const gen = ++generation

    button.hidden = true
    button.disabled = false
    close.disabled = false
    row.hidden = true
    summary.disabled = false
    summary.onclick = null
    if (!started) return
    void started.client
      .personalNotesAvailable(started.teamId, started.userId)
      .then((available) => {
        if (current(gen, started)) button.hidden = !available
      })
      .catch(() => {})
  }
}
