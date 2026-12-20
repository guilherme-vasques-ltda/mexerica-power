import { useEffect } from 'react'

import { api } from '../../api'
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
      else if (payload.reason === 'permission')
        toast.info(t('Screen recording is off. Allow it to capture a window.'), undefined, {
          action: {
            label: t('Allow screen recording'),
            onClick: () => void api.windowCaptureRequestPermission(),
          },
        })
      else toast.error(t('Could not capture the window.'))
    })

    return () => {
      offOpen?.()
      offResult?.()
    }
  }, [])

  return <WindowCapturePicker open={open} onClose={() => setWindowCapturePickerOpen(false)} />
}
