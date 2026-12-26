import { Download, FileText, Image, Video } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { paintMotion } from './art'
import { recordMotion, saveMotion } from './media'
import { Preview } from './Preview'
import { poster } from './script'

import type { MotionPlan } from './script'

export function ExportMotion({
  plan,
  image,
  sound,
}: {
  plan: MotionPlan
  image?: HTMLImageElement
  sound?: Blob
}) {
  const current = useRef<AbortController | null>(null)
  const [progress, setProgress] = useState<number | null>(null)

  useEffect(() => () => current.current?.abort(), [])
  const paint = (canvas: HTMLCanvasElement, time: number) => paintMotion(canvas, time, plan, image)

  async function download(kind: 'video' | 'cover' | 'script') {
    if (current.current) return
    const job = new AbortController()

    current.current = job
    try {
      let file: Blob

      if (kind === 'video') {
        setProgress(0)
        file = await recordMotion(paint, plan.segundos, sound ?? null, setProgress, job.signal)
      } else if (kind === 'cover') {
        const el = document.createElement('canvas')

        el.width = 540
        el.height = 960
        paint(el, poster[0] * plan.segundos)
        file = await new Promise<Blob>((ok, fail) =>
          el.toBlob((blob) => (blob ? ok(blob) : fail(new Error('Canvas export')))),
        )
      } else {
        file = new Blob([JSON.stringify(plan, null, 2)], { type: 'application/json' })
      }
      if (!job.signal.aborted) await saveMotion(file, `motion-${plan.versao}-${kind}`)
    } catch (error) {
      if (!job.signal.aborted)
        toast.apiError(t('Could not export the video'), error, { fallback: t('Please try again.') })
    } finally {
      if (current.current === job) current.current = null
      setProgress(null)
    }
  }

  return (
    <div className="space-y-3">
      {progress === null ? (
        <>
          <Preview plan={plan} image={image} sound={sound} />
          <div className="flex flex-wrap items-center gap-2 text-xs text-secondary">
            <Video size={16} />
            540 × 960 · {plan.segundos} s · MP4 / WebM
            {sound && <span>· {t('Audio')}</span>}
          </div>
          <Button className="w-full" onClick={() => void download('video')}>
            <Download size={16} />
            {t('Save video')}
          </Button>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => void download('cover')}>
              <Image size={16} />
              {t('Cover')} · PNG
            </Button>
            <Button size="sm" variant="secondary" onClick={() => void download('script')}>
              <FileText size={16} />
              {t('Project')} · JSON
            </Button>
          </div>
        </>
      ) : (
        <div role="status" className="space-y-3">
          <h3>
            {t('Recording…')} {Math.round(progress * 100)}%
          </h3>
          <progress className="w-full" max={1} value={progress} />
          <p>{t('Keep this chat open while recording.')}</p>
          <Button variant="secondary" onClick={() => current.current?.abort()}>
            {t('Cancel')}
          </Button>
        </div>
      )}
    </div>
  )
}
