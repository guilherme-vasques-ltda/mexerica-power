import { ClockPlus, Ellipsis, LoaderCircle, X } from 'lucide-react'

import { IconButton } from '../../components/ui/icon-button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'
import { t } from '../../i18n'

import type { FollowUpCard } from '../../../shared/mexerica/mail-follow-ups'

export type FollowUpCardAction = 'open' | 'retry' | 'snooze' | 'dismiss'

export function FollowUpActions({
  deadlineId,
  title,
  state,
  pending,
  onChange,
}: {
  deadlineId: string
  title: string
  state: FollowUpCard['state']
  pending?: FollowUpCardAction
  onChange: (action: FollowUpCardAction) => void
}) {
  const busy = pending !== undefined
  const canSnooze = state !== 'scheduled' && state !== 'paused'
  const changing = pending === 'dismiss' || pending === 'snooze'

  return (
    <Menu>
      <MenuTrigger
        render={
          <IconButton
            label={t('More actions for {title}', { title })}
            aria-describedby={deadlineId}
            icon={
              changing ? (
                <LoaderCircle aria-hidden className="motion-safe:animate-spin" />
              ) : (
                <Ellipsis aria-hidden />
              )
            }
            disabled={busy}
            focusableWhenDisabled={changing}
            className="self-start data-[popup-open]:text-link motion-reduce:transition-none"
          />
        }
      />
      <MenuContent align="end" finalFocus>
        {canSnooze && (
          <MenuItem
            icon={<ClockPlus aria-hidden className="size-3.5" />}
            disabled={busy}
            onClick={() => onChange('snooze')}
          >
            {t('Snooze')} · {t('1 hour')}
          </MenuItem>
        )}
        <MenuItem
          icon={<X aria-hidden className="size-3.5" />}
          disabled={busy}
          onClick={() => onChange('dismiss')}
        >
          {t('Dismiss')}
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}
