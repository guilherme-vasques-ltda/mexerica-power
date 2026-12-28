import { useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { useStableCallback } from '../../hooks/useStableCallback'
import { t } from '../../i18n'

import { prepareCut } from './media/cut'
import { bind, openProject, UnsupportedArtwork } from './media/project'
import { mediaFeedback } from './mediaFeedback'
import { isClip, isPhoto, isSound, materials } from './production'

import type { Project } from './production'
import type { Asset } from './productionTypes'
import type { ReactNode } from 'react'

function command(kind: Asset['tipo']) {
  if (kind === 'voz') return 'voz'
  if (kind === 'musica') return 'trilha'
  if (kind === 'efeito') return 'efeito'

  return 'filmar'
}

function accepted(asset: Asset) {
  if (isClip(asset)) return 'video/mp4,video/webm,video/quicktime,.mov'
  if (isPhoto(asset)) return 'image/png,image/jpeg,image/webp,.heic,.heif'

  return 'audio/*,.m4a'
}

function Picker({
  accept,
  choose,
  onError,
  children,
}: {
  accept: string
  choose: (file: File, active: () => boolean) => Promise<void>
  onError: (err: unknown) => void
  children: ReactNode
}) {
  const input = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState(false)

  async function pick(file?: File) {
    if (!file || pending) return
    setPending(true)
    try {
      await choose(file, () => input.current !== null)
    } catch (err) {
      if (input.current) onError(err)
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <input
        type="file"
        hidden
        ref={input}
        accept={accept}
        onChange={(e) => {
          void pick(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <Button
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={() => input.current?.click()}
      >
        {pending ? t('Loading…') : children}
      </Button>
    </>
  )
}
export function OpenCut({ load }: { load: (item: Project) => void }) {
  return (
    <Picker
      accept=".zip,.json"
      choose={async (file, active) => {
        const project = await openProject(file)

        if (active()) load(project)
      }}
      onError={(err) =>
        toast.apiError(t('Could not open the project'), err, {
          fallback:
            err instanceof UnsupportedArtwork
              ? t('Check for updates')
              : t('Use a Motion project ZIP or JSON file.'),
        })
      }
    >
      {t('Project')} · ZIP / JSON
    </Picker>
  )
}
export function CutFiles({
  project,
  audio,
  change,
  ask,
  level,
  levels,
}: {
  project: Project
  audio: boolean
  change: (p: Project) => void
  ask: (kind: string, id?: string) => void
  levels: ReadonlyMap<string, number>
  level: (id: string, value: number) => void
}) {
  const { plan, files } = project
  const commit = useStableCallback((id: string, previous: Blob | undefined, next?: File) => {
    if (files.get(id) === previous) change({ ...project, files: bind(plan, files, id, next) })
  })
  const launch = plan.estilo === 'lancamento'
  const fixed = launch || plan.estilo === 'samba'
  const optional = launch || plan.estilo === 'encaixe'
  const names: Record<string, string> = {
    voz: t('Voice'),
    musica: t('Music'),
    efeito: t('Sound effects'),
  }
  const wanted = materials(plan).filter((a) => isSound(a) === audio)

  return (
    <div className="space-y-3">
      {wanted.map((a) => {
        const file = files.get(a.id)
        const placeholder = optional ? t('Optional') : t('Missing')

        async function attach(next: File, active: () => boolean) {
          const nextFiles = bind(plan, new Map(), a.id, next)

          // Decode before replacing the active source. A bad take leaves the last cut intact.
          const candidate = await prepareCut({ plan, files: nextFiles }, levels)

          candidate.dispose()
          if (active()) commit(a.id, file, next)
        }

        return (
          <div key={a.id} className="space-y-2 rounded-xl bg-surface-sheet p-3">
            <div className="flex items-center justify-between gap-2">
              <strong className="break-all font-semibold">
                {fixed && audio ? names[a.id] : a.id}
              </strong>
              <span className="text-xs text-secondary">
                {file ? `${file.type} · ${(file.size / 1048576).toFixed(2)} MB` : placeholder}
              </span>
            </div>
            {a.descricao && (
              <p className="break-words text-xs text-secondary" dir="auto">
                {a.descricao}
              </p>
            )}
            {a.modelo && <div className="break-all text-xs text-tertiary">{a.modelo}</div>}
            {audio && (!launch || file) && (
              <label className="flex items-center gap-3 text-xs">
                {t('Volume')} %
                <input
                  className={`${fieldClass} h-8 max-w-24`}
                  type="number"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(
                    ((fixed ? plan.faixas.find((c) => c.id === a.id)?.ganho : levels.get(a.id)) ??
                      1) * 100,
                  )}
                  onChange={(e) =>
                    level(a.id, Math.min(100, Math.max(0, Number(e.target.value))) / 100)
                  }
                />
              </label>
            )}
            <div className="flex flex-wrap items-center gap-1">
              <Picker
                choose={attach}
                onError={(err) => mediaFeedback(err, plan, a.id)}
                accept={accepted(a)}
              >
                {file ? t('Replace') : t('Add')}
              </Picker>
              {file && (
                <Button size="sm" variant="ghost" onClick={() => commit(a.id, file)}>
                  {t('Remove')}
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => ask(command(a.tipo), a.id)}>
                {t('Ask the Bot')}
              </Button>
            </div>
          </div>
        )
      })}
      <p className="text-xs text-secondary">
        {t('Edit the draft before sending. Generation may use credits.')}
      </p>
      <div className="flex flex-wrap gap-2">
        {!launch && audio && (
          <>
            <Button size="sm" variant="secondary" onClick={() => ask('voz')}>
              {t('Voice')}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => ask('trilha')}>
              {t('Music')}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => ask('efeito')}>
              {t('Sound effects')}
            </Button>
          </>
        )}
        {!launch && !audio && (
          <Button size="sm" variant="secondary" onClick={() => ask('filmar')}>
            {t('Video')} · fal.ai
          </Button>
        )}
      </div>
    </div>
  )
}
