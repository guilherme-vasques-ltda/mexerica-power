import { AlertDialog } from '@base-ui/react/alert-dialog'
import { useEffect, useRef, useSyncExternalStore } from 'react'

import { t } from '../i18n'
import { unsavedChanges } from '../lib/unsavedChanges'

import { Button } from './ui/button'

export function UnsavedChangesGuard() {
  const review = useSyncExternalStore(unsavedChanges.subscribe, unsavedChanges.snapshot)
  const keep = useRef<HTMLButtonElement>(null)
  const saveLabel = review?.editors.length === 0 ? t('Working...') : t('Saving…')

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!unsavedChanges.hasChanges()) return
      event.preventDefault()
      event.returnValue = true
    }

    const sync = () => {
      const dirty = unsavedChanges.hasChanges()

      if (dirty) window.addEventListener('beforeunload', warn)
      else window.removeEventListener('beforeunload', warn)
      window.api?.setUnsavedWindowChanges?.(dirty)
    }
    const off = unsavedChanges.subscribe(sync)

    sync()

    return () => {
      off()
      window.removeEventListener('beforeunload', warn)
      window.api?.setUnsavedWindowChanges?.(false)
    }
  }, [])

  useEffect(() => {
    let prepared: ((confirmed: boolean) => void) | false = false
    const off = window.api?.onUnsavedWindowReview?.((id) => {
      void unsavedChanges.prepare().then((decision) => {
        prepared = decision
        window.api.unsavedWindowDecision(id, Boolean(decision))
      })
    })
    const offFinish = window.api?.onUnsavedWindowFinish?.((id, confirmed) => {
      if (prepared) prepared(confirmed)
      window.api.unsavedWindowDecision(id, true)
      prepared = false
    })

    return () => {
      off?.()
      offFinish?.()
    }
  }, [])

  return (
    <AlertDialog.Root
      open={review !== null}
      onOpenChange={(open) => {
        if (!open) unsavedChanges.decide('keep')
      }}
    >
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="fixed inset-0 z-modal bg-black/40 backdrop-blur-sm" />
        <AlertDialog.Popup
          initialFocus={keep}
          className="fixed left-1/2 top-1/2 z-modal w-[460px] max-w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-line-control bg-surface-raised p-5 shadow-[shadow:var(--surface-shadow-raised)]"
        >
          <AlertDialog.Title className="text-sm font-semibold text-main">
            {t('Unsaved changes')}
          </AlertDialog.Title>
          <AlertDialog.Description className="mt-1 text-[13px] text-secondary">
            {t('Your changes to the channel guide have not been saved.')}
          </AlertDialog.Description>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button
              ref={keep}
              variant="secondary"
              size="sm"
              disabled={review?.busy}
              onClick={() => unsavedChanges.decide('keep')}
            >
              {t('Keep editing')}
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={review?.busy}
              onClick={() => unsavedChanges.decide('discard')}
            >
              {t('Discard changes')}
            </Button>
            <Button size="sm" disabled={review?.busy} onClick={() => unsavedChanges.decide('save')}>
              {review?.busy ? saveLabel : t('Save and leave')}
            </Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
