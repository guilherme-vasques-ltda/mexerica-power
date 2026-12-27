import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { CompareOffer } from './CompareOffer'
import { applyChanges, reviewChanges, reuse } from './revision'
import { SambaButton } from './SambaTemplate'

import type { Production, Project } from './production'
import type { Offer, WorkingCut } from './revision'

// Validate the same subset for preview and apply. A combination of individually
// valid edits may be incompatible with the current draft.
function proposal(current?: WorkingCut, chosen?: Parameters<typeof applyChanges>[1]) {
  if (!current || !chosen?.length) return
  try {
    const next = applyChanges(current, chosen)
    const preview = chosen.some((c) => c.id === 'media') ? undefined : { current, plan: next.plan }

    return { next, preview }
  } catch (err) {
    return { err }
  }
}

function reviewLabels() {
  const labels: Record<string, string> = {
    formato: t('Aspect ratio'),
    nome: t('Name'),
    local: t('Location'),
    quando: t('Date'),
    url: t('Website'),
    media: t('Media'),
    marca: t('Brand'),
    'marca:nome': t('Brand'),
    'marca:papel': t('Background'),
    'marca:tinta': t('Text'),
    'marca:destaque': t('Accent'),
    'marca:fonte': t('Brand'),
    objetivo: t('Project'),
    direcao: t('Direction'),
    publico: t('Plan'),
    acao: t('Plan'),
  }

  return labels
}

function selection(
  offer: Offer,
  checked: Map<string, boolean>,
  current?: WorkingCut,
  base?: Production,
) {
  const changes = current ? reviewChanges(current, offer, base) : null
  const chosen = changes?.filter((d) => checked.get(d.id) ?? d.suggested)
  const speech = current?.plan.ativos.some((a) => a.tipo === 'voz' && current.files.has(a.id))
  const checkVoice =
    speech &&
    chosen?.some(
      (c) => Boolean(c.title) || c.id === 'local' || c.id === 'quando' || c.id === 'marca:nome',
    )
  const label = current && !changes ? t('Replace') : t('Apply script')

  return { changes, chosen, checkVoice, label, selected: proposal(current, chosen) }
}

export function ReviewOffer({
  offer,
  current,
  base,
  example,
  accept,
  dismiss,
  busy,
  active,
  onCompare,
}: {
  offer: Offer
  current?: WorkingCut
  base?: Production
  example?: Project
  accept: (cut: WorkingCut, receipt?: string) => void
  dismiss: () => void
  busy: boolean
  active: boolean
  onCompare: (value: boolean) => void
}) {
  const [checked, set] = useState(new Map<string, boolean>())
  const { plan } = offer
  const labels = reviewLabels()
  const { changes, chosen, checkVoice, label, selected } = selection(offer, checked, current, base)

  function apply() {
    if (!chosen) return accept(reuse(plan, current ? undefined : example))
    if (!selected) return
    if ('err' in selected) {
      toast.apiError(t('Could not open the project'), selected.err, {
        fallback: t('Review changes'),
      })

      return
    }
    const names = chosen.map((c) => c.title ?? labels[c.id]).join(' · ')

    accept(selected.next, names)
  }

  return (
    <div className="max-h-[45%] shrink-0 space-y-2 overflow-y-auto rounded-xl bg-surface-sheet p-3 scrollbar-thin">
      {changes ? (
        <>
          <p className="text-xs font-semibold">
            {t('Review changes')} · {chosen?.length}/{changes.length}
          </p>
          <div className="max-h-36 space-y-2 overflow-y-auto px-1 py-1 scrollbar-thin">
            {changes
              .toSorted((a, b) => Number(b.suggested) - Number(a.suggested))
              .map((d) => (
                <label key={d.id} className="flex items-start gap-2">
                  <Checkbox
                    className="mt-0.5"
                    disabled={busy}
                    checked={checked.get(d.id) ?? d.suggested}
                    onCheckedChange={(v) => set(new Map(checked).set(d.id, v))}
                  />
                  <span className="min-w-0 break-words">
                    <strong className="font-medium">{d.title ?? labels[d.id]}</strong>
                    <span className="block">
                      <span
                        className={
                          (checked.get(d.id) ?? d.suggested)
                            ? 'text-secondary line-through'
                            : 'text-secondary'
                        }
                      >
                        {d.from}
                      </span>{' '}
                      → {d.to}
                    </span>
                  </span>
                </label>
              ))}
            {checkVoice && (
              <p className="text-xs text-secondary">
                {t('Review')} · {t('Voice')}
              </p>
            )}
          </div>
        </>
      ) : (
        <>
          <p className="text-xs font-medium text-secondary">
            {current && `${t('New project')} · `}
            {plan.cenas.length} · {t('Scenes')} · {plan.segundos} s · {plan.formato}
          </p>
          <p dir="auto" className="break-words">
            {plan.objetivo}
            {plan.evento && (
              <>
                <br />
                {plan.direcao}
                <br />
                {[plan.evento.local, plan.evento.quando, plan.evento.url].join(' · ')}
              </>
            )}
          </p>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        {plan.estilo === 'samba' && !changes ? (
          <SambaButton plan={plan} load={accept} disabled={busy} label={label} />
        ) : (
          <Button size="sm" disabled={busy || chosen?.length === 0} onClick={apply}>
            {label}
          </Button>
        )}
        {active && !busy && selected?.preview && (
          <CompareOffer {...selected.preview} onCompare={onCompare} />
        )}
        {current && (
          <Button size="sm" variant="ghost" onClick={dismiss}>
            {t('Keep editing')}
          </Button>
        )}
      </div>
    </div>
  )
}
