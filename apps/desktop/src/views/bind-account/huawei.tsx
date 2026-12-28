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
import { HUAWEI_STEPS } from './steps'
import { BindWizardShell } from './wizard-shell'

import type { HuaweiOidcInfo } from '../../types'

const HUAWEI_CREATE_PROVIDER_URL = 'https://console.huaweicloud.com/iam5/#/idp/create?type=oidc'
const HUAWEI_CREATE_AGENCY_URL = 'https://console.huaweicloud.com/iam5/#/agencies/create'
const HUAWEI_MY_CREDENTIAL_URL = 'https://console.huaweicloud.com/iam/#/myCredential'

export function HuaweiBindWizard({
  step,
  oidc,
  label,
  onLabelChange,
  domainId,
  onDomainIdChange,
  idpId,
  onIdpIdChange,
  agencyName,
  onAgencyNameChange,
}: {
  step: number
  oidc: HuaweiOidcInfo | null
  label: string
  onLabelChange: (v: string) => void
  domainId: string
  onDomainIdChange: (v: string) => void
  idpId: string
  onIdpIdChange: (v: string) => void
  agencyName: string
  onAgencyNameChange: (v: string) => void
}) {
  return (
    <BindWizardShell step={step} titles={HUAWEI_STEPS}>
      {(i) => (
        <>
          {i === 0 && (
            <div className="space-y-3">
              <StepList>
                <li>
                  <Fill
                    text={t('In the Huawei Cloud console, open {link}')}
                    link={
                      <ConsoleLink href={HUAWEI_CREATE_PROVIDER_URL}>
                        Create Identity Provider
                      </ConsoleLink>
                    }
                  />
                </li>
                <li>
                  <Fill
                    text={t("Type {type}, and give it a name you'll recognize")}
                    type={<span className="text-main">OIDC</span>}
                  />
                </li>
                <li>
                  <Fill
                    text={t('Identity provider URL: {value}')}
                    value={<OidcValue value={oidc?.issuer} />}
                  />
                </li>
                <li>
                  <Fill
                    text={t('Audience: {value}')}
                    value={<OidcValue value={oidc?.audience} />}
                  />
                </li>
                <li>
                  {t(
                    "Save — Huawei Cloud fetches the signing keys from the identity provider URL itself, there's nothing to upload",
                  )}
                </li>
                <li>
                  <Fill
                    text={t(
                      "Note the provider's {name} (what you typed above — not the separate hex ID Huawei also shows), and your account ID from {link} — both go in the last step",
                    )}
                    name={<span className="text-main">{t('name')}</span>}
                    link={<ConsoleLink href={HUAWEI_MY_CREDENTIAL_URL}>My Credentials</ConsoleLink>}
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
                    text={t('In the Huawei Cloud console, open {link}')}
                    link={
                      <ConsoleLink href={HUAWEI_CREATE_AGENCY_URL}>Create Trust Agency</ConsoleLink>
                    }
                  />
                </li>
                <li>
                  <Fill
                    text={t(
                      'Agency Type: {agencyType}, Identity Provider Type: {idpType}, then pick the provider you created in step 1',
                    )}
                    agencyType={<span className="text-main">Identity Provider</span>}
                    idpType={<span className="text-main">OIDC</span>}
                  />
                </li>
                <li>
                  <Fill
                    text={t('Audience: {value}')}
                    value={<OidcValue value={oidc?.audience} />}
                  />
                </li>
                <li>
                  <Fill
                    text={t(
                      'Give it the permissions Nuphos should have (read-only is enough for browsing), scoped to {scope} — Nuphos requests an account-scoped credential, which a project-only agency cannot grant',
                    )}
                    scope={<span className="text-main">All resources</span>}
                  />
                </li>
                <li>
                  <Fill
                    text={t(
                      "Under {condition}, click {add} and add {claim} / {operator} equal to {subject}, alongside the {iss} condition already there — required, not optional: Nuphos's identity provider is shared across every customer, so without it anyone who registers the same audience could assume this agency too (Huawei's own form recommends this for a shared OIDC provider)",
                    )}
                    condition={<span className="text-main">Condition</span>}
                    add={<span className="text-main">Add</span>}
                    claim={<span className="font-mono text-[11px]">oidc:sub</span>}
                    operator={<span className="text-main">StringEquals</span>}
                    subject={<OidcValue value={oidc?.subject} />}
                    iss={<span className="font-mono text-[11px]">oidc:iss</span>}
                  />
                </li>
              </StepList>
              <div className="text-[11.5px] text-tertiary">
                {t(
                  'The trust agency you create is exactly what Nuphos can do in your account — note its name, it goes in the last step.',
                )}
              </div>
            </div>
          )}
          {i === 2 && (
            <div className="space-y-3">
              <Field
                label={t('Label')}
                hint={t('A friendly name to identify this Huawei Cloud account.')}
              >
                <TextInput value={label} onChange={onLabelChange} placeholder="Acme Huawei Cloud" />
              </Field>
              <Field
                label={t('Account ID')}
                hint={t("The 32-character account ID on the console's My Credentials page.")}
              >
                <TextInput
                  value={domainId}
                  onChange={onDomainIdChange}
                  placeholder="0a1b2c3d4e5f60718293a4b5c6d7e8f9"
                />
              </Field>
              <Field
                label={t('Identity provider name')}
                hint={t(
                  'The name you gave the provider in step 1 — not the separate hex ID Huawei also shows.',
                )}
              >
                <TextInput value={idpId} onChange={onIdpIdChange} placeholder="nuphos" />
              </Field>
              <Field
                label={t('Trust agency name')}
                hint={t('The name of the trust agency you assigned in step 2.')}
              >
                <TextInput
                  value={agencyName}
                  onChange={onAgencyNameChange}
                  placeholder="nuphos-readonly"
                />
              </Field>
            </div>
          )}
        </>
      )}
    </BindWizardShell>
  )
}
