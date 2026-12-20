import clsx from 'clsx'
import { Loader2, RefreshCw, ShieldAlert } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { api } from '../../api'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { deliverWindowCapture } from './composerTarget'

import type { WindowCaptureSource } from './types'

type State =
  | { status: 'loading' }
  | { status: 'ready'; sources: WindowCaptureSource[] }
  | { status: 'permission' }
  | { status: 'empty' }
  | { status: 'error' }

export function WindowCapturePicker({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [capturing, setCapturing] = useState<string | null>(null)
  const [allowing, setAllowing] = useState(false)

  const load = useCallback(async () => {
    setCapturing(null)
    setState({ status: 'loading' })
    try {
      const result = await api.windowCaptureList()

      if (!result.ok) {
        setState({ status: result.reason === 'permission' ? 'permission' : 'error' })

        return
      }
      setState(
        result.sources.length === 0
          ? { status: 'empty' }
          : { status: 'ready', sources: result.sources },
      )
    } catch {
      setState({ status: 'error' })
    }
  }, [])

  useEffect(() => {
    if (!open) return
    void Promise.resolve().then(load)
  }, [open, load])

  async function pick(source: WindowCaptureSource) {
    if (capturing) return
    setCapturing(source.id)
    try {
      const result = await api.windowCaptureCapture(source.id)

      if (!result.ok) {
        if (result.reason === 'permission') setState({ status: 'permission' })
        else if (result.reason === 'failed') setState({ status: 'error' })
        else void load()

        return
      }
      await deliverWindowCapture({ bytes: result.bytes })
      onClose()
    } catch {
      setState({ status: 'error' })
    } finally {
      setCapturing(null)
    }
  }

  async function allow() {
    if (allowing) return
    setAllowing(true)
    try {
      await api.windowCaptureRequestPermission()
      await load()
    } catch {
      setState({ status: 'error' })
    } finally {
      setAllowing(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={t('Choose a window')} width={640}>
      <div className="px-5 pb-5">
        {state.status === 'loading' && (
          <p role="status" className="flex items-center gap-2 py-8 text-[13px] text-secondary">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            {t('Loading…')}
          </p>
        )}
        {state.status === 'empty' && (
          <p className="py-8 text-[13px] text-secondary">{t('No windows to capture')}</p>
        )}
        {state.status === 'permission' && (
          <div className="space-y-3 py-6">
            <p className="flex items-start gap-2 text-[13px] text-main">
              <ShieldAlert className="mt-0.5 size-4 flex-shrink-0 text-secondary" aria-hidden />
              {t('Screen recording is off. Allow it to capture a window.')}
            </p>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => void allow()} disabled={allowing}>
                {t('Allow screen recording')}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => void load()} disabled={allowing}>
                {t('Try again')}
              </Button>
            </div>
          </div>
        )}
        {state.status === 'error' && (
          <div className="space-y-3 py-6">
            <p className="text-[13px] text-main">{t('Could not list windows.')}</p>
            <Button size="sm" variant="secondary" onClick={() => void load()}>
              <RefreshCw className="size-3.5" aria-hidden />
              {t('Try again')}
            </Button>
          </div>
        )}
        {state.status === 'ready' && (
          <div className="grid max-h-[60vh] grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
            {state.sources.map((source) => (
              <button
                key={source.id}
                type="button"
                disabled={capturing !== null}
                onClick={() => void pick(source)}
                aria-label={source.name}
                title={source.name}
                className={clsx(
                  'flex min-w-0 flex-col gap-2 rounded-lg border border-line-control bg-surface-muted p-2 text-start transition-colors',
                  'hover:bg-state-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-line-focus',
                  capturing === source.id && 'opacity-60',
                )}
              >
                <span className="flex aspect-video w-full items-center justify-center overflow-hidden rounded-md bg-surface-sheet">
                  <img
                    src={source.thumbnail}
                    alt=""
                    aria-hidden
                    className="h-full w-full object-contain"
                  />
                </span>
                <span className="flex min-w-0 items-center gap-1.5">
                  {source.appIcon && (
                    <img src={source.appIcon} alt="" aria-hidden className="size-4 flex-shrink-0" />
                  )}
                  <span className="truncate text-[12.5px] font-medium text-main">
                    {source.name}
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </Modal>
  )
}
