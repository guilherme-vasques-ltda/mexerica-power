import { useEffect } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { deliverWindowCapture } from './composerTarget'
import { setWindowCapturePickerOpen, useWindowCapturePickerOpen } from './pickerStore'
import { WindowCapturePicker } from './WindowCapturePicker'

/** App-level listener for the window-capture shortcut and its picker. */
export function WindowCaptureHost() {
  const open = useWindowCapturePickerOpen()

  useEffect(() => {
    const offOpen = window.api?.onWindowCaptureOpenPicker?.(() => setWindowCapturePickerOpen(true))
    const offResult = window.api?.onWindowCaptureResult?.((payload) => {
      if (payload.ok) void deliverWindowCapture(payload)
      else if (payload.reason === 'protected')
        toast.info(t('This window is protected and was not captured.'))
    })

    return () => {
      offOpen?.()
      offResult?.()
    }
  }, [])

  return <WindowCapturePicker open={open} onClose={() => setWindowCapturePickerOpen(false)} />
}
