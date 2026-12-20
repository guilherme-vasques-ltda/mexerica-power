import { createRoot } from 'react-dom/client'

import '../../src/index.css'
import '../../src/mexerica/theme/classic.css'
import type { SavedRecord, Usage } from '../../src/mexerica/bot-data/records'

declare const __STORAGE_PREVIEW__: { rows: SavedRecord[]; databases: Usage[]; openId: string }

const params = new URLSearchParams(location.search)

document.documentElement.classList.toggle('light', !params.has('dark'))
document.documentElement.setAttribute('data-mexerica-style', 'classic')
localStorage.setItem('nuphos.locale', 'pt-BR')
const { StorageView } = await import('../../src/mexerica/bot-data/StorageView')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { StorageConsent } = await import('../../src/mexerica/bot-data/StorageActions')
const snapshot = params.has('real') ? __STORAGE_PREVIEW__ : null
const rows: SavedRecord[] =
  snapshot?.rows ??
  (
    [
      [
        'Revisão do catálogo',
        'Projetos',
        'Lima',
        3,
        'horas',
        'Planilha de horas',
        'Acompanhar o tempo dedicado a cada projeto.',
      ],
      [
        'Clube do livro',
        'Leituras',
        'Flora',
        24,
        'páginas',
        'Informado por você',
        'Acompanhar a leitura diária.',
      ],
      [
        'Tempo de resposta',
        'Atendimento',
        'Pingo',
        12,
        'min',
        'Resumo da fila',
        'Medir o tempo de espera.',
      ],
      [
        'Planejamento',
        'Projetos',
        'Lima',
        2,
        'horas',
        'Planilha de horas',
        'Acompanhar o tempo dedicado a cada projeto.',
      ],
      [
        'Oficina de desenho',
        'Projetos',
        'Lima',
        4,
        'horas',
        'Informado por você',
        'Acompanhar o tempo dedicado a cada projeto.',
      ],
      [
        'Estudos',
        'Leituras',
        'Flora',
        16,
        'páginas',
        'Informado por você',
        'Acompanhar a leitura diária.',
      ],
      [
        'Chamados resolvidos',
        'Atendimento',
        'Pingo',
        18,
        'casos',
        'Resumo da fila',
        'Acompanhar o atendimento diário.',
      ],
    ] as const
  ).map(([label, dataset, bot, value, unit, source, purpose], i) => ({
    label,
    dataset,
    bot,
    value,
    unit,
    source,
    purpose,
    id: String(i),
    date: '2026-12-14',
    updated: Date.parse('2026-12-15T14:30:00Z') - i * 4230000,
  }))
const databases =
  snapshot?.databases ??
  ['Projetos', 'Leituras', 'Atendimento'].map((name, i) => ({
    name,
    bot: rows[i].bot,
    id: String(i),
    dataset: name,
    main: [875000000, 19000000, 314000000][i],
    auxiliary: [4200000, 32000, 850000][i],
    reusable: [64000000, 128000, 8000000][i],
    measured: Date.parse('2026-12-15T15:00:00Z'),
    updated: rows[i].updated,
  }))
const files = [
  { id: 'f1', bot: 'Lima', name: 'Horas por projeto.csv', bytes: 84000, attachment: false },
  { id: 'f2', bot: 'Pingo', name: 'Resumo de atendimento.pdf', bytes: 315000, attachment: true },
]
const root = createRoot(document.getElementById('root')!)

function render() {
  root.render(
    <ToastProvider>
      <main className="h-screen bg-appBg p-2">
        <StorageView
          device="Este computador"
          databases={params.has('failure') ? null : params.has('empty') ? [] : databases}
          quota={
            params.has('failure') || params.has('empty')
              ? null
              : { bytes: 3200000000, limitBytes: 10000000000, freeBytes: 6800000000 }
          }
          files={params.has('failure') ? null : params.has('empty') ? [] : files}
          openDrive={() => alert('Abrir Drive · demonstração')}
          openFile={(id) => alert(files.find((f) => f.id === id)?.name)}
          openId={snapshot?.openId}
          records={(item) => rows.filter((row) => row.dataset === item.name)}
          preview={(item) => ({
            count: rows.filter((row) => row.dataset === item.name).length,
            confirm: () => {
              if (params.has('refuse')) throw new Error('Unavailable')
              for (let i = rows.length - 1; i >= 0; i--) {
                if (rows[i].dataset === item.name) rows.splice(i, 1)
              }
              render()
            },
          })}
        />
      </main>
    </ToastProvider>,
  )
}
if (params.has('consent'))
  root.render(
    <StorageConsent
      bot="Flora"
      purpose="Acompanhar a leitura diária"
      decide={(allow) => (allow ? render() : root.unmount())}
    />,
  )
else render()
