// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../i18n'

import type { ReactNode } from 'react'

/** Left felt-illustration panel shown alongside the sign-in form on desktop widths. */
export function LoginAside({ lockup }: { lockup: ReactNode }) {
  return (
    <aside className="hidden min-h-0 overflow-y-auto lg:flex flex-col justify-between border-r border-line-control bg-surface-raised px-10 pb-10 pt-14">
      <div>{lockup}</div>
      <div className="my-auto flex flex-col items-start gap-6 py-6">
        <img
          src="/mexerica/login/ilustracao-entrada.png"
          alt=""
          className="max-h-[40vh] w-full max-w-[300px] self-center rounded-2xl object-contain"
        />
        <div className="space-y-2">
          <p className="text-[20px] font-semibold leading-snug text-primary">
            {t('Meet Berga and your team of Bots')}
          </p>
          <p className="text-[13.5px] leading-relaxed text-secondary">
            {t(
              'Berga coordinates specialized Bots for your daily routine — always asking before sending anything out.',
            )}
          </p>
        </div>
      </div>
      <p className="text-[12px] text-tertiary">
        {t('Sign in with the same account on other computers or your phone to stay in sync.')}
      </p>
    </aside>
  )
}
