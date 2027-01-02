// What the reader of web/routes.mjs is told by hand.

/** The stand-ins of vite.web.config.mjs, so what the page does not build is not read. */
export const SWAPS = [
  ['electron/auth/config', 'auth-config.ts'],
  ['electron/api-endpoint', 'api-endpoint.ts'],
  ['electron/fileTransfer/fetch-stored', 'fetch-stored.ts'],
  ['electron/main/account-leave', 'account-leave.ts'],
  ['electron/mexerica/app-channels', 'app-channels.ts'],
]

/**
 * Areas whose addresses the code puts together piece by piece, which the reader cannot follow:
 * every route under these is passed on. `routes.mjs --check` fails for one the code no longer names.
 */
export const FAMILIES = [
  '/agent/bots',
  '/agent/conversations/:/comparisons',
  '/agent/mexerica-bot-packages',
  '/agent/mexerica-bot-packs',
  '/agent/mexerica-device-apps',
  '/agent/mexerica-transcription',
  '/agent/teams/:/drive',
  '/agent/teams/:/mexerica-storage',
  '/agent/teams/:/shared-projects',
  '/mexerica-mail/v1',
  '/mexerica-voice',
  '/mexerica-whatsapp',
  '/teams/:/agent-exchanges',
  '/teams/:/agent-reminders',
  '/teams/:/asana-accounts',
  '/teams/:/berga',
  '/teams/:/boards',
  '/teams/:/box-accounts',
  '/teams/:/calendly',
  '/teams/:/connection-names',
  '/teams/:/dashboards',
  '/teams/:/default-model',
  '/teams/:/discord',
  '/teams/:/google-calendar',
  '/teams/:/grafana-instances',
  '/teams/:/instabox-accounts',
  '/teams/:/jira-sites',
  '/teams/:/linear',
  '/teams/:/mexerica-home',
  '/teams/:/mexerica-project-deliverables',
  '/teams/:/mexerica-projects',
  '/teams/:/mexerica-saved-answers',
  '/teams/:/mexerica-shared-tasks',
  '/teams/:/mexerica-skill-links',
  '/teams/:/mexerica-skill-packs',
  '/teams/:/mexerica-skill-trial',
  '/teams/:/official-mcp',
  '/teams/:/otto',
  '/teams/:/personal-inbox',
  '/teams/:/personal-notes',
  '/teams/:/personal-people',
  '/teams/:/sentry-accounts',
  '/teams/:/skills',
  '/teams/:/skyberga',
  '/teams/:/todoist',
]

/**
 * Never passed on, whatever the code asks, by the reason. The rule: what makes access that
 * outlives the web session, or what the page cannot use today, stays closed. Connecting an AI on a
 * computer is the exception: the API asks for a new confirmation after a computer's first one.
 */
export const REFUSED = {
  'The operator’s area, which the page does not have': [/ \/admin\//u],
  'Makes a credential or another way in: command line tokens, adding a device, the app sign-in': [
    / \/auth\/(?:cli-tokens|device|devices|native|google)(?:\/|$)/u,
    / \/agent\/devices\/join-tokens$/u,
    / \/(?:mexerica\/)?oauth\//u,
    /\/vault-tokens?$/u,
  ],
  'Asked by the iPhone app for itself: signing it up and answering its calls': [
    /^POST \/agent\/mexerica-device-apps\/installations$/u,
    / \/agent\/mexerica-device-apps\/installations\/:[^/]+\/(?:next|results\/:[^/]+)$/u,
  ],
  'Signing in, which the page’s server does itself so that no token reaches the page': [
    / \/auth\/(?:email|password|social)\//u,
    / \/auth\/mfa\/verify/u,
  ],
  'Adding a passkey needs the local return of the Desktop app': [
    /^POST \/auth\/mfa\/(?:passkeys(?:\/options)?|passkey-options)$/u,
  ],
  'Asking for, or removing, an AI’s sign-in belongs to a later part of the web client': [
    /\/agent-runtimes\/:[^/]+\/sign-in-requests$/u,
    /\/agents\/:[^/]+\/sign-in$/u,
  ],
  'Takes all of a team’s data out, or brings a team in': [/\/migration(?:\/|$)/u],
  'Lets a person outside the team in, by a link that outlives the web session': [
    /\/mexerica-guest-folders(?:\/|$)/u,
  ],
  'Hands out a token or key of another system': [
    /\/kubeconfig$/u,
    /\/s3-credentials$/u,
    /\/github-installations\/:[^/]+\/token$/u,
  ],
  'Needs the Vault or private keys, and the page has no way to encrypt': [
    / \/(?:mexerica-)?vault(?:\/|-|$)/u,
    /\/computers\/:[^/]+\/vault$/u,
    /\/voice-vault\//u,
    / \/mexerica-private\//u,
    /\/notes\/(?:key|sealed)/u,
    /\/mexerica-cloud-work\/keys$/u,
  ],
  'A stream that needs an upgrade, or a shell, which the page does not have': [
    /\/runtime-(?:desktop|terminal|tunnel)(?:\/|$)/u,
    /\/ssh(?:-access)?(?:\/|$)/u,
  ],
}

/** Passed on though no call was read: the signed in person asks for them by another road. */
export const ADDED = [
  'GET /auth/social/login',
  // Where a file of a transfer or of a chat is: the reader cannot follow how these are put together.
  'GET /agent-sessions/:sessionId/teams/:teamId/file-transfers/:groupId/download',
  'GET /teams/:teamId/file-transfers/:groupId/download',
  'GET /agent/channels/:channelId/attachments/:groupId',
]
