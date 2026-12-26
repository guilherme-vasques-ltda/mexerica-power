import { useRef } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { limits, scriptFrom } from './script'

import type { MotionPlan } from './script'

export function EditFields({
  plan,
  revise,
  ask,
  draft,
  setDraft,
  readOnly,
}: {
  draft: MotionPlan
  setDraft: (next: MotionPlan) => void
  readOnly: boolean
  plan: MotionPlan
  revise: (p: MotionPlan) => void
  ask: () => void
}) {
  const labels = {
    marca: t('Brand'),
    titulo: t('Opening'),
    destaque: t('Highlight'),
    final: t('Closing'),
  }
  const valid = scriptFrom(draft)
  const changed = JSON.stringify(plan) !== JSON.stringify(draft)

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (!readOnly && valid && changed) revise(valid)
      }}
    >
      <fieldset disabled={readOnly} className="min-w-0 space-y-2">
        {(Object.keys(labels) as (keyof typeof limits)[]).map((key) => (
          <label key={key} className="flex items-center gap-3">
            <span className="w-28 shrink-0 text-xs text-secondary">{labels[key]}</span>
            <input
              className={fieldClass + ' h-8'}
              required
              maxLength={limits[key]}
              value={draft[key]}
              onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
            />
          </label>
        ))}
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-3">
            <span className="w-28 shrink-0 text-xs text-secondary">{t('Duration')} (s)</span>
            <input
              type="number"
              required
              min={4}
              max={30}
              className={fieldClass + ' h-8 max-w-16'}
              value={draft.segundos || ''}
              onChange={(e) => setDraft({ ...draft, segundos: Number(e.target.value) })}
            />
          </label>
          <Button
            type="button"
            className="ms-auto"
            size="sm"
            disabled={changed}
            variant="ghost"
            onClick={ask}
          >
            {t('Ask the Bot')}
          </Button>
          <Button variant="secondary" type="submit" size="sm" disabled={!valid || !changed}>
            {t('Apply')}
          </Button>
        </div>
      </fieldset>
    </form>
  )
}

export function ProjectFile({ load }: { load: (plan: MotionPlan) => void }) {
  const picker = useRef<HTMLInputElement>(null)

  async function open(file?: File) {
    if (!file) return
    try {
      if (file.size > 8192) throw new Error('Large script')
      const next = scriptFrom(JSON.parse(await file.text()))

      if (!next) throw new Error('Invalid script')
      if (picker.current) load(next)
    } catch (error) {
      toast.apiError(t('Could not load the media'), error)
    }
  }

  return (
    <>
      <input
        hidden
        ref={picker}
        type="file"
        accept=".json"
        onChange={(e) => {
          void open(e.currentTarget.files?.[0])
          e.currentTarget.value = ''
        }}
      />
      <Button size="sm" variant="secondary" onClick={() => picker.current?.click()}>
        {t('Import')} · JSON
      </Button>
    </>
  )
}
