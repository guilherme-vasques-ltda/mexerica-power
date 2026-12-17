import { lstatSync } from 'node:fs'
import path from 'node:path'

import { engineProvider } from './inventory.ts'
import { resourceNames } from './resource-tools.ts'
import { editNames, terminalNames, workspaceNames } from './workspace-tools.ts'

import type { EngineTool } from './turn.ts'
import type { CompatibleProtocol } from '../../../../src/mexerica/compatible-provider-types.ts'

const invalid = () => new Error('Mexerica Engine cannot use this project configuration.')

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

export function checkedTools(tools: readonly EngineTool[], workspaceHash?: string) {
  const names = tools.map(({ name }) => name)
  const fixture = names.length === 1 && names[0] === 'list_projects'

  if (workspaceHash !== undefined) {
    if (
      !/^[a-f0-9]{64}$/u.test(workspaceHash) ||
      ![workspaceNames, editNames, terminalNames, resourceNames, ['local_cua']].some(
        (allowed) =>
          names.length === allowed.length && names.every((name, index) => name === allowed[index]),
      )
    )
      throw invalid()
  } else if (
    !fixture &&
    (new Set(names).size !== names.length || names.some((name) => !chatTools.has(name)))
  )
    throw invalid()

  return tools.map(({ name, description, parameters, run }) => ({
    name,
    description,
    parameters: structuredClone(parameters),
    run,
  }))
}

export function expectedSettings(
  origin: string,
  protocol: CompatibleProtocol,
  model: string,
  tools: readonly EngineTool[],
  workspaceHash?: string,
) {
  return {
    provider: engineProvider,
    baseUrl: origin,
    api: protocol === 'anthropic-messages' ? 'anthropic-messages' : 'openai-completions',
    model,
    tools: tools.map(({ name }) => name),
    ...(workspaceHash && {
      workspaceHash,
      definitions: tools.map(({ name, description, parameters }) => ({
        name,
        description,
        parameters,
      })),
    }),
  }
}
