// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type {
  SessionConfigOption,
  SessionConfigSelection,
  SessionConfigState,
} from '../../api/session-config-types'

export function chatSpeedMode(
  fast: SessionConfigOption | undefined,
  model: SessionConfigOption | undefined,
  queued: SessionConfigSelection[] | undefined,
  status: SessionConfigState['status'] | undefined,
  unavailable: boolean,
) {
  if (
    !fast ||
    unavailable ||
    (status !== 'ready' && status !== 'dormant' && status !== 'busy') ||
    queued?.some((selection) => selection.configId === model?.id) ||
    fast.description?.split(' — ')[1]?.trim()
  )
    return

  const options = fast.options.filter(({ value }) => ['off', 'on', 'ultrafast'].includes(value))

  if (
    !options.some(({ value }) => value === 'off') ||
    !options.some(({ value }) => value !== 'off')
  )
    return

  return {
    ...fast,
    options,
    currentValue: options.some(({ value }) => value === fast.currentValue) ? fast.currentValue : '',
  }
}
