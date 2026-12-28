import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useStableCallback } from '../../hooks/useStableCallback'
import { t } from '../../i18n'

import { openProject } from './media/project'
import { materials } from './production'
import { sambaPlan } from './samba'

import type { Production, Project } from './production'

// Optional private artwork. Resolve only the two known files at build time.
// The artwork stays outside Git. Selecting a template is what opens the ZIP.
const files = import.meta.glob<string>(
  ['./samba.local/SAMBA-Motion.zip', './samba.local/capa.jpg'],
  {
    query: '?url',
    import: 'default',
    eager: true,
  },
)
const archive = files['./samba.local/SAMBA-Motion.zip']
const cover = files['./samba.local/capa.jpg']

export function SambaButton({
  plan,
  load,
  label,
  disabled,
  secondary,
}: {
  plan: Production
  load: (project: Project) => void
  label: string
  disabled?: boolean
  secondary?: boolean
}) {
  const commit = useStableCallback(load)
  const active = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => () => active.current?.abort(), [])
  async function select() {
    if (active.current || !archive) return
    const controller = new AbortController()

    active.current = controller
    setBusy(true)
    try {
      const response = await fetch(archive, {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]),
      })

      if (!response.ok) throw new Error('Missing local media')
      const source = await openProject(new File([await response.blob()], 'SAMBA-Motion.zip'))

      if (source.plan.estilo !== 'samba' || materials(plan).some((a) => !source.files.has(a.id)))
        throw new Error('Incomplete template')
      if (!controller.signal.aborted) commit({ plan, files: source.files })
    } catch (err) {
      if (!controller.signal.aborted)
        toast.apiError(t('Could not open the project'), err, {
          fallback: t('Use a Motion project ZIP or JSON file.'),
        })
    } finally {
      active.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  if (!archive)
    return <span className="text-xs text-secondary">{t('Project')} · SAMBA-Motion.zip</span>

  return (
    <Button
      size="sm"
      variant={secondary ? 'secondary' : 'primary'}
      disabled={busy || disabled}
      onClick={() => void select()}
    >
      {busy ? t('Loading…') : label}
    </Button>
  )
}

export function SambaTemplate({ load }: { load: (project: Project) => void }) {
  if (!archive) return null

  return (
    <div className="mx-auto flex max-w-[420px] items-center gap-3 rounded-xl bg-surface-sheet p-2">
      {cover && <img src={cover} className="aspect-[9/16] w-[80px] flex-none rounded-lg" alt="" />}
      <div className="min-w-0 space-y-2">
        <h4 className="font-semibold">SAMBA</h4>
        <p className="text-secondary">9:16 · 30 s · 21 {t('Scenes')}</p>
        <p className="text-xs text-secondary">
          {t('Voice')} · {t('Music')} · {t('Sound effects')}
        </p>
        <SambaButton
          plan={sambaPlan()}
          load={load}
          secondary
          label={t('Use template') + ' · SAMBA'}
        />
      </div>
    </div>
  )
}
