import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import {
  ConsoleLink,
  Field,
  Fill,
  OidcNotConfigured,
  OidcValue,
  StepList,
  StepNote,
  TextInput,
} from './shared'
import { ALIYUN_STEPS } from './steps'
import { BindWizardShell } from './wizard-shell'

import type { AliyunOidcInfo, AliyunSite } from '../../types'

// The RAM console lives on a different host per partition: China on aliyun.com,
// International on alibabacloud.com.
const ALIYUN_RAM_HOST: Record<AliyunSite, string> = {
  china: 'https://ram.console.aliyun.com',
  international: 'https://ram.console.alibabacloud.com',
}

export function AliyunBindWizard({
  step,
  oidc,
  site,
  onSiteChange,
  label,
  onLabelChange,
  roleArn,
  onRoleArnChange,
  oidcProviderArn,
  onOidcProviderArnChange,
}: {
  step: number
  oidc: AliyunOidcInfo | null
  site: AliyunSite
  onSiteChange: (v: AliyunSite) => void
  label: string
  onLabelChange: (v: string) => void
  roleArn: string
  onRoleArnChange: (v: string) => void
  oidcProviderArn: string
  onOidcProviderArnChange: (v: string) => void
}) {
  return (
    <BindWizardShell step={step} titles={ALIYUN_STEPS}>
      {(i) => (
        <>
          {i === 0 && (
            <div className="space-y-3">
              <Field
                label={t('Site')}
                hint={t(
                  'Alibaba Cloud has two isolated partitions — pick the one the RAM account belongs to.',
                )}
              >
                <AppSelect
                  ariaLabel={t('Alibaba Cloud site')}
                  value={site}
                  onValueChange={(value) => onSiteChange(value as AliyunSite)}
                  options={[
                    { value: 'china', label: t('Aliyun · China (aliyun.com)') },
                    {
                      value: 'international',
                      label: t('Alibaba Cloud · International (alibabacloud.com)'),
                    },
                  ]}
                />
              </Field>
              <StepList>
                <li>
                  <Fill
                    text={t('In the RAM console, open {link}')}
                    link={
                      <ConsoleLink href={`${ALIYUN_RAM_HOST[site]}/providers`}>
                        Identity Providers
                      </ConsoleLink>
                    }
                  />
                </li>
                <li>
                  <Fill
                    text={t('Create an {type} identity provider')}
                    type={<span className="text-main">OIDC</span>}
                  />
                </li>
                <li>
                  <Fill
                    text={t('Issuer URL: {value}')}
                    value={<OidcValue value={oidc?.issuer} />}
                  />
                </li>
                <li>
                  <Fill
                    text={t('Client ID: {value}')}
                    value={<OidcValue value={oidc?.audience} />}
                  />
                </li>
                <li>
                  <Fill
                    text={t("Create it, then copy the provider's {arn}")}
                    arn={<span className="text-main">ARN</span>}
                  />
                </li>
              </StepList>
              <OidcNotConfigured oidc={oidc} />
            </div>
          )}
          {i === 1 && (
            <div className="space-y-3">
              <StepList>
                <li>
                  <Fill
                    text={t('In the RAM console, open {link}')}
                    link={<ConsoleLink href={`${ALIYUN_RAM_HOST[site]}/roles`}>Roles</ConsoleLink>}
                  />
                </li>
                <li>
                  <Fill
                    text={t(
                      'Create Role → trusted entity {idp} → {type} → pick the provider you just added',
                    )}
                    idp={<span className="text-main">IdP</span>}
                    type={<span className="text-main">OIDC</span>}
                  />
                </li>
                <li>
                  <Fill
                    text={t('Add a condition on {sub} = {value} so only this team can assume it')}
                    sub={<span className="font-mono text-[11px]">oidc:sub</span>}
                    value={<OidcValue value={oidc?.subject} />}
                  />
                </li>
                <li>
                  <Fill
                    text={t('Attach a policy covering ACK + ECS — {ack} + {ecs}, or {admin}')}
                    ack={<span className="font-mono text-[11px]">AliyunCSFullAccess</span>}
                    ecs={<span className="font-mono text-[11px]">AliyunECSReadOnlyAccess</span>}
                    admin={<span className="font-mono text-[11px]">AdministratorAccess</span>}
                  />
                </li>
                <li>
                  <Fill
                    text={t('Create it, then open the role and copy its {arn}')}
                    arn={<span className="text-main">ARN</span>}
                  />
                </li>
              </StepList>
              <StepNote>
                <Fill
                  text={t(
                    'Keep the trust policy the console generates — its action is {action}, which is what RAM grants to an OIDC provider. {api} is the STS API Nuphos calls, not a trust-policy action; changing the action to it makes the bind fail.',
                  )}
                  action={<span className="font-mono">sts:AssumeRole</span>}
                  api={<span className="font-mono">AssumeRoleWithOIDC</span>}
                />
              </StepNote>
            </div>
          )}
          {i === 2 && (
            <div className="space-y-3">
              <Field
                label={t('Label')}
                hint={t('A friendly name to identify this Alibaba Cloud account.')}
              >
                <TextInput
                  value={label}
                  onChange={onLabelChange}
                  placeholder="Acme Alibaba Cloud"
                />
              </Field>
              <Field
                label={t('Role ARN')}
                hint={t('The ARN of the RAM role you created in step 2.')}
              >
                <TextInput
                  value={roleArn}
                  onChange={onRoleArnChange}
                  placeholder="acs:ram::123456789012345:role/NuphosConnector"
                />
              </Field>
              <Field
                label={t('OIDC Provider ARN')}
                hint={t('The ARN of the RAM OIDC provider from step 1.')}
              >
                <TextInput
                  value={oidcProviderArn}
                  onChange={onOidcProviderArnChange}
                  placeholder="acs:ram::123456789012345:oidc-provider/nuphos"
                />
              </Field>
            </div>
          )}
        </>
      )}
    </BindWizardShell>
  )
}
