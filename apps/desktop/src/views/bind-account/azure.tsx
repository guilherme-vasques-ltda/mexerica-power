import { t } from '../../i18n'
import { AZURE_STEPS } from '../../lib/cloudBindSteps'

import { AzureWizardStepContent } from './azure-steps'
import { BindWizardShell } from './wizard-shell'

import type { AzureStepTitle } from '../../lib/cloudBindSteps'

// The titles double as step ids in azure-steps, so translate only for display.
const STEP_LABEL: Record<AzureStepTitle, string> = {
  'Register the app & federated credential': t('Register the app & federated credential'),
  'Assign a role on the subscription': t('Assign a role on the subscription'),
  'Bind the subscription': t('Bind the subscription'),
}

export function AzureBindWizard(props: React.ComponentProps<typeof AzureWizardStepContent>) {
  return (
    <BindWizardShell step={props.step} titles={AZURE_STEPS.map((title) => STEP_LABEL[title])}>
      {(i) => <AzureWizardStepContent {...props} step={i} />}
    </BindWizardShell>
  )
}
