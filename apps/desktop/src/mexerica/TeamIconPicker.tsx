import { useState } from 'react'

import { Avatar } from '../components/Avatar'
import { IconButton } from '../components/ui/icon-button'
import { t } from '../i18n'

import { DEFAULT_TEAM_ICON, TEAM_ICONS } from './teamIcons'

import type { TeamIconId } from './teamIcons'

/**
 * The eight discreet icons a team can pick in Team settings › General. Picking
 * one stores it as the team's image (`onPick` draws and uploads it), so it shows
 * on every device; uploading an image of one's own stays beside it.
 */
export function TeamIconPicker({ onPick }: { onPick: (id: TeamIconId) => Promise<void> }) {
  const [busy, setBusy] = useState<TeamIconId | null>(null)

  async function pick(id: TeamIconId) {
    setBusy(id)
    try {
      await onPick(id)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div>
      <span className="mb-1.5 block text-[12.5px] font-medium text-secondary">{t('Icon')}</span>
      <div role="group" aria-label={t('Icon')} className="flex flex-wrap items-center gap-1">
        {TEAM_ICONS.map(({ id, label, Icon }) => (
          <IconButton
            key={id}
            type="button"
            size="lg"
            label={label()}
            icon={<Icon strokeWidth={1.5} />}
            disabled={busy !== null}
            aria-busy={busy === id}
            className="border border-line-control text-secondary"
            onClick={() => void pick(id)}
          />
        ))}
      </div>
    </div>
  )
}

/**
 * The team's icon in the top bar: its image at 20px when it has one, otherwise
 * the default person icon as a thin stroke, in place of the initials square.
 */
export function TeamBarIcon({ src, name }: { src?: string | null; name: string }) {
  if (src) return <Avatar src={src} name={name} size={20} className="rounded-[5px] !shadow-none" />

  const { Icon } = DEFAULT_TEAM_ICON

  return <Icon aria-hidden className="h-5 w-5 text-secondary" strokeWidth={1.5} />
}
