import type { OfficialMcpProvider } from '../provider-types'

const readTools = new Set([
  'mailchimp_get_lists',
  'mailchimp_list_segments',
  'mailchimp_list_all_segments',
  'mailchimp_get_lists_id_segments_id',
  'mailchimp_get_campaigns',
  'mailchimp_get_campaigns_id',
  'mailchimp_get_campaigns_id_content',
  'mailchimp_get_reports_id',
  'mailchimp_get_reports_id_click_details',
])

function mailchimpScope(name: string) {
  if (name === 'mailchimp_post_campaigns') return 'campaigns:create'
  if (name === 'mailchimp_patch_campaigns_id' || name === 'mailchimp_put_campaigns_id_content')
    return 'campaigns:update'
  if (name.includes('reports')) return 'reports:read'
  if (name.includes('segments')) return 'segments:read'
  if (name === 'mailchimp_get_lists') return 'audiences:read'

  return 'campaigns:read'
}

export const mailchimp: OfficialMcpProvider = {
  resource: 'https://mcp.mailchimp.com/mcp',
  protectedResourceMetadata: 'https://mcp.mailchimp.com/.well-known/oauth-protected-resource/mcp',
  authorizationServerMetadata: 'https://oauth.mailchimp.com/.well-known/oauth-authorization-server',
  issuer: 'https://oauth.mailchimp.com',
  authorize: 'https://oauth.mailchimp.com/oauth2/authorize',
  token: 'https://oauth.mailchimp.com/oauth2/token',
  register: 'https://oauth.mailchimp.com/oauth2/register',
  revoke: 'https://oauth.mailchimp.com/oauth2/revoke',
  issInResponse: true,
  broadOnly: false,
  namedOnly: true,
  id: 'mailchimp',
  name: 'Mailchimp',

  scopes: [
    'audiences:read',
    'segments:read',
    'campaigns:read',
    'campaigns:create',
    'campaigns:update',
    'reports:read',
  ],
  readTools,
  writeTools: new Set([
    'mailchimp_post_campaigns',
    'mailchimp_patch_campaigns_id',
    'mailchimp_put_campaigns_id_content',
  ]),

  pilot: { granted: (name, scopes) => scopes.includes(mailchimpScope(name)) },
}
