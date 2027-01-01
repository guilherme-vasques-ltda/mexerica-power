// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Loader2 } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../i18n'
import { botAvatarBackgroundColor } from '../../lib/botAvatarBackgrounds'
import { MexeriquinhaImage } from '../../mexerica/MexeriquinhaImage'
import { MexeriquinhaPicker } from '../../mexerica/MexeriquinhaPicker'
import { mexeriquinhaArt } from '../../mexerica/mexeriquinhas'
import { Button } from '../ui/button'

import { AvatarBackgroundPicker } from './AvatarBackgroundPicker'

import type { BotAvatarBackground } from '../../lib/botAvatarBackgrounds'
import type { ReactNode } from 'react'

/** Shared name and face controls for creating and editing a Bot. */
export function BotIdentityFields({
  name,
  onNameChange,
  avatar,
  onAvatarChange,
  background,
  onBackgroundChange,
  photo,
  busy,
  disabled = false,
  submitLabel,
  identityLocked = false,
  children,
}: {
  name: string
  onNameChange: (name: string) => void
  /** The picked role id (or `base`); absent for a photo. */
  avatar?: string
  onAvatarChange: (avatar: string) => void
  /** The tint a character sits on; a photo has none. */
  background: BotAvatarBackground
  onBackgroundChange: (background: BotAvatarBackground) => void
  photo?: string
  busy: boolean
  disabled?: boolean
  submitLabel: string
  /** A partially created Bot keeps its identity while setup is retried. */
  identityLocked?: boolean
  children?: ReactNode
}) {
  const [preview, setPreview] = useState<string | null>(null)
  const shown = preview ?? (avatar && mexeriquinhaArt('', avatar))

  return (
    <>
      <div className="flex items-center gap-3">
        {shown ? (
          <span className="relative size-10 shrink-0">
            {/* Only a picked tint draws a disc behind the character. */}
            {background !== 'none' && (
              <span
                className="absolute inset-0 rounded-full"
                style={{ background: botAvatarBackgroundColor(background) }}
              />
            )}
            <MexeriquinhaImage
              art={shown}
              state="livre"
              blinkOnHover
              size={40}
              className="relative size-10 object-contain"
            />
          </span>
        ) : (
          <img src={photo} alt="" className="size-10 shrink-0 rounded-full object-cover" />
        )}
        <input
          aria-label={t('Bot name')}
          placeholder={t('Name|person')}
          autoFocus
          maxLength={120}
          value={name}
          disabled={busy || identityLocked}
          onChange={(event) => onNameChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') event.stopPropagation()
            if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault()
          }}
          className="min-w-0 flex-1 rounded-md border border-main bg-main px-3 py-2 text-[13px] text-main outline-none focus:border-line-focus"
        />
        <Button
          type="submit"
          variant="primary"
          size="sm"
          disabled={busy || disabled || !name.trim()}
        >
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {submitLabel}
        </Button>
      </div>
      {children}
      <fieldset disabled={busy || identityLocked} className="m-0 min-w-0 border-0 p-0">
        <MexeriquinhaPicker
          baseLabel={t('Original mascot')}
          listClassName="h-[clamp(136px,calc(80vh-460px),290px)]"
          value={avatar}
          onPick={onAvatarChange}
          onPreview={setPreview}
          // The name field takes focus first.
          autoFocus={false}
        />
        {avatar && (
          <div className="mt-3">
            <AvatarBackgroundPicker value={background} onChange={onBackgroundChange} />
          </div>
        )}
      </fieldset>
    </>
  )
}
