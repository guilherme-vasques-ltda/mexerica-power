// On an event's card: what happened to the change, the time asked, and what the person can do.
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { guestsNotice, otherGuests, warnsGuests } from './googleEventForm'
import { saveStateText } from './saveLabel'
import { inputOver, saveKey } from './savingState'
import { SaveRequested } from './SaveRequested'
import { saveStore } from './useSaving'

import type { SaveMarkOf } from './savingState'
import type { SaveScope } from './savingStore'

function sentence(phase: SaveMarkOf['phase']) {
  if (phase === 'saving') return saveStateText(phase)
  if (phase === 'checking') return t('We are checking whether your change was saved.')
  if (phase === 'refused') return t('Google did not save your change.')
  if (phase === 'unconfirmed') return t('We could not confirm that your change was saved.')

  return t('This event changed somewhere else. The time on Google is the one that counts.')
}

export function SaveNotice({
  save,
  scope,
  onDone,
  follow,
}: {
  save: SaveMarkOf
  scope: SaveScope
  onDone: () => void
  /** The event's block moves: the focus goes with it. */
  follow: (key: string) => void
}) {
  const { phase, google, original, input } = save
  const [confirming, setConfirming] = useState(false)
  const key = saveKey(google)
  const settled = phase !== 'saving' && phase !== 'checking'

  function again() {
    void saveStore.retry(scope, key)
    onDone()
    follow(key)
  }

  return (
    <div className="space-y-2 rounded-lg bg-surface-sunken p-3">
      <p role="status" className="text-primary">
        {sentence(phase)}
      </p>
      <SaveRequested save={save} />
      {settled && input.description !== undefined && (
        <p className="text-primary">{t('Trying again replaces the description on Google.')}</p>
      )}
      {settled && (
        <div className="flex justify-end gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              saveStore.discard(scope, key)
              onDone()
              follow(key)
            }}
          >
            {t('Discard|calendarSave')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              const { attendees } = inputOver(original, input, google)

              if (warnsGuests(google, attendees ?? otherGuests(google))) setConfirming(true)
              else again()
            }}
          >
            {t('Try again')}
          </Button>
        </div>
      )}
      <AppAlertDialog
        open={confirming}
        title={t('Save and notify the guests?')}
        description={guestsNotice()}
        confirmLabel={t('Save')}
        onConfirm={again}
        onClose={() => setConfirming(false)}
      />
    </div>
  )
}
