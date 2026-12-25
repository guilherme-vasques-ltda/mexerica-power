// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { AWS_STEPS, AZURE_STEPS, GCP_STEPS_CONSOLE } from '../../lib/cloudBindSteps'

import { ALIYUN_STEPS, HUAWEI_STEPS, TENCENT_STEPS, VOLC_STEPS } from './steps'

import type { Provider } from './constants'
import type { BindState } from './use-bind-state'
import type { Dispatch, SetStateAction } from 'react'

type Wizard = {
  step: number
  setStep: Dispatch<SetStateAction<number>>
  count: number
  /** Back on the first step closes the dialog; the other wizards hide it there. */
  firstCloses?: boolean
}

export function BindDialogFooter({
  st,
  valid,
  onSubmit,
  onCloseRequest,
}: {
  st: BindState
  valid: boolean
  onSubmit: () => void
  onCloseRequest: () => void
}) {
  const { provider, submitting } = st
  const wizards: Partial<Record<Provider, Wizard>> = {
    aws: { step: st.awsStep, setStep: st.setAwsStep, count: AWS_STEPS.length, firstCloses: true },
    gcp: {
      step: st.gcpStep,
      setStep: st.setGcpStep,
      count: GCP_STEPS_CONSOLE.length,
      firstCloses: true,
    },
    azure: {
      step: st.azureStep,
      setStep: st.setAzureStep,
      count: AZURE_STEPS.length,
      firstCloses: true,
    },
    volcengine: {
      step: st.volcengineStep,
      setStep: st.setVolcengineStep,
      count: VOLC_STEPS.length,
    },
    huawei: { step: st.huaweiStep, setStep: st.setHuaweiStep, count: HUAWEI_STEPS.length },
    aliyun: { step: st.aliyunStep, setStep: st.setAliyunStep, count: ALIYUN_STEPS.length },
    tencent: { step: st.tencentStep, setStep: st.setTencentStep, count: TENCENT_STEPS.length },
  }
  const wizard = wizards[provider]

  return (
    <div className="flex items-center justify-end gap-2 px-5 py-3 bg-surface-sunken/60">
      <div className="flex items-center gap-2">
        {wizard && (wizard.step > 0 || wizard.firstCloses) && (
          <button
            onClick={() => (wizard.step > 0 ? wizard.setStep((s) => s - 1) : onCloseRequest())}
            disabled={submitting}
            className="h-8 px-3 rounded-md text-[12.5px] text-secondary hover:text-main hover:bg-state-hover disabled:opacity-50"
          >
            {t('Back')}
          </button>
        )}
        {wizard && wizard.step < wizard.count - 1 ? (
          <Button size="sm" onClick={() => wizard.setStep((s) => s + 1)}>
            {t('Next')}
          </Button>
        ) : (
          <Button size="sm" onClick={onSubmit} disabled={!valid || submitting}>
            {submitting ? t('Binding…') : t('Bind')}
          </Button>
        )}
      </div>
    </div>
  )
}
