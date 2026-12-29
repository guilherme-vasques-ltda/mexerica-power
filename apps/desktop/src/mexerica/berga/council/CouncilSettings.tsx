import { Settings2 } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { Checkbox } from '../../../components/ui/checkbox'
import { t } from '../../../i18n'

import { useCouncilWrite } from './queries'

import type { CouncilScope } from '../../../../shared/mexerica/council'

export function CouncilSettings({ scope, enabled }: { scope: CouncilScope; enabled: boolean }) {
  const [open, setOpen] = useState(false)
  const [stopOpen, setStopOpen] = useState(false)
  const write = useCouncilWrite<{ enabled: boolean }>(scope)

  return (
    <>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label={t('Council settings')}
        title={t('Council settings')}
        onClick={() => {
          setStopOpen(false)
          setOpen(true)
        }}
      >
        <Settings2 aria-hidden className="size-4" />
      </Button>
      {open && (
        <Modal
          open
          title={t('Council settings')}
          onClose={write.isPending ? undefined : () => setOpen(false)}
          closeOnBackdrop={false}
          footer={
            <div className="flex flex-wrap justify-end gap-2 px-4 py-3">
              <Button
                size="sm"
                variant="ghost"
                disabled={write.isPending}
                onClick={() => setOpen(false)}
              >
                {t('Cancel')}
              </Button>
              <Button
                size="sm"
                disabled={write.isPending}
                onClick={() =>
                  write.mutate(
                    { action: 'setSettings', enabled: !enabled, stopOpen },
                    {
                      onSuccess: () => setOpen(false),
                    },
                  )
                }
              >
                {enabled ? t('Turn off Council') : t('Turn on Council')}
              </Button>
            </div>
          }
        >
          <div className="grid gap-4 p-4 text-[13px]">
            <p className="text-secondary">
              {enabled
                ? t('Turning off Council blocks new rounds and invitations.')
                : t('Council starts when you confirm an individual round.')}
            </p>
            {enabled && (
              <label className="flex items-center gap-2">
                <Checkbox checked={stopOpen} onCheckedChange={setStopOpen} />
                {t('Also stop open Council requests')}
              </label>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}
