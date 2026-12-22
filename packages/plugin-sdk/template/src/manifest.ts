import { definePlugin } from '@mexerica/plugin-sdk'

export const PLUGIN_ID = 'acme.my-plugin'
export const HELLO_TOOL = `${PLUGIN_ID}.hello`

/** The manifest is the whole contract. `definePlugin` throws with the list of problems if it is wrong. */
export const manifest = definePlugin({
  schemaVersion: 1,
  apiVersion: 1,
  id: PLUGIN_ID,
  name: 'My plugin',
  description: 'Says hello. Replace this with what your plugin does.',
  version: '0.1.0',
  origin: 'installed',
  kind: ['tool'],
  entry: { backend: PLUGIN_ID },
  permissions: [
    {
      operation: 'read',
      resource: HELLO_TOOL,
      scopes: ['team', 'user', 'bot'],
      purpose: 'Return a greeting.',
    },
  ],
  tools: [
    {
      name: HELLO_TOOL,
      description: 'Returns a greeting for the given name.',
      effect: 'read',
      input: {
        type: 'object',
        properties: { name: { type: 'string' } },
        required: ['name'],
        additionalProperties: false,
      },
    },
  ],
})
