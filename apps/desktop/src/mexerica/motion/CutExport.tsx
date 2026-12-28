import { Download } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { saveMotion } from './media'
import { encodeCut } from './media/encode'
import { formats } from './media/formats'
import { packProject } from './media/project'
import { reading } from './phrasing'
import { isSound } from './production'

import type { Cut } from './media/cut'
import type { Project } from './production'

export function CutExport({
  cut,
  project,
  busy,
}: {
  cut?: Cut
  project: Project
  busy: (running: boolean) => void
}) {
  const job = useRef<AbortController | null>(null)
  const [progress, show] = useState<number>()
  const [bypass, setBypass] = useState<Cut>()
  const [output, setOutput] = useState<Awaited<ReturnType<typeof formats>>>()
  const landscape = project.plan.formato === '16:9'
  const sound = Boolean(cut?.mix)
  const missingAudio = cut && cut.missing.length > 0 && cut.missing.every(isSound)
  const ready = cut && (cut.complete || (missingAudio && cut === bypass))

  useEffect(() => {
    let current = true

    void formats(landscape, sound).then((result) => {
      if (current) setOutput(result)
    })

    return () => {
      current = false
    }
  }, [landscape, sound])
  useEffect(() => () => job.current?.abort(), [])
  async function download(kind: 'zip' | 'wav' | 'webm' | 1 | 2) {
    if (job.current) return
    const controller = new AbortController()

    job.current = controller
    try {
      let blob: Blob

      if (kind === 'zip') blob = await packProject(project)
      else if (kind === 'wav' && cut?.mix) blob = cut.mix
      else if (kind !== 'wav' && cut && ready) {
        busy(true)
        show(0)
        const { plan } = project

        blob = await encodeCut(cut, plan, kind, show, controller.signal)
      } else return
      if (!controller.signal.aborted)
        await saveMotion(
          blob,
          `Motion-${project.plan.estilo ?? 'studio'}-${project.plan.formato.replace(':', 'x')}`,
        )
    } catch (err) {
      if (!controller.signal.aborted)
        toast.apiError(t('Could not export the video'), err, { fallback: t('Please try again.') })
    } finally {
      cut?.pause()
      if (job.current === controller) job.current = null
      show(undefined)
      busy(false)
    }
  }
  if (progress !== undefined)
    return (
      <div className="space-y-3" role="status">
        <p>
          {t('Recording…')} {Math.round(progress * 100)}%
        </p>
        <progress value={progress} max={1} className="w-full" />
        <p>{t('Keep this chat open while recording.')}</p>
        <Button size="sm" variant="secondary" onClick={() => job.current?.abort()}>
          {t('Cancel')}
        </Button>
      </div>
    )

  return (
    <div className="flex flex-wrap gap-2">
      {missingAudio && !ready && (
        <Button size="sm" variant="secondary" onClick={() => setBypass(cut)}>
          {t('Continue without missing audio')}
        </Button>
      )}
      {(!project.plan.estilo || project.plan.estilo === 'samba') &&
        project.plan.cenas.map((s, i) => {
          const tight = reading(s, project.plan.estilo === 'samba').flatMap((g) =>
            g.warning ? [g.warning.text] : [],
          )

          return tight.length ? (
            <p key={s.id} className="w-full break-words text-xs text-warning">
              {t('Allow more time to read')} · {i + 1}. <bdi>{tight.join(' · ')}</bdi>
            </p>
          ) : null
        })}
      {output && <p className="w-full text-xs text-secondary">{output.label}</p>}
      <Button size="sm" disabled={!ready} onClick={() => void download(2)}>
        <Download size={15} />
        {t('Save video')} · 1080p
      </Button>
      <Button size="sm" variant="secondary" disabled={!ready} onClick={() => void download(1)}>
        540p
      </Button>
      {output?.webm && (
        <Button
          size="sm"
          variant="secondary"
          disabled={!ready}
          onClick={() => void download('webm')}
        >
          WebM · 1080p
        </Button>
      )}
      <Button size="sm" variant="secondary" onClick={() => void download('zip')}>
        {t('Project')} · ZIP
      </Button>
      {cut?.mix && (
        <Button variant="secondary" size="sm" onClick={() => void download('wav')}>
          {t('Audio')} · WAV
        </Button>
      )}
    </div>
  )
}
