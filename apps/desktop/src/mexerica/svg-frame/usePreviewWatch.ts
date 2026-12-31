import { useEffect, useId, useState } from 'react'

import { FILE_PREVIEW_FRAME_NAME } from '../../components/agent/artifacts/filePreviewFrameName'
import { toast } from '../../components/ui/toast'
import { useStableCallback } from '../../hooks/useStableCallback'
import { t } from '../../i18n'

import { previewWatchApi, useFrameRestarts } from './frameRestarts'

/** The name a preview frame is watched by, and whether what it draws had to be closed. */
export function usePreviewWatch(content: string, onStuck?: () => void) {
  const restarts = useFrameRestarts()
  const name = `${FILE_PREVIEW_FRAME_NAME}${useId()}${String(restarts)}`
  const [closed, setClosed] = useState<string>()
  const close = useStableCallback(() => {
    setClosed(content)
    toast.info(t('The preview took too long to draw, so it was closed.'))
    onStuck?.()
  })

  useEffect(() => {
    let here = true

    void previewWatchApi()
      ?.mexericaPreviewStuck?.(name)
      .then(
        (stuck) => {
          if (stuck && here) close()
        },
        () => undefined,
      )

    return () => {
      here = false
    }
  }, [name, close])

  return { name, stuck: closed === content }
}
