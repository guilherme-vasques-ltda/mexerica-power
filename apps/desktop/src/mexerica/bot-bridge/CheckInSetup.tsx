// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n'

import { CopyButton } from './steps'

import type { ReactNode } from 'react'

export function ManualCheckIn({ service, message }: { service: string; message: string }) {
  return (
    <>
      <p>{t('Paste this in your chat with {service} to check in once.', { service })}</p>
      <CopyButton value={message} label={t('Copy manual check-in')} />
    </>
  )
}

export function CheckInSchedule({
  service,
  message,
  children,
}: {
  service: string
  message: string
  children?: ReactNode
}) {
  return (
    <section className="space-y-3 text-[13px] text-secondary">
      <h2 className="text-[16px] font-semibold text-main">{t('Schedule request')}</h2>
      <p>{t('After the first check-in, paste the schedule request in {service}.', { service })}</p>
      <p>{t('Recurring check-ins depend on {service}.', { service })}</p>
      {children}
      <CopyButton value={message} label={t('Copy schedule request')} />
    </section>
  )
}
