import { AppSelect } from '../../components/ui/select.tsx'
import { Switch } from '../../components/ui/Switch.tsx'
import { t } from '../../i18n/index.ts'

import { GUEST_PRESETS } from '../../../shared/mexerica/guest-folders.ts'

import type { GuestPreset, GuestRights } from '../../../shared/mexerica/guest-folders.ts'

const presetOf = (rights: GuestRights) =>
  (Object.keys(GUEST_PRESETS) as GuestPreset[]).find((key) =>
    (['content', 'comment', 'request'] as const).every(
      (right) => GUEST_PRESETS[key][right] === rights[right],
    ),
  ) ?? 'custom'

/** A ready-made level and the three rights behind it. The file list comes with every invitation. */
export function GuestRightsFields({
  rights,
  onChange,
  disabled,
}: {
  rights: GuestRights
  onChange: (next: GuestRights) => void
  disabled?: boolean
}) {
  const preset = presetOf(rights)
  const options = [
    { value: 'view', label: t('View|guest') },
    { value: 'comment', label: t('Comment|guest') },
    { value: 'collaborate', label: t('Collaborate|guest') },
    ...(preset === 'custom' ? [{ value: 'custom', label: t('Custom|guest') }] : []),
  ]
  const switches = [
    { key: 'content', label: t('Read what changed in each file') },
    { key: 'comment', label: t('Send messages') },
    { key: 'request', label: t('Mark a message as a request for the Agent') },
  ] as const

  // A request is a kind of message, so it cannot stay on without them.
  function toggle(key: keyof GuestRights, on: boolean) {
    const next = { ...rights, [key]: on }

    if (key === 'request' && on) next.comment = true
    if (key === 'comment' && !on) next.request = false
    onChange(next)
  }

  return (
    <div className="flex flex-col gap-1.5">
      <AppSelect
        size="sm"
        ariaLabel={t('Access level')}
        className="max-w-52"
        value={preset}
        options={options}
        disabled={disabled}
        onValueChange={(value) => {
          if (Object.hasOwn(GUEST_PRESETS, value)) onChange(GUEST_PRESETS[value as GuestPreset])
        }}
      />
      {switches.map(({ key, label }) => (
        <div key={key} className="flex items-center justify-between gap-3">
          <span className="text-[12.5px] text-secondary">{label}</span>
          <Switch
            label={label}
            checked={rights[key]}
            disabled={disabled}
            onChange={(on) => toggle(key, on)}
          />
        </div>
      ))}
    </div>
  )
}
