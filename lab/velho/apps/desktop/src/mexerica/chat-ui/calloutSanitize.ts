import { CALLOUT_TYPES } from './remarkCallouts.ts'

import type { defaultRehypePlugins } from 'streamdown'

type RehypePlugin = (typeof defaultRehypePlugins)[string]

type SanitizeSchema = {
  attributes?: Record<string, unknown[]>
  [key: string]: unknown
}

/**
 * Extends the default rehype-sanitize schema strictly to allow the two callout
 * attributes on `blockquote`, with `dataCallout` constrained to the 5 known types.
 */
export function withCalloutSanitize(sanitizePlugin: RehypePlugin): RehypePlugin {
  if (!Array.isArray(sanitizePlugin)) return sanitizePlugin
  const [pluginFn, schema] = sanitizePlugin as [unknown, SanitizeSchema | undefined]

  if (!schema || typeof schema !== 'object') return sanitizePlugin
  const existing = schema.attributes?.blockquote ?? []

  return [
    pluginFn,
    {
      ...schema,
      attributes: {
        ...schema.attributes,
        blockquote: [...existing, ['dataCallout', ...CALLOUT_TYPES], 'dataCalloutTitle'],
      },
    },
  ] as unknown as RehypePlugin
}
