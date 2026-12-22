import { BellOff } from 'lucide-react'
import { useEffect, useRef } from 'react'

import {
  SILENCED_BY_HAND,
  silenceEnd,
} from '../../../../../packages/notice-rule/src/notice-rule.ts'
import { Button } from '../../components/ui/button'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../../components/ui/menu'
import { t } from '../../i18n'
import { returnTime } from '../../views/inbox/snooze'
import { announce } from '../a11y/announce'
import { useClockPresentation } from '../clock-format/preference'

import { useActiveSilence, useNoticeSilence, useSetNoticeSilence } from './useNoticeSilence'

import type {
  SilenceChoice,
  SilencedUntil,
} from '../../../../../packages/notice-rule/src/notice-rule.ts'

const pausedUntil = (until: string) =>
  until === SILENCED_BY_HAND
    ? t('Paused until you turn alerts back on.')
    : t('Paused until {time}.', { time: returnTime(until) })

function Row({ saved }: { saved: SilencedUntil }) {
  const active = useActiveSilence(saved)
  const save = useSetNoticeSilence()
  const control = useRef<HTMLButtonElement>(null)
  const chosen = useRef(false)
  const { timeZone } = useClockPresentation()

  // The button pressed gives way to the other one, which takes its focus.
  useEffect(() => {
    if (!chosen.current) return
    chosen.current = false
    control.current?.focus()
  }, [active])

  const choose = (choice: SilenceChoice | 'off') => {
    if (save.isPending) return
    save.mutate(choice, {
      onSuccess: (next) => {
        chosen.current = true
        const until = next.supported ? next.silencedUntil : null

        announce(until ? pausedUntil(until) : t('Alerts are back on.'))
      },
    })
  }

  return (
    <div className="mb-6 flex items-center justify-between gap-4" data-notice-silence>
      <div className="min-w-0">
        <p className="text-[13px] text-main">{t('Do not disturb')}</p>
        {active && <p className="text-[12px] text-secondary">{pausedUntil(active)}</p>}
        <p className="text-[12px] text-tertiary">
          {t(
            'You still hear when a Bot needs your answer and about your account security. Nothing is erased.',
          )}
        </p>
      </div>
      {active ? (
        <Button
          ref={control}
          type="button"
          variant="secondary"
          size="sm"
          disabled={save.isPending}
          focusableWhenDisabled
          onClick={() => choose('off')}
        >
          {t('Resume alerts now')}
        </Button>
      ) : (
        <Menu>
          <MenuTrigger
            render={
              <Button
                ref={control}
                type="button"
                variant="secondary"
                size="sm"
                disabled={save.isPending}
                focusableWhenDisabled
              >
                <BellOff aria-hidden className="size-3.5" />
                {t('Pause alerts')}
              </Button>
            }
          />
          <MenuContent align="end">
            <MenuItem onClick={() => choose('one_hour')}>{t('1 hour')}</MenuItem>
            <MenuItem onClick={() => choose('two_hours')}>{t('2 hours')}</MenuItem>
            <MenuItem onClick={() => choose('morning')}>
              {t('Until {time}', { time: returnTime(silenceEnd('morning', new Date(), timeZone)) })}
            </MenuItem>
            <MenuSeparator />
            <MenuItem onClick={() => choose('manual')}>{t('Until I turn it off')}</MenuItem>
          </MenuContent>
        </Menu>
      )}
    </div>
  )
}

/** Do not disturb, with an end: the first line of Notices and focus, with or without Berga. */
export function NoticeSilenceRow() {
  const silence = useNoticeSilence()

  if (silence.isError)
    return (
      <div className="mb-6">
        <p className="text-[13px] text-main">{t('Do not disturb')}</p>
        <p className="text-[12px] text-tertiary">{t('Could not load this setting.')}</p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mt-1"
          onClick={() => void silence.refetch()}
        >
          {t('Try again')}
        </Button>
      </div>
    )

  return silence.data?.supported ? <Row saved={silence.data.silencedUntil} /> : null
}
