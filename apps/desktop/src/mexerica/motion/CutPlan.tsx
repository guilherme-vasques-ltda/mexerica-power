import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ShotStrip } from './ShotStrip'
import { ScenePicker } from './ScenePicker'
import type { Cut } from './media/cut'
import type { Production } from './production'

export function CutPlan({
  plan,
  ask,
  cut,
  scene,
  select,
}: {
  plan: Production
  ask: (command: string) => void
  cut?: Cut
  scene: number
  select: (index: number) => void
}) {
  const evento = plan.evento
  const launch = plan.estilo === 'lancamento'
  const totals = new Map<string, number>()

  for (const a of plan.ativos)
    if (a.custo) totals.set(a.custo.unidade, (totals.get(a.custo.unidade) ?? 0) + a.custo.valor)

  return (
    <>
      <h3 className="break-words text-[15px] font-semibold">
        {evento ? 'Mexerica · ' + evento.nome : plan.objetivo}
      </h3>
      <p className="break-words text-secondary">
        {evento ? [evento.local, evento.quando, evento.url].join(' · ') : plan.direcao}
      </p>
      {cut && (
        <>
          <h4 className="break-words font-medium">
            {t('Shot board')} · {plan.cenas[scene].objetivo}
          </h4>
          <ScenePicker plan={plan} scene={scene} select={select} seek={() => {}} />
          <ShotStrip cut={cut} plan={plan} scene={scene} />
        </>
      )}
      <div className="space-y-1 rounded-xl bg-surface-sheet p-3">
        <h4 className="font-semibold">{t('Estimated cost')}</h4>
        {[...totals].map(([unit, sum]) => (
          <p key={unit}>
            {sum.toFixed(2)} {unit}
          </p>
        ))}
        {(!totals.size || plan.ativos.some((a) => !a.custo && a.modo === 'gerar')) && (
          <p>
            {launch ||
            plan.estilo === 'samba' ||
            plan.estilo === 'encaixe' ||
            plan.ativos.every((a) => a.modo === 'local')
              ? t('Local')
              : t('Price') + ' · ' + t('Unavailable')}
          </p>
        )}
      </div>
      <Button size="sm" variant="secondary" onClick={() => ask('producao')}>
        {t('Review')} · /producao
      </Button>
      {plan.cenas.map((s, i) => (
        <div key={s.id} className="space-y-1 break-words">
          <p className="font-medium">
            {i + 1}. {s.objetivo} · {s.inicio}–{s.fim} s
          </p>
          <p className="text-secondary">{launch ? s.texto : s.visual}</p>
          {s.prova && <p>{s.prova}</p>}
          {s.transicao && <p>{s.transicao}</p>}
          <p className="text-xs text-tertiary">{s.ativos.join(' · ')}</p>
        </div>
      ))}
    </>
  )
}
