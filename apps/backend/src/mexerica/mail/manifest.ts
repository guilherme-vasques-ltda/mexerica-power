// What the E-mail plugin declares. Apart from the plugin so the catalog can list it without its code.
import { definePlugin } from '@mexerica/plugin-sdk'

export const MAIL_ID = 'mexerica.mail'
export const mailManifest = definePlugin({
  schemaVersion: 1,
  apiVersion: 1,
  id: MAIL_ID,
  name: 'E-mail',
  description: 'Read and answer mail from the accounts you connect.',
  version: '1.0.0',
  origin: 'builtin',
  kind: ['page'],
  entry: { backend: MAIL_ID, client: MAIL_ID },
  permissions: [
    {
      operation: 'read',
      resource: 'mail message',
      scopes: ['user'],
      purpose: 'Show the mail of the accounts the person connected.',
    },
    {
      operation: 'edit',
      resource: 'mail message',
      scopes: ['user'],
      purpose: 'Mark, archive and move to the trash what the person selected.',
    },
    {
      operation: 'send',
      resource: 'mail message',
      scopes: ['user'],
      purpose: 'Send the exact draft the person confirmed.',
    },
  ],
})
