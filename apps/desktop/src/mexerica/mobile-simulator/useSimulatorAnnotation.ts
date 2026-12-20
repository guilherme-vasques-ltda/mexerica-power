// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useEffect, useRef, useState } from 'react'

import { composerDraftKey } from '../../components/agent/panel/composerDrafts.ts'
import { deliverComposerAttachment } from '../../components/agent/panel/composerAttachmentDelivery.ts'
import { toast } from '../../components/ui/toast.ts'
import { t } from '../../i18n/index.ts'
import { saveAnnotatedAttachment } from '../image-annotation/saveAnnotatedAttachment.ts'

import { pngNaturalSize, simulatorFrameFileName } from './frame.ts'

import type { MobileSimulatorDevice } from '../../../shared/mexerica/mobile-simulator.ts'

type FrameAnnotation = {
  url: string
  fileName: string
  naturalSize: { width: number; height: number }
  draftKey: string
}

export function useSimulatorAnnotation({
  teamId,
  sessionId,
  selected,
}: {
  teamId: string
  sessionId?: string | null
  selected: MobileSimulatorDevice | undefined
}) {
  const frameRef = useRef<Uint8Array<ArrayBuffer> | null>(null)
  const [hasFrame, setHasFrame] = useState(false)
  const [annotation, setAnnotation] = useState<FrameAnnotation | null>(null)
  const onFrame = useCallback((frame: Uint8Array<ArrayBuffer> | null) => {
    frameRef.current = frame
    setHasFrame(Boolean(frame))
  }, [])

  useEffect(
    () => () => {
      if (annotation) URL.revokeObjectURL(annotation.url)
    },
    [annotation],
  )

  const start = () => {
    const frame = frameRef.current

    if (!frame || !selected || !sessionId) return
    const url = URL.createObjectURL(new Blob([frame], { type: 'image/png' }))

    setAnnotation({
      url,
      fileName: simulatorFrameFileName(selected.name),
      naturalSize: pngNaturalSize(frame),
      draftKey: composerDraftKey(teamId, sessionId),
    })
  }

  const save = async (file: File) => {
    if (!annotation) return
    const saved = await saveAnnotatedAttachment(file)
    const { visible } = deliverComposerAttachment(annotation.draftKey, saved.filePath)

    if (saved.previewUrl.startsWith('blob:')) URL.revokeObjectURL(saved.previewUrl)
    if (!visible) toast.success(t('Screen added to the chat'))
    setAnnotation(null)
  }

  const cancel = () => setAnnotation(null)

  return { hasFrame, onFrame, annotation, start, save, cancel }
}
