// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { bool } from './env'

export const automationDraftEnabled = () => bool('MEXERICA_AUTOMATION_DRAFT', true)
