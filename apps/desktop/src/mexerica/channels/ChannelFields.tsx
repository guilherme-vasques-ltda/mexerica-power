import { useId } from 'react'

import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { t } from '../../i18n'

import { channelAccess } from './channel'
import { ChannelMark } from './ChannelMark'

import type { GeneralAccess } from '../../api/agent-types'
import type { Ref } from 'react'

/** A new channel's name, after its #. */
export function ChannelNameField({
  ref,
  value,
  error,
  disabled,
  onChange,
}: {
  ref: Ref<HTMLInputElement>
  value: string
  error?: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  const id = useId()

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium text-main">
        {t('Name')}
      </label>
      <InputGroup className="flex h-9 items-center gap-2 rounded-lg border border-line-control px-2.5">
        <ChannelMark size={18} className="text-tertiary" />
        <InputGroupInput
          ref={ref}
          id={id}
          autoFocus
          aria-label={t('Group chat name')}
          maxLength={200}
          value={value}
          disabled={disabled}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') event.stopPropagation()
            if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault()
          }}
          className="text-[13px] text-main placeholder:text-tertiary"
        />
      </InputGroup>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-[12px] text-error">
          {error}
        </p>
      )}
    </div>
  )
}

const CHOICES: GeneralAccess[] = ['none', 'reply']

/** Who in the team sees a new channel. */
export function ChannelAccessField({
  value,
  disabled,
  onChange,
}: {
  value: GeneralAccess
  disabled: boolean
  onChange: (value: GeneralAccess) => void
}) {
  const name = useId()

  return (
    <fieldset disabled={disabled} className="m-0 flex min-w-0 flex-col border-0 p-0">
      <legend className="p-0 text-[13px] font-medium text-main">{t('Who can see it')}</legend>
      {CHOICES.map((choice) => {
        const { title, detail } = channelAccess(choice)

        return (
          <label
            key={choice}
            className="-mx-2 flex min-h-12 cursor-pointer items-center gap-3 rounded-lg px-2 py-1 hover:bg-state-hover"
          >
            <span className="min-w-0 flex-1 leading-snug">
              <span className="block text-[13px] text-main">{title}</span>
              <span className="block text-[12px] text-secondary">{detail}</span>
            </span>
            <input
              type="radio"
              name={name}
              checked={choice === value}
              onChange={() => onChange(choice)}
              className="size-4 shrink-0 cursor-pointer accent-[rgb(var(--color-action-primary))] outline-none focus-visible:ring-1 focus-visible:ring-line-focus focus-visible:ring-offset-2"
            />
          </label>
        )
      })}
    </fieldset>
  )
}
