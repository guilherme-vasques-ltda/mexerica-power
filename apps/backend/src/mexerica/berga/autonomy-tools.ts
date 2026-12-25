// Which of Mexerica's own tools may skip the approval card, and with which arguments.
import { plainRename, RENAME_TOOL } from '../act-alone/rename'
import { privateFollowUp } from '../loops/input'
import { PERSONAL_AREA_TOOLS } from '../personal-areas-tools'
import { inputs as personalInputs } from '../personal-areas-tools/schema'

import {
  cardFreeDirectorCall,
  DIRECTOR_LESSONS_TOOL,
  DIRECTOR_SETTINGS_TOOL,
} from './director-tools-input'
import { BUNDLED_DOCS, MEXERICA_DOCS_TOOL } from './docs-tool'
import { BERGA_MEMORY_TOOLS, personalLookup } from './memory'
import { towerQuery } from './tower'

import type { BergaRead } from './autonomy'

type OwnerTool =
  | BergaRead['tool']
  | 'loop_list'
  | 'loop_schedule'
  | 'berga_tower'
  | 'berga_bots'
  | 'mexerica_docs'
  | typeof DIRECTOR_SETTINGS_TOOL
  | typeof DIRECTOR_LESSONS_TOOL
  | keyof typeof PERSONAL_AREA_TOOLS
  | typeof RENAME_TOOL
  | (typeof BERGA_MEMORY_TOOLS)[number]

// Reading what the person already sees, or adding to their own lists, never asks (MEP-983).
const tools = new Map<string, OwnerTool>(
  [
    'berga_overview',
    'berga_directory',
    'berga_tower',
    'berga_bots',
    'mexerica_docs',
    DIRECTOR_SETTINGS_TOOL,
    DIRECTOR_LESSONS_TOOL,
    'loop_schedule',
    'loop_list',
    'list_agent_runtimes',
    ...(Object.keys(PERSONAL_AREA_TOOLS) as (keyof typeof PERSONAL_AREA_TOOLS)[]),
    ...BERGA_MEMORY_TOOLS,
    RENAME_TOOL,
  ].map((tool) => [`mcp__nuphos-tools__${tool}`, tool as OwnerTool]),
)
const personal = (tool: OwnerTool): tool is keyof typeof PERSONAL_AREA_TOOLS =>
  tool in PERSONAL_AREA_TOOLS

/** The tool behind a full `mcp__nuphos-tools__<tool>` id, when it may skip the card. */
export const ownerTool = (id: string) => tools.get(id)

const bundledInput = MEXERICA_DOCS_TOOL.input.pick({ doc: true })

export function readArguments(tool: OwnerTool, rawInput: unknown) {
  if (
    !rawInput ||
    typeof rawInput !== 'object' ||
    Object.getPrototypeOf(rawInput) !== Object.prototype
  )
    return
  const keys = Object.keys(rawInput)

  if (tool === 'loop_list' || tool === 'loop_schedule') {
    const { label, ...input } = rawInput as Record<string, unknown>

    return (label === undefined || plainLabel(label)) && privateFollowUp(tool, input)
      ? tool
      : undefined
  }

  // The personal area tools skip the card only with arguments their own schema accepts.
  if (personal(tool)) return personalInputs[tool].safeParse(rawInput).success ? tool : undefined
  // The built-in manual and its index stay on this server. A live page or site index still asks.
  if (tool === 'mexerica_docs') {
    const { label, ...query } = rawInput as Record<string, unknown>
    const parsed = bundledInput.safeParse(query)

    if (!parsed.success || (label !== undefined && !plainLabel(label))) return
    const topic = (parsed.data.doc ?? 'list').replace(/\.md$/u, '')

    return topic === 'list' || BUNDLED_DOCS.some((name) => name === topic) ? tool : undefined
  }
  // Only a search of the person's own memories skips the card; an id or a team read still asks.
  if (tool === 'memory_get') {
    const { label, ...lookup } = rawInput as Record<string, unknown>

    return personalLookup(lookup) && (label === undefined || typeof label === 'string')
      ? tool
      : undefined
  }
  // A tower page, with or without a status: the same team view the owner already sees.
  if (tool === 'berga_tower') {
    const { label, ...query } = rawInput as Record<string, unknown>

    return towerQuery.safeParse(query).success && (label === undefined || plainLabel(label))
      ? tool
      : undefined
  }
  // The owner's own Director; removing a lesson still asks.
  if (tool === DIRECTOR_SETTINGS_TOOL || tool === DIRECTOR_LESSONS_TOOL)
    return cardFreeDirectorCall(tool, rawInput) ? tool : undefined
  // A new name for a conversation can be undone; the turn decides whether it still asks.
  if (tool === RENAME_TOOL) return plainRename(rawInput) ? tool : undefined
  // A personal memory is the person's own; a team memory still asks.
  if (tool === 'save_memory')
    return 'scope' in rawInput && rawInput.scope === 'personal' ? tool : undefined
  if (!keys.length) return tool
  // Every tool takes a display label; it never reaches the read itself.
  if (keys.length !== 1 || !('label' in rawInput)) return
  if (plainLabel(rawInput.label)) return tool
}

function plainLabel(label: unknown) {
  return (
    typeof label === 'string' &&
    Boolean(label.trim()) &&
    label.length <= 200 &&
    !/[\p{Cc}\p{Cf}]/u.test(label)
  )
}
