import { paymentField } from '../payment-card/payment-field.ts'
import { automationOfferField } from '../trigger-editor/automationAction.ts'

import { toolRiskField } from './tool-risk.ts'

/** What an approval request says about its call, each read with care. */
export const approvalMarks = (
  call: { risk?: unknown; automation?: unknown; payment?: unknown } | undefined,
) => ({
  ...toolRiskField(call?.risk),
  ...automationOfferField(call?.automation),
  ...paymentField(call?.payment),
})
