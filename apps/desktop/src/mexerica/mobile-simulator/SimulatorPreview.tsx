// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Input } from '@base-ui/react/input'
import { ArrowLeft, House, RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { containedBox, mapPoint } from '../../../shared/mexerica/mobile-simulator-geometry.ts'
import { Button } from '../../components/ui/button.tsx'
import { fieldClass } from '../../components/ui/input-group.tsx'
import { t } from '../../i18n/index.ts'

import { useLiveScreen } from './useLiveScreen.ts'

import type {
  MobileSimulatorDevice,
  MobileSimulatorErrorCode,
  MobileSimulatorInput,
  MobileSimulatorRotation,
} from '../../../shared/mexerica/mobile-simulator.ts'
import type { MouseEvent } from 'react'

const TEXT_ALLOWED = /^[A-Za-z0-9 .,@_-]{1,200}$/

function validText(value: string): boolean {
  return !value.startsWith('-') && TEXT_ALLOWED.test(value)
}

function AndroidControls({
  rotation,
  onRotation,
  onInput,
}: {
  rotation: MobileSimulatorRotation
  onRotation: (rotation: MobileSimulatorRotation) => void
  onInput: (input: MobileSimulatorInput) => Promise<boolean>
}) {
  const [text, setText] = useState('')
  const [invalid, setInvalid] = useState(false)

  async function sendText() {
    if (!validText(text)) {
      setInvalid(true)

      return
    }
    setInvalid(false)
    const ok = await onInput({ type: 'text', text })

    if (ok) setText('')
  }

  function rotate() {
    const next: MobileSimulatorRotation = rotation === 'portrait' ? 'landscape' : 'portrait'

    onRotation(next)
    void onInput({ type: 'rotate', rotation: next })
  }

  return (
    <div className="flex w-full max-w-72 flex-col gap-2">
      <div className="flex flex-wrap items-center justify-center gap-1">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => void onInput({ type: 'key', key: 'back' })}
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />
          {t('Back')}
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => void onInput({ type: 'key', key: 'home' })}
        >
          <House className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />
          {t('Home|device')}
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={rotate}>
          <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />
          {t('Rotate')}
        </Button>
      </div>
      <div className="flex items-center gap-1.5">
        <Input
          aria-label={t('Type text')}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? 'mobile-simulator-text-hint' : undefined}
          placeholder={t('Type text')}
          value={text}
          onInput={(event) => {
            setText(event.currentTarget.value)
            if (invalid) setInvalid(false)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              void sendText()
            }
          }}
          className={`${fieldClass} h-8 min-w-0 flex-1`}
        />
        <Button type="button" variant="secondary" size="sm" onClick={() => void sendText()}>
          {t('Send')}
        </Button>
      </div>
      {invalid && (
        <p id="mobile-simulator-text-hint" role="alert" className="text-[12px] text-status-danger">
          {t('Use letters, numbers, spaces and . , @ _ -')}
        </p>
      )}
    </div>
  )
}

export function SimulatorPreview({
  teamId,
  device,
  enabled,
  visible,
  onError,
  onInput,
  onFrame,
}: {
  teamId: string
  device: MobileSimulatorDevice
  enabled: boolean
  visible: boolean
  onError: (code: MobileSimulatorErrorCode) => void
  onInput: (input: MobileSimulatorInput) => Promise<boolean>
  onFrame?: (frame: Uint8Array<ArrayBuffer> | null) => void
}) {
  const { url, frame, loading, failed, paused, resume, retry } = useLiveScreen({
    teamId,
    deviceId: device.id,
    enabled,
    visible,
    onError,
  })
  const onFrameRef = useRef(onFrame)

  useEffect(() => {
    onFrameRef.current = onFrame
  })

  useEffect(() => {
    onFrameRef.current?.(frame)
  }, [frame])

  useEffect(() => () => onFrameRef.current?.(null), [])
  const [rotationState, setRotationState] = useState<{
    deviceId: string
    rotation: MobileSimulatorRotation
  }>({ deviceId: device.id, rotation: 'portrait' })
  const rotation = rotationState.deviceId === device.id ? rotationState.rotation : 'portrait'
  const setRotation = (next: MobileSimulatorRotation) =>
    setRotationState({ deviceId: device.id, rotation: next })

  function tap(event: MouseEvent<HTMLImageElement>) {
    if (device.platform !== 'android') return
    const image = event.currentTarget
    const rect = image.getBoundingClientRect()

    if (rect.width <= 0 || rect.height <= 0) return
    const width = image.naturalWidth > 0 ? image.naturalWidth : rect.width
    const height = image.naturalHeight > 0 ? image.naturalHeight : rect.height
    const landscapeImage = rotation === 'landscape' && width > height
    const deviceW = landscapeImage ? height : width
    const deviceH = landscapeImage ? width : height
    const box = containedBox(rect.width, rect.height, width, height)
    const x = event.clientX - rect.left - box.left
    const y = event.clientY - rect.top - box.top

    if (x < 0 || y < 0 || x > box.width || y > box.height) return

    try {
      const point = mapPoint(x, y, box.width, box.height, deviceW, deviceH, rotation)

      void onInput({ type: 'tap', x: point.x, y: point.y })
    } catch {
      // A click outside a laid-out screen has no place on the device.
    }
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col items-center gap-2">
      <div className="flex min-h-0 w-full max-w-72 flex-1 items-start justify-center">
        {loading && !url && (
          <div aria-busy="true" className="h-48 w-28 animate-pulse rounded-xl bg-surface-muted" />
        )}
        {url && (
          <img
            src={url}
            alt={t('Screen of {device}', { device: device.name })}
            onClick={device.platform === 'android' ? tap : undefined}
            className={`max-h-full w-full rounded-2xl border border-line-control object-contain${
              device.platform === 'android' ? ' cursor-pointer' : ''
            }`}
          />
        )}
      </div>
      {paused && (
        <div className="flex items-center gap-2">
          <span role="status" className="text-[12px] text-tertiary">
            {t('Paused')}
          </span>
          <Button type="button" variant="ghost" size="xs" onClick={resume}>
            {t('Resume')}
          </Button>
        </div>
      )}
      {failed && (
        <Button type="button" variant="secondary" size="sm" onClick={retry}>
          {t('Try again')}
        </Button>
      )}
      {device.platform === 'android' ? (
        <AndroidControls rotation={rotation} onRotation={setRotation} onInput={onInput} />
      ) : (
        <p role="status" className="text-[12px] text-tertiary">
          {t('To tap and type on the iPhone, use Open in Simulator.')}
        </p>
      )}
    </div>
  )
}
