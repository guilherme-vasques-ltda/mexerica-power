// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { trustedAvatarURL } from '../../lib/avatarUrl'
import { MexeriquinhaImage } from '../MexeriquinhaImage'
import { MEXERIQUINHA_BASE } from '../mexeriquinhas'

export function ExternalBotAvatar({ avatar, size }: { avatar?: string | null; size: number }) {
  const photo = trustedAvatarURL(avatar)
  const [failedPhoto, setFailedPhoto] = useState<string>()

  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-surface-sunken"
      style={{ width: size, height: size }}
    >
      {photo && photo !== failedPhoto ? (
        <img
          data-public-media=""
          src={photo}
          alt=""
          referrerPolicy="no-referrer"
          className="size-full rounded-full object-cover"
          onError={() => setFailedPhoto(photo)}
        />
      ) : (
        <MexeriquinhaImage
          art={MEXERIQUINHA_BASE}
          state="livre"
          size={size}
          className="size-full object-contain"
        />
      )}
    </span>
  )
}
