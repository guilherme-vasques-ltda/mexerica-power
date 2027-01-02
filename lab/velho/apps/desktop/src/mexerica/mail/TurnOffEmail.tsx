// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { mailClient } from './client'
import { mailError } from './errors'
import { keepMailState, mailKeys } from './queries'

import type { MailScope } from './client'

/** Turning the plugin off, with what is kept said before and in the confirmation. */
export function TurnOffEmail({ scope }: { scope: MailScope }) {
  const [asking, setAsking] = useState(false)
  const kept = t('Turning Email off keeps your accounts and drafts for when you turn it on again.')
  const turnOff = async () => {
    setAsking(false)
    try {
      keepMailState(scope, await mailClient(scope).deactivate())
      queryClient.removeQueries({ queryKey: mailKeys.lists(scope) })
    } catch (error) {
      mailError(t("Couldn't turn Email off"), error)
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <p className="max-w-prose text-secondary">{kept}</p>
      <Button variant="secondary" onClick={() => setAsking(true)}>
        {t('Turn off Email')}
      </Button>
      <ConfirmDialog
        open={asking}
        title={t('Turn off Email?')}
        description={kept}
        confirmLabel={t('Turn off Email')}
        onClose={() => setAsking(false)}
        onConfirm={turnOff}
      />
    </div>
  )
}
