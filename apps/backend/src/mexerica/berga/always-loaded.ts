import { config } from '@/config'

import { MEXERICA_DOCS_TOOL } from './docs-tool'
import { TOWER_TOOL } from './tower-tool'

/** Berga's coordination tools Claude Code declares from the first call, not behind its tool search (MEP-1020). */
export const BERGA_ALWAYS_LOADED: ReadonlySet<string> = new Set([
  'berga_bots',
  'berga_overview',
  TOWER_TOOL.name,
  MEXERICA_DOCS_TOOL.name,
  'berga_delegate',
  'berga_method',
  'berga_propose_bot',
  'berga_stop',
])

/** The definition marked for Claude Code to load up front, while MEXERICA_BERGA_ALWAYS_LOADED is on. */
export function alwaysLoaded<T extends object>(definition: T): T {
  if (!config.mexericaBergaAlwaysLoaded) return definition
  const { _meta } = definition as { _meta?: Record<string, unknown> }

  return { ...definition, _meta: { ..._meta, 'anthropic/alwaysLoad': true } }
}
