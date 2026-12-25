import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import {
  ConsoleLink,
  Field,
  Fill,
  OidcNotConfigured,
  OidcValue,
  StepList,
  TextInput,
} from './shared'
import { TENCENT_STEPS } from './steps'
import { BindWizardShell } from './wizard-shell'

import type { TencentOidcInfo, TencentSite } from '../../types'

// The CAM console lives on a different host per partition: China on
// cloud.tencent.com, International on tencentcloud.com.
const TENCENT_CAM_HOST: Record<TencentSite, string> = {
  china: 'https://console.cloud.tencent.com/cam',
  international: 'https://console.tencentcloud.com/cam',
}

export function TencentBindWizard({
  step,
  oidc,
  site,
  onSiteChange,
  label,
  onLabelChange,
  roleArn,
  onRoleArnChange,
  providerId,
  onProviderIdChange,
}: {
  step: number
  oidc: TencentOidcInfo | null
  site: TencentSite
  onSiteChange: (v: TencentSite) => void
  label: string
  onLabelChange: (v: string) => void
  roleArn: string
  onRoleArnChange: (v: string) => void
  providerId: string
  onProviderIdChange: (v: string) => void
}) {
  return (
    <BindWizardShell step={step} titles={TENCENT_STEPS}>
      {(i) => (
        <>
          {i === 0 && (
            <div className="space-y-3">
              <Field
                label={t('Site')}
                hint={t(
                  'Tencent Cloud has two isolated partitions — pick the one the CAM account belongs to.',
                )}
              >
                <AppSelect
                  ariaLabel={t('Tencent Cloud site')}
                  value={site}
                  onValueChange={(value) => onSiteChange(value as TencentSite)}
                  options={[
                    { value: 'china', label: t('Tencent Cloud · China (cloud.tencent.com)') },
                    {
                      value: 'international',
                      label: t('Tencent Cloud · International (tencentcloud.com)'),
                    },
                  ]}
                />
              </Field>
              <StepList>
                <li>
                  <Fill
                    text={t('In the CAM console, open {link}')}
                    link={
                      <ConsoleLink href={`${TENCENT_CAM_HOST[site]}/idp`}>
                        Identity Providers → Role SSO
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
                    text={t("Public key (Tencent doesn't auto-fetch it): {value}")}
                    value={<OidcValue value={oidc?.jwks} />}
                  />
                </li>
                <li>
                  <Fill
                    text={t('Note the provider {name} — you enter it below')}
                    name={<span className="text-main">{t('name')}</span>}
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
                    text={t('In the CAM console, open {link}')}
                    link={<ConsoleLink href={`${TENCENT_CAM_HOST[site]}/role`}>Roles</ConsoleLink>}
                  />
                </li>
                <li>
                  <Fill
                    text={t('Create Role → {idp} → {type} → pick the provider you just added')}
                    idp={<span className="text-main">identity provider</span>}
                    type={<span className="text-main">OIDC</span>}
                  />
                </li>
                <li>
                  <Fill
                    text={t('Condition {aud} = {value} ({iss} is auto-filled)')}
                    aud={<span className="font-mono text-[11px]">oidc:aud</span>}
                    value={<OidcValue value={oidc?.audience} />}
                    iss={<span className="font-mono text-[11px]">oidc:iss</span>}
                  />
                </li>
                <li>
                  <Fill
                    text={t('Optional: add {sub} = {value} to lock it to this team')}
                    sub={<span className="font-mono text-[11px]">oidc:sub</span>}
                    value={<OidcValue value={oidc?.subject} />}
                  />
                </li>
                <li>
                  <Fill
                    text={t('Attach a policy covering TKE + CVM — {tke} + {cvm}, or {admin}')}
                    tke={<span className="font-mono text-[11px]">QcloudTKEFullAccess</span>}
                    cvm={<span className="font-mono text-[11px]">QcloudCVMReadOnlyAccess</span>}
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
              <div className="text-[11.5px] text-tertiary">
                {t(
                  'IAM only covers the control plane — the next step grants this role access inside your TKE clusters.',
                )}
              </div>
            </div>
          )}
          {i === 2 && (
            <div className="space-y-3">
              <div className="text-[11.5px] text-tertiary">
                {t(
                  'Only needed for TKE (Kubernetes) clusters — no clusters, or CVM only? Hit Next and skip this step. The authorization page lives inside each cluster, so there is no direct link.',
                )}
              </div>
              <StepList>
                <li>
                  <Fill
                    text={t('In the TKE console open each cluster → {page} → {tab}')}
                    page={<span className="text-main">Authorization Management</span>}
                    tab={<span className="text-main">ClusterRoleBinding</span>}
                  />
                </li>
                <li>
                  <Fill
                    text={t(
                      '{generator} → account type {type} → select the role you created in step 2',
                    )}
                    generator={<span className="text-main">RBAC policy generator</span>}
                    type={<span className="text-main">Service role</span>}
                  />
                </li>
                <li>
                  {t(
                    'Next — pick the RBAC permissions (read-only is enough for browsing) and apply',
                  )}
                </li>
                <li>{t('Repeat per cluster')}</li>
              </StepList>
              <div className="text-[11.5px] text-tertiary">
                {t(
                  'Skipping this? Clusters still bind, but their contents stay forbidden — Nuphos will show this same guidance when you open one.',
                )}
              </div>
            </div>
          )}
          {i === 3 && (
            <div className="space-y-3">
              <Field
                label={t('Label')}
                hint={t('A friendly name to identify this Tencent account.')}
              >
                <TextInput value={label} onChange={onLabelChange} placeholder="Acme Tencent" />
              </Field>
              <Field
                label={t('Role ARN')}
                hint={t('The ARN of the CAM role you created in step 2.')}
              >
                <TextInput
                  value={roleArn}
                  onChange={onRoleArnChange}
                  placeholder="qcs::cam::uin/123456789:roleName/Nuphos"
                />
              </Field>
              <Field
                label={t('OIDC Provider Name')}
                hint={t('The name of the CAM OIDC provider from step 1.')}
              >
                <TextInput value={providerId} onChange={onProviderIdChange} placeholder="nuphos" />
              </Field>
            </div>
          )}
        </>
      )}
    </BindWizardShell>
  )
}
