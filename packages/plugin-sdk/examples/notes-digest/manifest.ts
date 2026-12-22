import { definePlugin } from '@mexerica/plugin-sdk'

export const PLUGIN_ID = 'acme.notes-digest'
export const DIGEST_TOOL = `${PLUGIN_ID}.digest`
export const ADD_TOOL = `${PLUGIN_ID}.add`

export const manifest = definePlugin({
  schemaVersion: 1,
  apiVersion: 1,
  id: PLUGIN_ID,
  name: 'Notes digest',
  description: 'Keeps short team notes and summarizes the latest ones.',
  version: '1.0.0',
  origin: 'installed',
  kind: ['tool'],
  entry: { backend: PLUGIN_ID },
  permissions: [
    {
      operation: 'read',
      resource: DIGEST_TOOL,
      scopes: ['team', 'user', 'bot'],
      purpose: 'Summarize the latest team notes.',
    },
    {
      operation: 'create',
      resource: ADD_TOOL,
      scopes: ['team', 'user', 'bot'],
      purpose: 'Add a short note after the person approves it.',
    },
  ],
  settings: [{ key: 'digest-size', type: 'number', label: 'Notes in a digest', default: 5 }],
  tools: [
    {
      name: DIGEST_TOOL,
      description: 'Returns the latest notes, optionally only those with one tag.',
      effect: 'read',
      input: {
        type: 'object',
        properties: { tag: { type: 'string' } },
        additionalProperties: false,
      },
    },
    {
      name: ADD_TOOL,
      description: 'Adds one short note. Asks the person first.',
      effect: 'create',
      approval: true,
      input: {
        type: 'object',
        properties: { title: { type: 'string' }, tag: { type: 'string' } },
        required: ['title'],
        additionalProperties: false,
      },
    },
  ],
})
