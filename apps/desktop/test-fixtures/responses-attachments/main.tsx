// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createRoot } from 'react-dom/client'

import { frameTimes } from '../../shared/mexerica/video-attachments'
import { saveStyle } from '../../src/mexerica/theme/style'

import type { Offer } from '../../src/mexerica/responses-attachments/consent-flow'
import type { Coverage } from '../../src/mexerica/responses-attachments/contract'

const params = new URLSearchParams(location.search)

localStorage.setItem('nuphos.locale', params.get('locale') ?? 'pt-BR')
localStorage.setItem('atlas.theme', params.get('theme') ?? 'dark')
saveStyle(params.get('style') === 'classic' ? 'classic' : 'mexerica')

Object.assign(window, {
  api: {
    appGetAppIcon: () => Promise.resolve('padrao'),
    appSetAppIcon: () => Promise.resolve(),
    appSetNativeTheme: () => Promise.resolve(),
    mexericaLocalVideoAction: () => Promise.resolve('cancelled'),
  },
})

const view = params.get('view')
const limits = { count: 4, bytes: 25_000_000, audioMs: 1_200_000 }
const openai: Offer = {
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
    view === 'mixed'
      ? [{ path: '/ficticio/planilha.xlsx', name: 'planilha.xlsx', issue: 'unsupported' }]
      : [],
}
const [pdf] = openai.picked
const clip = { kind: 'video', mime: 'video/webm', size: 2_500_000, durationMs: 10_000 } as const
const mode = view === 'video-native' ? 'native' : view === 'video-omitted' ? 'omitted' : 'frames'
const review = {
  mode,
  durationMs: clip.durationMs,
  atMs: mode === 'frames' ? frameTimes(clip.durationMs) : [],
} as const
const video: Offer = {
  limits,
  picked: [
    {
      path: '/ficticio/gravacao.webm',
      file: { ...clip, id: 'v', name: 'gravacao.webm', version: 'v1' },
      range: clip,
    },
  ],
  skipped: [],
  video: { provider: mode === 'native' ? 'Google' : mode === 'frames' ? 'OpenAI' : null, review },
}
const original: Record<string, { offer: Offer; provider: string; model: string }> = {
  claude: {
    provider: 'Anthropic',
    model: 'Claude de exemplo',
    offer: {
      limits: { count: 1, bytes: 24_000_000, audioMs: 0, pages: 100 },
      picked: [pdf],
      skipped: [],
      destination: { provider: 'anthropic', model: 'claude-exemplo', payer: 'connected-account' },
    },
  },
  google: {
    provider: 'Google',
    model: 'Gemini de exemplo',
    offer: {
      limits: { count: 1, bytes: 14_000_000, audioMs: 0, pages: 1000 },
      picked: [pdf],
      skipped: [
        { path: '/ficticio/reuniao-de-teste.wav', name: 'reuniao-de-teste.wav', issue: 'pdf_only' },
      ],
      destination: { provider: 'google', model: 'gemini-exemplo', payer: 'connected-account' },
    },
  },
}
const shown = (view && original[view]) || {
  offer: view?.startsWith('video-') ? video : openai,
  provider: 'OpenAI',
  model: mode === 'native' ? 'Gemini de exemplo' : 'Modelo de exemplo',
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
const { VideoAttachmentDetails } = await import('../../src/mexerica/video-attachments/details')
const { LocalVideo } = await import('../../src/mexerica/video-attachments/history')

await import('../../src/index.css')

const root = document.getElementById('root')
const noop = () => {}

if (root)
  createRoot(root).render(
    <ThemeProvider>
      <main className="min-h-screen bg-appBg p-8 text-primary">
        {view === 'video-history' && (
          <div className="mx-auto max-w-[640px]">
            <LocalVideo
              scope={{ team: 'sample', conversation: 'sample', owner: 'sample' }}
              id="sample"
            />
          </div>
        )}
        {view === 'video-coverage' && (
          <div className="mx-auto max-w-[640px] rounded-[14px] surface-raised px-3 py-2.5">
            <VideoAttachmentDetails name="gravacao.webm" review={review} afterSend />
          </div>
        )}
        {view === 'coverage' && (
          <div className="mx-auto max-w-[640px] rounded-[14px] surface-raised px-3 py-2.5">
            <AttachmentCoverage coverage={coverage} names={names} />
          </div>
        )}
        {!['video-history', 'video-coverage', 'coverage'].includes(view ?? '') && (
          <AttachmentConsentDialog
            offer={shown.offer}
            provider={shown.provider}
            model={shown.model}
            onCancel={noop}
            onWithoutReading={noop}
            onConfirm={() => Promise.resolve()}
          />
        )}
      </main>
    </ThemeProvider>,
  )
