// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { NAMES } from '@/lib/personal-credentials/exchange'
import { isMicrosoftProvider } from '@/lib/personal-credentials/microsoft'
import { linearEnabled } from '@/mexerica/linear/availability'

import type { PersonalCredentialProvider } from '@/models/personal-credentials'

type SetupScript = {
  /** Arguments after `$TEAM <id>`. */
  extraArgs?: string
  /** Shell to run after the script, e.g. sourcing the env file it wrote. */
  after?: string
  /** The script prints exports instead of writing a file. */
  sourced?: boolean
  note?: string
}

const SETUP_SCRIPTS: Record<string, SetupScript> = {
  linode: {},
  hetzner: {},
  cloudflare: {},
  tencent: { extraArgs: '[region]' },
  aliyun: { extraArgs: '[region]' },
  volcengine: { extraArgs: '[region]', after: 'source ~/.volc/credentials.env' },
  azure: { sourced: true },
  huawei: {
    extraArgs: '[region]',
    after: 'source ~/.huawei/credentials.env',
    note: 'call APIs with skills/huawei/scripts/hw-api.py (there is no Huawei CLI)',
  },
  asana: { after: 'source ~/.mexerica/skills/asana.env' },
  sentry: { after: 'source ~/.mexerica/skills/sentry.env' },
  posthog: { after: 'source ~/.mexerica/skills/posthog.env' },
  plaud: { after: 'source ~/.mexerica/skills/plaud.env' },
}

export function setupHint(skill: string, args: string, script: SetupScript = {}): string {
  const run = `bash skills/${skill}/scripts/setup-credentials.sh $TEAM ${args}`
  const command = script.sourced ? `source <(${run})` : run
  const steps = [script.after ? `${command} && ${script.after}` : command, script.note]

  return `Use the ${skill} skill: ${steps.filter(Boolean).join(', then ')}; see skills/${skill}/SKILL.md.`
}

/** The hint for an account vended by `<provider>-accounts/:id/credentials`, if its skill has a setup script. */
export function vendedAccountHint(provider: string, id: string): string | undefined {
  const script = SETUP_SCRIPTS[provider]

  if (!script) return undefined

  return setupHint(provider, [id, script.extraArgs].filter(Boolean).join(' '), script)
}

/** Listing details for a binding whose skill fetches `<collection>/:id/credentials`. */
export function vended<T>(provider: string, collection: string, labelOf: (item: T) => string) {
  return (item: T, id: string) => ({
    label: labelOf(item),
    credentialPath: `${collection}/${id}/credentials`,
    hint: vendedAccountHint(provider, id),
  })
}

function personalSetupHint(
  provider: PersonalCredentialProvider,
  options?: { agentRuntime?: string },
): string {
  if (provider === 'github') {
    return 'Use the github skill: raw personal tokens stay server-side; call POST /teams/$TEAM/personal-credentials/github/read (reads) or POST /teams/$TEAM/personal-credentials/github/write (issues/PRs/reviews); see skills/github/SKILL.md.'
  }
  if (provider === 'linear') {
    if (linearEnabled())
      return options?.agentRuntime === 'mexerica-engine'
        ? 'Raw personal tokens stay server-side.'
        : 'Use the native Linear tools: raw personal tokens stay server-side.'

    return 'Use the linear skill: raw personal tokens stay server-side; call POST /teams/$TEAM/personal-credentials/linear/graphql; see skills/linear/SKILL.md.'
  }

  if (isMicrosoftProvider(provider)) {
    return "Use the microsoft-365 skill. Name the connection when more than one account is connected, including in automations. Never substitute another account. Run tools with `MICROSOFT_CONNECTION_ID=<connectionId> bash skills/microsoft-365/scripts/composio.sh $TEAM <TOOL> '<arguments JSON>'`; see skills/microsoft-365/SKILL.md."
  }

  return `Use the google-workspace skill: raw OAuth tokens stay server-side; call POST /teams/$TEAM/personal-credentials/google/read (direct ${provider} reads), POST /teams/$TEAM/personal-credentials/gmail/send (direct Gmail send), or \`bash skills/google-workspace/scripts/composio.sh $TEAM <TOOL> '<arguments JSON>'\` (Mexerica Plugins); see skills/google-workspace/SKILL.md.`
}

/** How the agent lists and sets up one of the member's own Personal Credentials. */
export function personalCredentialDetails(
  c: {
    id: string
    provider: PersonalCredentialProvider
    login: string
  },
  options?: { agentRuntime?: string },
) {
  return {
    label: `${c.login} (your own ${NAMES[c.provider]})`,
    credentialPath: `personal-credentials/${c.provider}/token`,
    hint: `${personalSetupHint(c.provider, options)} This account's connectionId is ${c.id}: pass it when several accounts are connected, and ask which one when the request does not say.`,
  }
}
