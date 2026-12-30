import { t } from '../../i18n'
import { MexeriquinhaImage } from '../MexeriquinhaImage'

import type { ReactNode } from 'react'

/** A first-use suggestion in the empty transcript. It never becomes a stored user message. */
export function BergaWelcome({ children }: { children?: ReactNode }) {
  return (
    <div
      data-berga-welcome=""
      className="mx-auto flex max-w-sm flex-col items-center gap-2 px-4 pt-[12vh] text-center"
    >
      <MexeriquinhaImage
        art="berga"
        state="livre"
        blinkOnHover
        size={64}
        className="mb-1 size-16 object-contain"
      />
      <h2 className="text-[17px] font-semibold tracking-tight text-primary">
        {t('Hi, I’m Berga — your team’s CEO')}
      </h2>
      {children ?? (
        <>
          <p className="text-[13px] leading-5 text-secondary">
            {t(
              'Tell me what you do or what takes too much of your time. I’ll help right away and suggest specialist Bots — nothing is created or sent without your OK.',
            )}
          </p>
          <p className="mt-2 text-xs leading-5 text-tertiary">
            {t(
              'Try asking “Help me organize my day”, “Create my first Bot” or “How do I connect another computer?”.',
            )}
          </p>
        </>
      )}
    </div>
  )
}

export function BergaFace() {
  return (
    <MexeriquinhaImage art="berga" state="livre" size={22} className="size-[22px] object-contain" />
  )
}
