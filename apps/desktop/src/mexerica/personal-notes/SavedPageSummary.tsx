// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { use, useCallback, useRef } from 'react'

import { maySummarizePage } from '../../../../../packages/personal-areas/src/saved-page'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { useBergaEnabled } from '../berga/queries'
import { useBergaShell, useOpenBergaChat } from '../berga/shell'

import { SavedPageSummaryContext } from './savedPageSummaryContext'

import type { NotesScope } from './contract'
import type { OpenSummaryDraft } from './savedPageSummaryContext'

export function SavedPageSummary({ link }: { link: URL }) {
  const context = use(SavedPageSummaryContext)
  const enabled = useBergaEnabled(context?.scope.teamId)

  if (!context || !enabled || !maySummarizePage(link)) return null

  return <SummaryRequest key={link.href} link={link.href} {...context} />
}

function SummaryRequest({
  scope: { teamId, userId },
  link,
  openDraft,
}: {
  scope: NotesScope
  link: string
  openDraft: OpenSummaryDraft
}) {
  const { needsComputer, openComputers } = useBergaShell(teamId, userId)
  const opening = useRef(false)
  const onSession = useCallback(
    (sessionId: string) =>
      openDraft(
        sessionId,
        teamId,
        t(
          'Summarize this public page in three points: {url}. Use only content available without signing in, and tell me if the page is unavailable.',
          { url: link },
        ),
      ),
    [link, openDraft, teamId],
  )
  const { open, pending } = useOpenBergaChat(teamId, userId, onSession)

  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={() => {
          if (opening.current) return
          if (needsComputer && openComputers) {
            openComputers()

            return
          }
          opening.current = true
          void open().finally(() => {
            opening.current = false
          })
        }}
      >
        {pending
          ? t('Opening…')
          : needsComputer && openComputers
            ? t('Connect a computer')
            : t('Draft summary request')}
      </Button>
      {needsComputer && (
        <span role="status" className="text-[13px] text-secondary">
          {t('No computer available')}
        </span>
      )}
    </>
  )
}
