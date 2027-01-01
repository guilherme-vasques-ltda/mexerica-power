// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { IconButton } from '../components/ui/icon-button'
import { t } from '../i18n'
import { reportFrontendError } from '../lib/frontendErrorReporter'

import { DEFAULT_TEAM_ICON, TEAM_ICONS } from './teamIcons'

import type { TeamIconId } from './teamIcons'

/**
 * The eight discreet icons a team can pick in Team settings › General. Picking
 * one stores it as the team's image (`onPick` draws and uploads it), so it shows
 * on every device; uploading an image of one's own stays beside it.
 */
export function TeamIconPicker({
  onPick,
  disabled = false,
}: {
  onPick: (id: TeamIconId) => Promise<void>
  /** Something else is saving the team's image (the upload beside it). */
  disabled?: boolean
}) {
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
            disabled={disabled || busy !== null}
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
 * An image that fails to load falls back to the same person icon, never to the
 * initials. The person icon is drawn in `text-tertiary`, the token closest in
 * both themes to the fixed stroke the picked presets are rendered with
 * (`TEAM_ICON_STROKE`), so picking "Person" barely changes its shade.
 */
export function TeamBarIcon({ src, name }: { src?: string | null; name: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)

  if (src && src !== failedSrc) {
    return (
      <img
        data-public-media=""
        src={src}
        alt={name}
        referrerPolicy="no-referrer"
        width={20}
        height={20}
        draggable={false}
        className="h-5 w-5 flex-shrink-0 rounded-[5px] object-cover"
        onError={() => {
          reportFrontendError({
            source: 'resource_load',
            phase: 'avatar_image_error',
            message: 'Avatar image failed to load.',
          })
          setFailedSrc(src)
        }}
      />
    )
  }

  const { Icon } = DEFAULT_TEAM_ICON

  return <Icon aria-hidden className="h-5 w-5 flex-shrink-0 text-tertiary" strokeWidth={1.5} />
}
