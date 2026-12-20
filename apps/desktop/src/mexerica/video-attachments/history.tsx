import { Film } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { windowApi } from '../responses-attachments/contract.ts'

import type { LocalVideoScope } from '../responses-attachments/contract.ts'

export function LocalVideo({ scope, id }: { scope: LocalVideoScope; id: string }) {
  const [removed, setRemoved] = useState(false)
  const [busy, setBusy] = useState(false)

  async function act(action: 'save' | 'remove') {
    setBusy(true)
    try {
      const status = await windowApi()?.mexericaLocalVideoAction?.(scope, id, action)

      if (status === 'failed') toast.error(t('Could not open this file.'))
      if (status === 'ok' && action === 'remove') setRemoved(true)
    } catch {
      toast.error(t('Could not open this file.'))
    } finally {
      setBusy(false)
    }
  }

  if (removed) return null

  return (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-[14px] surface-raised px-3 py-2.5">
      <div className="flex items-start gap-2">
        <Film aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-tertiary" />
        <div>
          <p className="text-[13px] font-medium text-main">{t('Video')}</p>
          <p className="text-[12px] text-tertiary">{t('The original stays on this device.')}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-1">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => void act('save')}
        >
          {t('Save a copy')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => void act('remove')}
        >
          {t('Remove')}
        </Button>
      </div>
    </div>
  )
}
