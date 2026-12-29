// The analysis Berga brought to the chat, read from the tool's result to open the Bot's window.
import { payloadOf } from '../research/sources.ts'

/** Mexerica's own tool, under each prefix a runtime gives it; another server's never matches. */
const TOOL = /^(?:(?:mcp(?:__|[._]))?nuphos-tools(?:__|[._]|: ))?berga_disk_space$/u

type SpacePart = { toolName: string; state?: string; output?: unknown }

/** Null until the whole Mac is measured, so an analysis in steps shows one card. */
export function readSpaceCard(part: SpacePart): { deviceId: string; label: string } | null {
  if (!TOOL.test(part.toolName) || part.state !== 'output-available') return null
  const payload = payloadOf(part.output)

  if (!payload || payload.goOnWith !== undefined) return null
  const { deviceId, computer } = payload

  return typeof deviceId === 'string' && deviceId && typeof computer === 'string' && computer
    ? { deviceId, label: computer }
    : null
}

export const isSpaceCardPart = (part: SpacePart) => readSpaceCard(part) !== null
