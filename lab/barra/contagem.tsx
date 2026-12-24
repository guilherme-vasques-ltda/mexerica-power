// Throwaway proof (MEP-1923): the bar of the Desktop, exactly as its own branch has it, showing the
// three seconds before something is sent. It talks only to the proof, on this machine.
/* eslint-disable react-refresh/only-export-components -- a page of its own, with nothing to export */
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'

localStorage.setItem('nuphos.locale', 'pt-BR')
localStorage.setItem('nuphos.theme', 'light')
document.documentElement.classList.add('light')
await import('@fontsource-variable/nunito')
await import('../../src/index.css')
await import('../../src/mexerica/skyberga/hud-window.css')
const { SkybergaBar } = await import('../../src/mexerica/skyberga/SkybergaBar')
const { barView, NO_ACTIVITY } = await import('../../src/mexerica/skyberga/bar-view')
const { Button } = await import('../../src/components/ui/button')
const { skybergaFixtures: fixtures } = await import('../../../../packages/skyberga/src/fixtures')

type Hold = { kind: string; count: number; what: string; to: string | null; endsAt: number }
type Snapshot = NonNullable<Parameters<typeof barView>[0]['snapshot']>
const post = (path: string, body: object = {}) =>
  fetch('/bar/' + path, { method: 'POST', body: JSON.stringify(body) }).catch(() => null)

function Notice({ hold }: { hold: Hold }) {
  const row = useRef<HTMLDivElement>(null)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 100)

    return () => clearInterval(timer)
  }, [])
  // The three seconds only start once this line is really on the screen.
  useEffect(() => {
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        const box = row.current?.getBoundingClientRect()

        if (document.visibilityState === 'visible' && box && box.width > 0 && box.height > 0)
          void post('shown', { endsAt: hold.endsAt })
      })
    })

    return () => cancelAnimationFrame(frame)
  }, [hold.endsAt])
  const left = Math.max(0, Math.ceil((hold.endsAt - now) / 1000))
  const what =
    hold.count > 1
      ? String(hold.count) + ' envios'
      : hold.what === 'form'
        ? 'o formulário'
        : hold.what === 'message'
          ? 'a mensagem'
          : 'isto'
  const to = hold.to ? ' para ' + hold.to : ''

  return (
    <div
      ref={row}
      data-bar-hold
      role="alert"
      className="flex items-center gap-2 border-t border-line-control px-2.5 py-1.5"
    >
      <p className="min-w-0 flex-1 break-words text-[13px] leading-[17px] text-main">
        {left > 0 ? 'Enviando ' + what + to + ' em ' + String(left) + ' s' : 'Enviando ' + what + to}
      </p>
      <Button size="sm" variant="secondary" onClick={() => void post('cancel')}>
        Cancelar
      </Button>
    </div>
  )
}

function App() {
  const [snapshot, setSnapshot] = useState<Snapshot>(fixtures.idle as Snapshot)
  const [hold, setHold] = useState<Hold | null>(null)

  useEffect(() => {
    const stream = new EventSource('/bar/stream')

    stream.addEventListener('hold', (event) => setHold(JSON.parse(event.data) as Hold | null))
    stream.addEventListener('session', (event) => setSnapshot(JSON.parse(event.data) as Snapshot))

    return () => stream.close()
  }, [])
  // Where each button is, for the pointer of the proof.
  useEffect(() => {
    const buttons = [...document.querySelectorAll('button')].map((button) => {
      const { x, y, width, height } = button.getBoundingClientRect()

      return { name: button.getAttribute('aria-label') ?? button.textContent, x, y, width, height }
    })

    void post('layout', { buttons })
  })
  let view

  try {
    view = barView({ snapshot, update: NO_ACTIVITY })
  } catch (error) {
    void post('error', { message: String(error) })
    view = barView({ snapshot: fixtures.idle as Snapshot, update: NO_ACTIVITY })
  }

  return (
    <div className="flex justify-center">
      <SkybergaBar
        view={view}
        small={false}
        open={hold !== null}
        frame={NO_ACTIVITY}
        resuming={false}
        onPause={() => void post('pause')}
        onResume={() => void post('resume')}
        onEnd={() => {}}
        onOpen={() => {}}
        onMove={() => {}}
      >
        {hold && <Notice hold={hold} />}
      </SkybergaBar>
    </div>
  )
}

const root = document.getElementById('root')

if (!root) throw new Error('Missing mount point')
createRoot(root).render(<App />)
