// The Skyberga bar in each state with made-up data, for screenshots:
// vite --config vite.skyberga-preview.config.mjs, then /bar.html?theme=dark&lang=en.
/* eslint-disable react-refresh/only-export-components -- a page of its own, with nothing to export */
import { createRoot } from 'react-dom/client'

import type { ReactNode } from 'react'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)
await import('@fontsource-variable/nunito')
await import('../../src/index.css')
await import('../../src/mexerica/skyberga/hud-window.css')
document.body.style.overflow = 'auto'
// The window of the bar is as tall as the bar. This page is not.
document.getElementById('root')!.style.cssText = 'display: block; height: auto'
const { OpeningPill } = await import('../../src/mexerica/skyberga/OpeningPill')
const { SkybergaBar } = await import('../../src/mexerica/skyberga/SkybergaBar')
const { SkybergaHudApp } = await import('../../src/mexerica/skyberga/SkybergaHudApp')
const { NO_ACTIVITY } = await import('../../src/mexerica/skyberga/bar-view')
const { savedBarView } = await import('../../src/mexerica/skyberga/bar-saved')
const { sky } = await import('../../src/mexerica/skyberga/copy')
const { COMES_BACK } = await import('../../src/mexerica/skyberga/live-view')
const { createMemoryBridge } = await import('../../src/mexerica/skyberga/memory-bridge')
const { createMemorySettingsBridge } = await import('../../src/mexerica/skyberga/memory-settings')
const { createMemoryLiveBridge } = await import('../../src/mexerica/skyberga/memory-live')
const { resolveSkybergaPreloadApi } = await import('../../src/mexerica/skyberga/preload-adapter')
const { skybergaFixtures: f, v14Fixtures } =
  await import('../../../../packages/skyberga/src/fixtures')

const { POINT_PROBLEMS } = await import('../../../../packages/skyberga/src/bar')

type Snapshot = NonNullable<Parameters<typeof savedBarView>[0]['snapshot']>
type Update = Partial<Omit<typeof NO_ACTIVITY, 'live'>>
const none = () => {}

function Screen({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-2 text-[13px] font-semibold text-main">{name}</p>
      <div className="relative flex min-h-[150px] items-start justify-center overflow-hidden rounded-xl bg-surface-sunken pt-2">
        {children}
      </div>
    </div>
  )
}

function Bar({
  of,
  small = false,
  onAir = false,
  back = null,
  thinking,
  recording,
  ...update
}: {
  of: unknown
  small?: boolean
  onAir?: boolean
  back?: string | null
  thinking?: boolean
  recording?: boolean
} & Update) {
  const now = { ...NO_ACTIVITY, ...update }
  const base = savedBarView({ snapshot: of as Snapshot, update: now, thinking, recording })
  const view = { ...base, back, detail: back ? null : base.detail }

  return (
    <SkybergaBar
      view={onAir ? { ...view, onAir: { mic: true, screen: true } } : view}
      small={small}
      open={false}
      resuming={false}
      onPause={none}
      onResume={none}
      onEnd={none}
      onOpen={none}
      onMove={none}
      input={{ draft: '', onDraftChange: none, onSend: none, onLeave: none }}
    />
  )
}

function Panel({ of, live, ...update }: { of: unknown; live?: object } & Update) {
  return (
    <SkybergaHudApp
      api={resolveSkybergaPreloadApi({
        mexericaSkyberga: {
          session: createMemoryBridge(of as Snapshot),
          settings: createMemorySettingsBridge({ enabled: true }),
          getCropPreviewSrc: async () => null,
          onFocusRequest: () => none,
          ...(live && {
            live: { ...createMemoryLiveBridge(live as never), openScreenSettings: none },
          }),
        },
      })}
      conversationId="demo"
      onSend={none}
      onClose={none}
      onOpenSettings={none}
      theme="inherit"
      bar={{ update: { ...NO_ACTIVITY, ...update }, onMove: none, onPoint: none, onProof: none }}
    />
  )
}

const paused = (pauseReason: string) => ({ ...f.paused_human, pauseReason })
const acting = (action: string) => ({ ...f.acting, action })
const { listening } = v14Fixtures.snapshots
const closeToTheCap = {
  ...listening,
  broadcast: {
    ...listening.broadcast,
    liveMs: 725_000,
    spentMicroUsd: 830_000,
    capMicroUsd: 1_000_000,
  },
}
const atTheCap = {
  ...closeToTheCap,
  broadcast: {
    ...v14Fixtures.snapshots.protected_app.broadcast,
    liveMs: 725_000,
    spentMicroUsd: 1_000_000,
    capMicroUsd: 1_000_000,
    pausedReason: 'cost_cap',
  },
}
const saved = {
  name: 'Recado da manhã',
  at: 2,
  total: 4,
  step: 'Escrever no campo Mensagem',
  state: 'running',
} as const
const ending = { id: crypto.randomUUID(), check: crypto.randomUUID() }
const message =
  'Oi, pessoal! Chego às 15h. Dá para reservar a sala 2? Obrigada! Levo também a planilha com os números do mês e a lista do que ainda falta decidir antes da reunião de sexta.'
const voices = [
  { state: 'sleeping', mic: 'open' },
  { state: 'listening', mic: 'open' },
  { state: 'understanding', mic: 'closed' },
  { state: 'speaking', mic: 'closed' },
  { state: 'mic-off', mic: 'closed', reason: 'missing' },
  { state: 'blocked', mic: 'closed', missing: 'microphone' },
] as const
const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(
  <div className="grid w-[1040px] grid-cols-2 gap-6 bg-appBg p-8">
    <Screen name="Opening">
      <OpeningPill onContentSize={none} />
    </Screen>
    <Screen name="Ready">
      <Bar of={f.idle} />
    </Screen>
    <Screen name="How to point, the first time">
      <div data-open>
        <Panel of={f.idle} point={{ problem: null, lesson: true }} />
      </div>
    </Screen>
    <Screen name="How to point, later">
      <Panel of={f.idle} />
    </Screen>
    <Screen name="Pointing">
      <Panel of={f.pointing} />
    </Screen>
    {POINT_PROBLEMS.map((problem) => (
      <Screen key={problem} name={`Pointing: ${problem}`}>
        <Panel of={f.idle} point={{ problem, lesson: false }} />
      </Screen>
    ))}
    <Screen name="Typing">
      <Bar of={acting('type_text')} step="Preenchendo o campo Cidade" />
    </Screen>
    <Screen name="Scrolling, goes on">
      <Bar of={acting('scroll')} hold />
    </Screen>
    <Screen name="Needs the person">
      <Bar of={f.idle} needs="O portal pediu a senha. Digite na página." />
    </Screen>
    <Screen name="Paused, Live comes back">
      <Bar of={paused('manual')} back={sky(COMES_BACK.both)} />
    </Screen>
    <Screen name="Pausing, waiting for Chrome">
      <Bar of={paused('manual')} halt="stopping" />
    </Screen>
    <Screen name="Chrome did not confirm">
      <Bar of={paused('manual')} halt="unconfirmed" />
    </Screen>
    <Screen name="Password field">
      <Bar of={f.secure_input} />
    </Screen>
    <Screen name="Paused, with what is left">
      <Bar
        of={paused('manual')}
        job={{
          over: false,
          goals: [
            { action: 'submit', outcome: 'uncertain' },
            { action: 'message', outcome: 'waiting' },
            { action: 'note', outcome: 'waiting' },
          ],
          yours: false,
        }}
      />
    </Screen>
    <Screen name="How the request ended">
      <Panel
        of={f.idle}
        job={{
          over: true,
          goals: [
            { action: 'submit', outcome: 'uncertain' },
            { action: 'message', outcome: 'sent' },
            { action: 'note', outcome: 'saved' },
          ],
          yours: false,
        }}
      />
    </Screen>
    <Screen name="Ended at a protected screen">
      <Panel
        of={f.idle}
        job={{ over: true, goals: [{ action: 'submit', outcome: 'skipped' }], yours: true }}
      />
    </Screen>
    <Screen name="Small and ready">
      <Bar of={f.idle} small />
    </Screen>
    <Screen name="Sending the microphone and the screen">
      <Bar of={acting('scroll')} onAir />
    </Screen>
    <Screen name="Listening">
      <Bar of={f.idle} recording />
    </Screen>
    <Screen name="Understanding">
      <Bar of={f.idle} thinking />
    </Screen>
    {voices.map((voice) => (
      <Screen key={voice.state} name={`Voice: ${voice.state}`}>
        <Bar of={f.idle} voice={voice} />
      </Screen>
    ))}
    <Screen name="Called while it works">
      <Bar of={acting('type_text')} step="Preenchendo o campo Cidade" voice={voices[1]} />
    </Screen>
    <Screen name="A saved request">
      <Bar of={f.idle} saved={saved} />
    </Screen>
    <Screen name="Stopped">
      <Bar of={f.stopped} />
    </Screen>
    <Screen name="Before it sends">
      <Panel
        of={f.idle}
        ending={{ ...ending, kind: 'send', what: 'message', to: 'Equipe', message }}
      />
    </Screen>
    <Screen name="Before it deletes">
      <Panel
        of={f.idle}
        ending={{ ...ending, kind: 'delete', what: 'file', to: 'Orçamento 2026.pdf' }}
      />
    </Screen>
    <div className="flex justify-center">
      <Panel of={f.awaiting_approval} />
    </div>
    <Screen name="Nobody answered">
      <Bar of={acting('scroll')} missed />
    </Screen>
    <Screen name="Nobody answered twice">
      <Bar of={paused('approvalExpired')} />
    </Screen>
    <div className="flex justify-center">
      <Panel of={f.idle} live={closeToTheCap} />
    </div>
    <div className="flex justify-center">
      <Panel of={{ ...f.error_409, error: 'approval_expired' }} missed />
    </div>
    <div className="flex justify-center">
      <Panel of={f.idle} live={atTheCap} />
    </div>
    <div className="flex justify-center" data-open>
      <Panel of={f.idle} />
    </div>
  </div>,
)
setTimeout(() => {
  for (const say of document.querySelectorAll<HTMLButtonElement>('[data-open] [aria-expanded]'))
    say.click()
}, 300)
