// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useSyncExternalStore } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { answerDraftChoice, hasDraftPrompt, subscribeDraftPrompt } from './draftPromptStore'

/** Host for the draft question; mounted once in the workspace. */
export function PromptLinkDraftPromptHost() {
  const open = useSyncExternalStore(subscribeDraftPrompt, hasDraftPrompt, () => false)

  if (!open) return null

  return (
    <Modal
      open
      onClose={() => answerDraftChoice('cancel')}
      title={t('This task already has a draft')}
      width={440}
    >
      <div className="space-y-4 p-5 text-sm">
        <p className="text-secondary">
          {t('Choose whether to open the link in a new task, replace the draft or cancel.')}
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={() => answerDraftChoice('cancel')}>
            {t('Cancel')}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => answerDraftChoice('new')}>
            {t('Open in a new task')}
          </Button>
          <Button variant="primary" size="sm" onClick={() => answerDraftChoice('replace')}>
            {t('Replace draft')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
