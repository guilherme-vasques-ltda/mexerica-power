// On an event's card: what happened to the change, the time asked, and what the person can do.
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { eventWhen } from './eventWhen'
import { guestsNotice, otherGuests, warnsGuests } from './googleEventForm'
import { saveStateText } from './saveLabel'
import { saveKey } from './savingState'
import { saveStore } from './useSaving'

import type { SaveMarkOf } from './savingState'
import type { SaveScope } from './savingStore'

function sentence(phase: SaveMarkOf['phase']) {
  if (phase === 'saving') return saveStateText(phase)
  if (phase === 'checking') return t('We are checking whether your change was saved.')
  if (phase === 'refused') return t('Google did not save your change.')
  if (phase === 'unconfirmed') return t('We could not confirm that your change was saved.')

  return t('This event changed somewhere else, so your change was not saved.')
}

export function SaveNotice({
  save: { phase, asked, google },
  scope,
  onDone,
}: {
  save: SaveMarkOf
  scope: SaveScope
  onDone: () => void
}) {
  const [confirming, setConfirming] = useState(false)
  const key = saveKey(google)

  function again() {
    void saveStore.retry(scope, key)
    onDone()
  }

  return (
    <div className="space-y-2 rounded-lg bg-surface-sunken p-3">
      <p role="status" className="text-primary">
        {sentence(phase)}
      </p>
      <p>
        {t('Requested: {when}', { when: eventWhen(asked) })}
        {asked.title !== google.title && <span className="block break-words">{asked.title}</span>}
        {asked.location && asked.location !== google.location && (
          <span className="block break-words">{asked.location}</span>
        )}
      </p>
      {phase !== 'saving' && phase !== 'checking' && (
        <div className="flex justify-end gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              saveStore.discard(scope, key)
              onDone()
            }}
          >
            {t('Discard|calendarSave')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              if (warnsGuests(google, otherGuests(asked))) setConfirming(true)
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
