// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { explicitShapeRequest } from '../../../../../../packages/skyberga/src/ink-intent.ts'
import { onAnnotation } from '../../mexerica/skyberga/annotations/host.ts'
import { annotationIntent } from '../../mexerica/skyberga/annotations/intent.ts'

import type { createLiveHandoff } from './live-handoff.ts'
import type { createLivePoint } from './live-point.ts'
import type { createLiveToolBridge } from './live-tool-bridge.ts'

const line = (text: string) => text.replace(/\n/gu, ' ')

const annotationRequested = (text: string) =>
  annotationIntent(line(text)) !== null || explicitShapeRequest(line(text))

export function liveAnnotations(
  core: Parameters<typeof onAnnotation>[0],
  handoff: Pick<ReturnType<typeof createLiveHandoff>, 'takeDrawing' | 'drawingOnly'>,
  pointer: ReturnType<typeof createLivePoint>,
): Pick<Parameters<typeof createLiveToolBridge>[0], 'point' | 'sketch' | 'annotationOnly'> {
  return {
    annotationOnly: () => handoff.drawingOnly(annotationRequested),
    async point(grant, _note, turnId, signal) {
      const speech = await handoff.takeDrawing(grant, signal, (text) => {
        const intent = annotationIntent(line(text))

        return intent?.kind === 'point' || intent?.kind === 'point-note'
      })

      if (speech === null || signal.aborted) return false
      if (process.platform !== 'darwin') return pointer.draw(grant, '', turnId)

      return (await onAnnotation(core, line(speech), { signal }))?.ok === true
    },
    async sketch(grant, shapes, turnId, signal) {
      const speech = await handoff.takeDrawing(grant, signal, (text) => {
        const intent = annotationIntent(line(text))

        return intent ? intent.kind !== 'unsupported' : explicitShapeRequest(line(text))
      })

      if (speech === null || signal.aborted) return false
      const request = line(speech)

      if (!annotationIntent(request)) return pointer.sketch(grant, shapes, turnId)

      return (await onAnnotation(core, request, { signal }))?.ok === true
    },
  }
}
