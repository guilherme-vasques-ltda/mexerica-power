import { lstatSync } from 'node:fs'
import path from 'node:path'

import { isOfficialOpenAi } from '../compatible-provider-bridge.ts'

import { engineProvider } from './inventory.ts'
import { planToolName } from './plan-turn.ts'
import { originalTopicRelayTool } from './topic-relay.ts'

import type { ProviderProtocol } from '../compatible-provider-bridge.ts'
import type { EngineTool } from './turn.ts'
import type { CompatibleProtocol } from '../../../../src/mexerica/compatible-provider-types.ts'

const invalid = () => new Error('The built-in engine cannot use this project configuration.')

// The host supplies a local directory, never a path from the model or the server.
// Refuse overrides without opening them, including dangling links.
function checkDirectory(dir: string) {
  try {
    if (!path.isAbsolute(dir) || !lstatSync(dir).isDirectory()) throw invalid()
    for (const entry of [
      'opencode.json',
      'opencode.jsonc',
      '.opencode',
      '.config/opencode',
      '.pi/settings.json',
      '.pi/models.json',
      '.pi/extensions',
      '.pi/skills',
      '.pi/agent/settings.json',
      '.pi/agent/models.json',
      '.pi/agent/extensions',
      '.pi/agent/skills',
      '.pi/agent/prompts',
      '.pi/agent/tools',
      '.mcp.json',
    ])
      if (lstatSync(path.join(dir, entry), { throwIfNoEntry: false })) throw invalid()
  } catch {
    throw invalid()
  }
}

export function projectSettings(home: string, current: () => string | undefined) {
  const project = current()
  const check = () => {
    if (project !== current()) throw invalid()
    checkDirectory(home)
    if (project !== undefined) checkDirectory(project)
  }

  check()

  return check
}

const chatTools = new Set(['channel_read', 'channel_post', 'request_user_decision', 'update_self'])

export function checkedTools(tools: readonly EngineTool[], negotiated = false) {
  const names = tools.map(({ name }) => name)
  const fixture = names.length === 1 && names[0] === 'list_projects'

  if (
    !fixture &&
    (new Set(names).size !== names.length ||
      tools.some(
        (tool) =>
          !chatTools.has(tool.name) &&
          !originalTopicRelayTool(tool) &&
          !(negotiated && tool.name === planToolName),
      ))
  )
    throw invalid()

  return tools.map(({ name, description, parameters, run }) => ({
    name,
    description,
    parameters: structuredClone(parameters),
    run,
  }))
}

export function engineProtocol(
  { protocol, baseUrl }: { protocol: CompatibleProtocol; baseUrl: string },
  managed: boolean,
): ProviderProtocol {
  return !managed && protocol === 'openai-chat' && isOfficialOpenAi(baseUrl)
    ? 'openai-responses'
    : protocol
}

export function expectedSettings(
  origin: string,
  protocol: ProviderProtocol,
  model: string,
  tools: readonly EngineTool[],
) {
  return {
    provider: protocol === 'openai-responses' ? 'openai' : engineProvider,
    baseUrl: origin,
    api: protocol === 'openai-chat' ? 'openai-completions' : protocol,
    model,
    tools: tools.map(({ name }) => name),
  }
}
