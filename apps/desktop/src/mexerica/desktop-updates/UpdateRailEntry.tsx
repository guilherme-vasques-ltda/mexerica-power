import { useUpdaterState } from '../../components/useReadyUpdate'
import { requestSettingsSection } from '../settings-link/openSettings'
import { RailButton } from '../shell/RailButton'

import { updateRailStatus } from './updateRailStatus'

export function UpdateRailEntry() {
  const status = updateRailStatus(useUpdaterState())

  if (!status) return null
  const { label, Icon, ready, error } = status

  return (
    <RailButton
      data-desktop-update=""
      label={label}
      className={error ? '!text-status-danger' : ready ? '!text-action-primary' : undefined}
      icon={<Icon strokeWidth={1.8} aria-hidden />}
      onClick={() => requestSettingsSection('device.updates')}
    />
  )
}
