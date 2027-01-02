// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { DraftSnapshot } from './draft-fields'

/** What the person should know before sending, with nothing to press. */
export function ComposerNotes({ notes }: { notes: (string | undefined | false)[] }) {
  return notes.map(
    (note) =>
      note && (
        <p
          key={note}
          role="status"
          className="shrink-0 rounded-lg bg-surface-muted px-3 py-2 text-[12.5px] break-words text-status-warning"
        >
          {note}
        </p>
      ),
  )
}

/** What stands between a draft and a new send, in words. */
export function ComposerNotice({
  snapshot,
  onReopen,
  onRefresh,
  onChecked,
  onCopyFiles,
}: {
  snapshot: DraftSnapshot
  onReopen: () => void
  onRefresh: () => void
  onChecked: () => void
  onCopyFiles: () => void
}) {
  const state = snapshot.draft?.state
  let text: string
  let action: { label: string; run: () => void }

  if (state === 'uncertain') {
    text = t('This email may have been sent. Check your Sent folder before trying again.')
    action = { label: t('Try again'), run: onReopen }
  } else if (state === 'sending' && snapshot.busy !== 'sending') {
    text = t('This email is being sent.')
    action = { label: t('Refresh'), run: onRefresh }
  } else if (snapshot.unconfirmed) {
    text = t(
      "We couldn't confirm the send. It may have gone out. Check your Sent folder before sending again.",
    )
    action = { label: t('I checked the Sent folder'), run: onChecked }
  } else if (snapshot.files === 'failed' && !snapshot.busy) {
    text = t('The files of the original email were not copied, so this cannot be sent yet.')
    action = { label: t('Try again'), run: onCopyFiles }
  } else return null

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-lg bg-surface-muted px-3 py-2">
      <p className="min-w-0 flex-1 text-[12.5px] text-status-warning" role="alert">
        {text}
      </p>
      <Button size="xs" variant="secondary" onClick={action.run}>
        {action.label}
      </Button>
    </div>
  )
}
