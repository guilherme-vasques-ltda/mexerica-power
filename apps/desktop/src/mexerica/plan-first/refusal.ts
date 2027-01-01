import { t } from '../../i18n/index.ts'

import type { PlanCopyRefusal } from './prepare.ts'

const REASONS: Record<PlanCopyRefusal, () => string> = {
  'no-project': () => t('Choose a project folder on this computer to see the plan first.'),
  'not-authorized': () => t('To see the plan first, allow Mexerica to copy this project.'),
  'no-git': () =>
    t('To see the plan first, the project needs to use Git and have a saved version.'),
  'no-copy': () => t('Mexerica could not copy the project, and the plan is only made in a copy.'),
}

export const planRefusal = (reason: PlanCopyRefusal) => REASONS[reason]()
