import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { t } from '../../i18n'

import { SambaButton } from './SambaTemplate'
import { applyChanges, reviewChanges, reuse } from './revision'

import type { Production, Project } from './production'
import type { Offer, WorkingCut } from './revision'

export function ReviewOffer({
  offer,
  current,
  base,
  example,
  accept,
  dismiss,
  busy,
}: {
  offer: Offer
  current?: WorkingCut
  base?: Production
  example?: Project
  accept: (cut: WorkingCut, receipt?: string) => void
  dismiss: () => void
  busy: boolean
}) {
  const [checked, set] = useState(new Map<string, boolean>())
  const { plan } = offer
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
  const changes = current ? reviewChanges(current, offer, base) : null
  const chosen = changes?.filter((d) => checked.get(d.id) ?? d.suggested)
  const speech = current?.plan.ativos.some((a) => a.tipo === 'voz' && current.files.has(a.id))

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
            {speech &&
              chosen?.some(
                (c) =>
                  Boolean(c.title) ||
                  c.id === 'local' ||
                  c.id === 'quando' ||
                  c.id === 'marca:nome',
              ) && (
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
          <SambaButton
            plan={plan}
            load={accept}
            disabled={busy}
            label={current ? t('Replace') : t('Apply script')}
          />
        ) : (
          <Button
            size="sm"
            disabled={busy || chosen?.length === 0}
            onClick={() => {
              if (chosen && current) {
                const names = chosen.map((c) => c.title ?? labels[c.id]).join(' · ')

                accept(applyChanges(current, chosen), names)
              } else accept(reuse(plan, current ? undefined : example))
            }}
          >
            {current && !changes ? t('Replace') : t('Apply script')}
          </Button>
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
