// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Moon, Paperclip, Smartphone, Sun } from 'lucide-react'

import { EmptyState } from '../../components/EmptyState.tsx'
import { Button } from '../../components/ui/button.tsx'
import { AppSelect } from '../../components/ui/select.tsx'
import { t } from '../../i18n/index.ts'

import { errorText } from './errorText.ts'
import { SimulatorAnnotation } from './SimulatorAnnotation.tsx'
import { SimulatorPreview } from './SimulatorPreview.tsx'
import { isDeviceOn, useMobileSimulator } from './useMobileSimulator.ts'
import { useSimulatorAnnotation } from './useSimulatorAnnotation.ts'

import type { MobileSimulatorDevice } from '../../../shared/mexerica/mobile-simulator.ts'

function deviceLabel(device: MobileSimulatorDevice, started: Set<string>): string {
  return `${device.name} · ${isDeviceOn(device, started) ? t('On|device') : t('Off|device')}`
}

function deviceDetails(device: MobileSimulatorDevice): string {
  const platform = device.platform === 'ios' ? 'iPhone' : 'Android'

  return device.runtime ? `${platform} · ${device.runtime}` : platform
}

function Skeleton() {
  return (
    <section
      aria-label={t('Mobile simulator')}
      aria-busy="true"
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-auto p-4 text-main"
    >
      <div className="h-4 w-32 animate-pulse rounded-md bg-surface-muted" />
      <div className="h-9 w-full animate-pulse rounded-md bg-surface-muted" />
      <div className="mx-auto h-48 w-28 animate-pulse rounded-xl bg-surface-muted" />
      <span className="sr-only">{t('Loading…')}</span>
    </section>
  )
}

function DeviceActions({
  device,
  diagnosis,
  simulator,
  canAttach,
  onAttach,
}: {
  device: MobileSimulatorDevice
  diagnosis: 'ready' | 'unsupported-platform' | 'xcode-missing'
  simulator: ReturnType<typeof useMobileSimulator>
  canAttach: boolean
  onAttach?: () => void
}) {
  const { started, busy, appearance } = simulator
  const on = isDeviceOn(device, started)

  return (
    <div className="flex flex-wrap items-center gap-2">
      {!on && (device.platform === 'ios' || device.kind === 'avd') && (
        <Button
          type="button"
          size="sm"
          disabled={busy !== null}
          onClick={() => void simulator.boot(device)}
        >
          {t('Turn on|device')}
        </Button>
      )}
      {on && started.has(device.id) && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={busy !== null}
          onClick={() => void simulator.shutdown(device)}
        >
          {t('Turn off|device')}
        </Button>
      )}
      {device.platform === 'ios' && diagnosis === 'ready' && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={busy !== null}
          onClick={() => void simulator.openSimulator(device)}
        >
          {t('Open in Simulator')}
        </Button>
      )}
      {on && (
        <div className="flex flex-wrap items-center gap-1">
          <div className="flex items-center gap-1" role="group" aria-label={t('Appearance')}>
            <Button
              type="button"
              variant={appearance === 'light' ? 'secondary' : 'ghost'}
              size="sm"
              aria-pressed={appearance === 'light'}
              disabled={busy !== null}
              onClick={() => void simulator.changeAppearance(device, 'light')}
            >
              <Sun className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />
              {t('Light')}
            </Button>
            <Button
              type="button"
              variant={appearance === 'dark' ? 'secondary' : 'ghost'}
              size="sm"
              aria-pressed={appearance === 'dark'}
              disabled={busy !== null}
              onClick={() => void simulator.changeAppearance(device, 'dark')}
            >
              <Moon className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />
              {t('Dark')}
            </Button>
          </div>
          {onAttach && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!canAttach}
              onClick={onAttach}
            >
              <Paperclip className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />
              {t('Attach to chat')}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

export function MobileSimulatorPanel({
  teamId,
  ownerId,
  sessionId,
  visible = true,
}: {
  teamId: string
  ownerId: string
  sessionId?: string | null
  visible?: boolean
}) {
  const simulator = useMobileSimulator(teamId, ownerId, visible)
  const { loading, loadError, diagnosis, devices, selected, started } = simulator
  const { hasFrame, onFrame, annotation, start, save, cancel } = useSimulatorAnnotation({
    teamId,
    sessionId,
    selected,
  })

  if (loading) return <Skeleton />

  const iosProblem = diagnosis && diagnosis.ios !== 'ready' ? errorText(diagnosis.ios) : null
  const androidProblem =
    diagnosis && diagnosis.android !== 'ready' ? errorText(diagnosis.android) : null
  const bothMissing = !loadError && Boolean(iosProblem && androidProblem)

  return (
    <section
      aria-label={t('Mobile simulator')}
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-auto p-4 text-main"
    >
      {!bothMissing && <h2 className="text-sm font-semibold">{t('Mobile simulator')}</h2>}
      {loadError && (
        <div className="flex flex-col items-start gap-2">
          <p role="alert" className="text-[12.5px] text-status-danger">
            {errorText(loadError)}
          </p>
          <Button type="button" variant="secondary" size="sm" onClick={() => void simulator.load()}>
            {t('Try again')}
          </Button>
        </div>
      )}
      {bothMissing && (
        <EmptyState
          icon={Smartphone}
          title={t('Mobile simulator')}
          description={
            <div className="flex flex-col gap-2">
              <span>
                {t('See your iPhone or Android app next to the chat while the Bot edits the code.')}
              </span>
              <span role="status">{iosProblem}</span>
              <span role="status">{androidProblem}</span>
            </div>
          }
          primaryAction={{ label: t('Try again'), onClick: () => void simulator.load() }}
        />
      )}
      {!loadError && diagnosis && !(iosProblem && androidProblem) && (
        <>
          {iosProblem && diagnosis.ios === 'unsupported-platform' && (
            <p role="status" className="text-[12.5px] text-secondary">
              {iosProblem}
            </p>
          )}
          {iosProblem && diagnosis.ios !== 'unsupported-platform' && (
            <p role="alert" className="text-[12.5px] text-status-danger">
              {iosProblem}
            </p>
          )}
          {androidProblem && (
            <p role="alert" className="text-[12.5px] text-status-danger">
              {androidProblem}
            </p>
          )}
          {devices.length === 0 ? (
            <div className="flex flex-col items-start gap-2">
              <p role="status" className="text-[12.5px] text-secondary">
                {t('No simulator found. Create one in Xcode or Android Studio.')}
              </p>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void simulator.load()}
              >
                {t('Try again')}
              </Button>
            </div>
          ) : (
            <>
              <AppSelect
                ariaLabel={t('Mobile simulator')}
                value={simulator.selectedId}
                onValueChange={simulator.setSelectedId}
                options={devices.map((device) => ({
                  value: device.id,
                  label: deviceLabel(device, started),
                  description: deviceDetails(device),
                }))}
              />
              {selected && (
                <>
                  <DeviceActions
                    device={selected}
                    diagnosis={diagnosis.ios}
                    simulator={simulator}
                    canAttach={hasFrame}
                    onAttach={sessionId ? start : undefined}
                  />
                  {isDeviceOn(selected, started) && (
                    <SimulatorPreview
                      teamId={teamId}
                      device={selected}
                      enabled
                      visible={visible}
                      onError={simulator.showError}
                      onInput={(input) => simulator.sendInput(selected, input)}
                      onFrame={onFrame}
                    />
                  )}
                </>
              )}
            </>
          )}
        </>
      )}
      {annotation && (
        <SimulatorAnnotation
          imageUrl={annotation.url}
          fileName={annotation.fileName}
          naturalSize={annotation.naturalSize}
          onSave={save}
          onCancel={cancel}
        />
      )}
    </section>
  )
}
