import { t } from '../../i18n'
import { GCP_STEPS_CONSOLE } from '../../lib/cloudBindSteps'

import { GcpWizardStepContent } from './gcp-steps'
import { BindWizardHeader } from './wizard-shell'

// GCP bind wizard — one step per page, mirroring the AWS wizard. Each step
// shows the console clicks to perform.

export function GcpBindWizard(props: React.ComponentProps<typeof GcpWizardStepContent>) {
  const { step } = props

  return (
    <div>
      <p className="text-[12px] text-secondary mb-3">
        {t(
          'Firebase uses this Google Cloud project and service account. Firebase must already be enabled; connecting does not enable APIs or grant Firebase permissions.',
        )}
      </p>
      <BindWizardHeader
        step={step}
        titles={GCP_STEPS_CONSOLE}
        counter={t('Step {n} of {total} · Cloud Console', {
          n: step + 1,
          total: GCP_STEPS_CONSOLE.length,
        })}
      />
      <GcpWizardStepContent {...props} />
    </div>
  )
}
