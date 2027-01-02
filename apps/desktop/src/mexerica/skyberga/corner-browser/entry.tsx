import '@fontsource-variable/nunito'
import '../../../index.css'
import './page.css'
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ThemeProvider } from '../../../hooks/ThemeProvider'
import { t } from '../../../i18n/index.ts'
import { CornerBrowserChrome } from './CornerBrowserChrome.tsx'
import type { CornerCopy } from './CornerBrowserChrome.tsx'
import type {
  CornerBrowserPage,
  CornerBrowserView,
} from '../../../../shared/mexerica/skyberga-corner.ts'

const copy: CornerCopy = {
  title: t('Corner browser'),
  working: t('Typing…'),
  paused: t('Paused'),
  needsYou: t('I need you'),
  manual: t('You are in control'),
  manualHint: t('I can only see the page when you give back control.'),
  loginHint: t('Sign in to your account on this site.'),
  loginAgain: t('This site asks you to sign in again whenever the browser closes.'),
  handoff: t('Take control to finish this step on the site.'),
  stopped: t('I stopped'),
  sending: t('Sending…'),
  unconfirmed: t('Not confirmed as sent'),
  done: t('Completed'),
  pause: t('Pause'),
  resume: t('Continue'),
  stop: t('Stop'),
  close: t('Close'),
  expand: t('Expand'),
  shrink: t('Collapse'),
  take: t('Take control'),
  login: t('Sign in to your account'),
  return: t('Give back control'),
  yes: t('Yes'),
  no: t('No'),
  copy: t('Copy'),
  openPage: t('Open page'),
}

export function CornerPage({ page }: { page: CornerBrowserPage }) {
  const [view, setView] = useState<CornerBrowserView | null>(null)
  const [focusWarning, setFocusWarning] = useState<string>()
  const shell = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let active = true
    let pushed = false
    const off = page.subscribe((next) => {
      pushed = true
      setView(next)
    })

    void page
      .current()
      .then((next) => {
        if (active && !pushed) setView(next)
      })
      .catch(() => undefined)

    return () => {
      active = false
      off()
    }
  }, [page])

  useEffect(() => {
    if (!shell.current) return
    const observer = new ResizeObserver(([entry]) => {
      const height = entry?.borderBoxSize[0]?.blockSize

      if (height) void page.resize(Math.ceil(height)).catch(() => undefined)
    })

    observer.observe(shell.current)

    return () => observer.disconnect()
  }, [page])

  return (
    <div ref={shell}>
      {view && (
        <CornerBrowserChrome
          view={view}
          copy={copy}
          focusWarning={focusWarning}
          onAction={(action) => {
            void page
              .action(action)
              .then((result) => {
                if (result === 'focus-required' && action.type === 'answer')
                  setFocusWarning(action.id)
              })
              .catch(() => undefined)
          }}
        />
      )}
    </div>
  )
}

const page = (window as Window & { skybergaCornerPage?: CornerBrowserPage }).skybergaCornerPage
const root = document.getElementById('root')

if (root && page)
  createRoot(root).render(
    <ThemeProvider isolated followAppAppearance>
      <CornerPage page={page} />
    </ThemeProvider>,
  )
