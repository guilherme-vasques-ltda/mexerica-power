// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The attachment consent dialog and the coverage card, with fictitious files:
// ?theme=light|dark and ?view=dialog|mixed|coverage.
import { createRoot } from 'react-dom/client'

import type { Coverage } from '../../src/mexerica/responses-attachments/contract'
import type { Offer } from '../../src/mexerica/responses-attachments/consent-flow'

const params = new URLSearchParams(location.search)

localStorage.setItem('nuphos.locale', params.get('locale') ?? 'pt-BR')
localStorage.setItem('atlas.theme', params.get('theme') ?? 'dark')

Object.assign(window, {
  api: {
    appGetAppIcon: () => Promise.resolve('padrao'),
    appSetAppIcon: () => Promise.resolve(),
    appSetNativeTheme: () => Promise.resolve(),
  },
})

const limits = { count: 4, bytes: 25_000_000, audioMs: 1_200_000 }
const offer: Offer = {
  limits,
  picked: [
    {
      path: '/ficticio/contrato-exemplo.pdf',
      file: {
        id: 'a',
        version: '1',
        name: 'contrato-exemplo.pdf',
        size: 2_400_000,
        kind: 'pdf',
        pageCount: 12,
      },
      range: { kind: 'pdf', firstPage: 1, lastPage: 12, pageCount: 12 },
    },
    {
      path: '/ficticio/reuniao-de-teste.wav',
      file: {
        id: 'b',
        version: '1',
        name: 'reuniao-de-teste.wav',
        size: 9_600_000,
        kind: 'audio',
        durationMs: 1_800_000,
      },
      range: { kind: 'audio', startMs: 0, endMs: 1_200_000, durationMs: 1_800_000 },
    },
  ],
  skipped:
    params.get('view') === 'mixed'
      ? [{ path: '/ficticio/planilha.xlsx', name: 'planilha.xlsx', issue: 'unsupported' }]
      : [],
}
const coverage: Coverage[] = [
  {
    id: 'a',
    submitted: { kind: 'pdf', firstPage: 1, lastPage: 12, pageCount: 12 },
    status: 'unknown',
    evidence: [{ kind: 'pdf', page: 3, excerpt: 'O prazo de entrega é de 30 dias.' }],
  },
  {
    id: 'b',
    submitted: { kind: 'audio', startMs: 0, endMs: 1_200_000, durationMs: 1_800_000 },
    status: 'partial',
    evidence: [],
  },
]
const names = { a: 'contrato-exemplo.pdf', b: 'reuniao-de-teste.wav' }

const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { AttachmentConsentDialog } =
  await import('../../src/mexerica/responses-attachments/AttachmentConsentDialog')
const { AttachmentCoverage } =
  await import('../../src/mexerica/responses-attachments/AttachmentCoverage')

await import('../../src/index.css')

const root = document.getElementById('root')
const noop = () => undefined

if (root)
  createRoot(root).render(
    <ThemeProvider>
      <main className="min-h-screen bg-appBg p-8 text-primary">
        {params.get('view') === 'coverage' ? (
          <div className="mx-auto max-w-[640px] rounded-[14px] surface-raised px-3 py-2.5">
            <AttachmentCoverage coverage={coverage} names={names} />
          </div>
        ) : (
          <AttachmentConsentDialog
            offer={offer}
            provider="OpenAI"
            model="Modelo de exemplo"
            onCancel={noop}
            onWithoutReading={noop}
            onConfirm={() => Promise.resolve()}
          />
        )}
      </main>
    </ThemeProvider>,
  )
