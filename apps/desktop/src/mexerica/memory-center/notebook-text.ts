import { t } from '../../i18n'

import type { NotebookInput } from './contract'

export function kindLabel(kind: NotebookInput['kind']) {
  return {
    note: t('Note'),
    decision: t('Decision'),
    summary: t('Summary'),
    deadline: t('Deadline'),
    responsibility: t('Responsibility'),
    pending: t('Pending item'),
  }[kind]
}

export function removalPrompt(purge: boolean) {
  return {
    title: purge ? t('Erase permanently') : t('Forget entry'),
    description: purge
      ? t('This entry will be erased permanently. You cannot undo this.')
      : t('You can restore this entry from Forgotten.'),
    confirmLabel: purge ? t('Erase permanently') : t('Forget'),
  }
}
