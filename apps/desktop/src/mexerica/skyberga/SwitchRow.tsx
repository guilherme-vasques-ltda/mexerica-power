import { Switch } from '../../components/ui/Switch'
import { SettingsRow } from '../voice/SettingsCard'

/** A setting that is only on or off. */
export function SwitchRow({
  label,
  description,
  checked,
  off,
  onChange,
}: {
  label: string
  description?: string
  checked: boolean
  /** It cannot be changed now. */
  off: boolean
  onChange: (next: boolean) => void
}) {
  return (
    <SettingsRow
      label={label}
      description={description}
      muted={off}
      control={<Switch checked={checked} disabled={off} label={label} onChange={onChange} />}
    />
  )
}
