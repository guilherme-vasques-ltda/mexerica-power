import { AWS_STEPS } from '../../lib/cloudBindSteps'

import { AwsWizardStepContent } from './aws-steps'
import { BindWizardShell } from './wizard-shell'

import type { AwsOidcInfo } from '../../types'

// AWS bind wizard — one console step per page. The sub condition entered in
// step 2 pins the role to this team; it is the security boundary that stops
// any other Nuphos team from assuming the role.

export function AwsBindWizard({
  step,
  oidc,
  roleArn,
  onRoleArnChange,
}: {
  step: number
  oidc: AwsOidcInfo | null
  roleArn: string
  onRoleArnChange: (v: string) => void
}) {
  return (
    <BindWizardShell step={step} titles={AWS_STEPS}>
      {(i) => (
        <AwsWizardStepContent
          step={i}
          oidc={oidc}
          roleArn={roleArn}
          onRoleArnChange={onRoleArnChange}
        />
      )}
    </BindWizardShell>
  )
}
