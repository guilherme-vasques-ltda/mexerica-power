/**
 * The Skills that ship with Mexerica and teach a Bot one connector, by the connector's key. Only
 * the pairs the server really has are listed (`builtin-skills/skills/<name>`, checked by the test).
 */
const BUILTIN_GUIDES: Record<string, string> = {
  aliyun: 'aliyun',
  asana: 'asana',
  aws: 'aws',
  azure: 'azure',
  betterstack: 'betterstack',
  canva: 'canva',
  cloudflare: 'cloudflare',
  discord: 'discord',
  figma: 'figma',
  gcp: 'gcloud',
  github: 'github',
  gitlab: 'gitlab',
  grafana: 'grafana',
  hetzner: 'hetzner',
  huawei: 'huawei',
  jira: 'jira',
  linear: 'linear',
  linode: 'linode',
  notion: 'notion',
  otto: 'otto',
  plaud: 'plaud',
  posthog: 'posthog',
  resend: 'resend',
  secureframe: 'secureframe',
  sentry: 'sentry',
  sonarqube: 'sonarqube',
  supabase: 'supabase',
  tailscale: 'tailscale',
  tencent: 'tencent',
  trello: 'trello',
  upstash: 'upstash',
  vanta: 'vanta',
  vercel: 'vercel',
  volcengine: 'volcengine',
  zeabur: 'zeabur',
}

export const builtinGuides = Object.entries(BUILTIN_GUIDES)

export const builtinGuideOf = (connector: string | undefined): string | null =>
  connector !== undefined && Object.hasOwn(BUILTIN_GUIDES, connector)
    ? BUILTIN_GUIDES[connector]
    : null
