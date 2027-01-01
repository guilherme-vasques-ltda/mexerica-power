import { useEffect, useState } from 'react'

import { AgentProviderIcon } from '../../components/agent/panel/icons'
import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { setEngineUpdates, useEngineUpdates } from '../engine-updates/use-engine-updates'

import type { EngineUpdateErrorKind } from '../engine-updates/contract'

function failed(errorKind: EngineUpdateErrorKind): void {
  toast.error(
    t('Could not move to OpenCode 2'),
    errorKind === 'permission'
      ? t('OpenCode 1 is still on this computer. Your account cannot change the folder it is in.')
      : t('OpenCode 1 is still on this computer. Check the internet and try again.'),
    { action: { label: t('Try again'), onClick: () => void move() } },
  )
}

/** Runs to the end even when the screen it was asked from closes. */
async function move(): Promise<void> {
  try {
    const result = await window.api.mexericaOpenCodeMove()

    if (!result.ok) return failed(result.errorKind)
    toast.success(
      t('This computer now uses OpenCode 2'),
      t('Your old conversations come along the next time OpenCode opens.'),
    )
  } catch {
    failed('unknown')
  }
}

/** Looks at the programs here when a screen that may offer OpenCode 2 opens; nothing is changed. */
function useOpenCodeMove() {
  useEffect(() => {
    // A window without the bridge offers nothing.
    void window.api.mexericaEngineUpdatesScan?.().then(setEngineUpdates, () => undefined)
  }, [])

  return useEngineUpdates()
}

/** What the person agrees to before this computer changes from OpenCode 1 to 2. */
function MoveButton({ busy }: { busy: boolean }) {
  const [asking, setAsking] = useState(false)

  return (
    <>
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => setAsking(true)}>
        {busy ? t('Moving to OpenCode 2…') : t('Move to OpenCode 2')}
      </Button>
      <AppAlertDialog
        open={asking}
        title={t('Move to OpenCode 2?')}
        icon={<AgentProviderIcon provider="opencode" className="h-4 w-4" />}
        description={
          <ul className="list-disc space-y-1.5 ps-4">
            <li>{t('It also changes the OpenCode you use in the terminal of this computer.')}</li>
            <li>
              {t(
                'Your old conversations come along, only once. What you write in OpenCode 1 afterwards does not appear in 2.',
              )}
            </li>
            <li>
              {t('You can go back to OpenCode 1, but without the conversations created in 2.')}
            </li>
          </ul>
        }
        confirmLabel={t('Move to OpenCode 2')}
        cancelLabel={t('Not now')}
        onConfirm={() => void move()}
        onClose={() => setAsking(false)}
      />
    </>
  )
}

/** The button alone, for the notice of a project that only OpenCode 2 opens. */
export function MoveToOpenCode2Button() {
  const step = useOpenCodeMove().openCodeMove

  return step ? <MoveButton busy={step !== 'offered'} /> : null
}

/** Which OpenCode this computer uses, and the way to 2, in Settings › AI for Agents. */
export function OpenCode2Row() {
  const { engines, openCodeMove: step } = useOpenCodeMove()
  const version = engines.find((engine) => engine.provider === 'opencode')?.version ?? ''
  const done = !step && Number.parseInt(version, 10) >= 2

  if (!step && !done) return null

  return (
    <div className="mt-3 flex items-center justify-between gap-3">
      <div role="status">
        <p className="text-[13px] text-main">
          {done ? t('OpenCode {version}', { version }) : t('OpenCode 2 is available')}
        </p>
        <p className="text-[12px] text-secondary">
          {done && t('This computer already uses OpenCode 2.')}
          {step === 'waiting' && t('Waiting for the reply in progress to end.')}
          {(step === 'offered' || step === 'moving') &&
            t('This computer uses OpenCode {version}.', { version })}
        </p>
      </div>
      {step && <MoveButton busy={step !== 'offered'} />}
    </div>
  )
}
