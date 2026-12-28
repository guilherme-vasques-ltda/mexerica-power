import { useEffect, useRef } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { bookScript, shortBookScript } from './book'
import { displayFont } from './media/launchArt'
import { paintBook } from './art/book'
import { paintEdition } from './art/editions'
import { SambaTemplate } from './SambaTemplate'
import { LaunchCard } from './LaunchControls'
import { parseProduction } from './production'

import type { Production, Project } from './production'

function build(estilo: string, words: string[], numbers?: number[]) {
  const step = 6 / words.length

  return parseProduction({
    estilo,
    objetivo: words.join(' · '),
    direcao: '',
    formato: '9:16',
    segundos: 6,
    ativos: [{ id: 'motion', tipo: 'motion', modo: 'local' }],
    cenas: words.map((texto, i) => ({
      id: estilo === 'dados' ? ['pedido', 'pecas', 'aprovacao'][i] : `s${i + 1}`,
      inicio: i * step,
      fim: (i + 1) * step,
      objetivo: texto,
      valor: numbers?.[i],
      texto,
      ativos: ['motion'],
    })),
  })
}
const books = [parseProduction(shortBookScript()), parseProduction(bookScript())]
const options = [
  build('tipografia', ['UM PEDIDO', 'DUAS PEÇAS', 'TUDO APROVADO', 'MEXERICA']),
  build('loop', ['PULSO']),
  build('dados', ['pedido', 'peças', 'aprovação'], [1, 2, 1]),
]

function Cover({ p }: { p: Production }) {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (p.estilo === 'encaixe') {
      const draw = () => {
        if (canvas.current) paintBook(canvas.current, p, 0, p.cenas[0].fim * 0.55, new Map())
      }

      draw()
      void displayFont().then(draw, draw)

      return
    }
    if (canvas.current)
      paintEdition(
        canvas.current,
        p.estilo === 'dados' ? 4.6 : 1.05,
        p,
        p.estilo === 'dados' ? 2 : 0,
      )
  }, [p])

  return (
    <canvas
      ref={canvas}
      className="aspect-[9/16] w-full rounded-lg"
      width={270}
      height={480}
      aria-label={p.objetivo}
    />
  )
}
export function Editions({ load }: { load: (project: Project) => void }) {
  const labels = [t('Text'), t('Repeat'), t('Data')]

  return (
    <div className="space-y-2">
      <h3 className="text-[15px] font-semibold">{t('Templates')}</h3>
      <SambaTemplate load={load} />
      <LaunchCard load={load} />
      <div className="mx-auto flex max-w-[420px] items-center gap-3 rounded-xl bg-surface-sheet p-2">
        <div className="w-[80px] flex-none">
          <Cover p={books[0]} />
        </div>
        <div className="min-w-0 space-y-2">
          <h4 className="font-semibold">{books[0].marca?.nome}</h4>
          <p className="text-secondary">9:16 · 16:9</p>
          <div className="flex flex-wrap gap-2">
            {books.map((plan) => (
              <Button
                key={plan.segundos}
                variant="secondary"
                size="sm"
                onClick={() => load({ plan, files: new Map() })}
                aria-label={`${t('Use template')} · ${plan.segundos} s`}
              >
                {plan.segundos} s
              </Button>
            ))}
          </div>
        </div>
      </div>
      <div className="mx-auto grid max-w-[420px] grid-cols-3 gap-2">
        {options.map((p, i) => (
          <div className="flex min-w-0 flex-col gap-2" key={p.estilo}>
            <Cover p={p} />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => load({ plan: p, files: new Map() })}
            >
              {labels[i]}
            </Button>
          </div>
        ))}
      </div>
    </div>
  )
}
