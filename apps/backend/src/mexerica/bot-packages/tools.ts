// `read_bot_package` (MEP-1935): the Bot reads a skill or a command its own package brought, on any
// AI, since only some of them load skills by themselves. It reads text and grants nothing.
import { z } from 'zod'

import { memoryAudience } from '@/lib/claude-code-preview/preview-tools/memory-audience'
import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import { livePackageDeps, readPackage } from './context'
import { missingNote, missingProviders, NOTES_KEY } from './model'

import type { PackageDeps } from './context'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'

const input = z
  .object({
    name: z.string().trim().min(1).max(65),
    file: z.string().trim().min(1).max(512).optional(),
  })
  .strict()

const READ = {
  name: 'read_bot_package',
  description:
    'Read one of the skills or commands listed under "Your package" in your instructions, or your starting notes. Pass its name; for a skill, pass file to read another of its files.',
  inputSchema: toolInputJsonSchema(input),
}

const EMPTY: PreviewToolModule = { definitions: [], handlers: () => ({}) }

type Audience = typeof memoryAudience

async function read(
  ctx: PreviewToolContext,
  args: Record<string, unknown>,
  deps: PackageDeps,
  audience: Audience,
) {
  const parsed = input.safeParse(args)

  if (!parsed.success) return toolError('package_name_required: pass a name from your package')
  const context = await readPackage(ctx.sessionId, ctx.teamId, deps)

  if (!context) return toolError('package_not_found: this Bot has no package')
  const { installed, source } = context
  const key = parsed.data.name.replace(/^\//u, '').toLowerCase()

  if (key === NOTES_KEY)
    return (await audience(ctx)) === 'private'
      ? toolResult({ notes: installed.memories.map((memory) => memory.text) })
      : toolError('notes_private: starting notes are read only in a private chat with your owner')
  const command = installed.commands.find((item) => item.key === key)
  const skill = installed.skills.find((item) => item.key === key)
  // A name both have is the skill, unless it was asked for as a command.
  const asCommand = command && (parsed.data.name.startsWith('/') || !skill)
  const found = asCommand ? command : skill

  if (!found) return toolError('package_item_not_found: use a name listed under "Your package"')
  const missing = found.needs.length ? missingProviders(found.needs, await deps.ready(source)) : []

  if (missing.length) {
    const note = missingNote(`"${found.key}"`, missing)

    return toolError(`connection_missing: ${note}`)
  }
  if (asCommand) return toolResult({ command: command.key, prompt: command.prompt })
  const path = parsed.data.file ?? 'SKILL.md'
  const file = skill?.files.find((item) => item.path === path)

  if (!skill || !file) return toolError('package_file_not_found: this skill has no such file')

  return toolResult({
    skill: skill.key,
    file: path,
    text: file.text,
    files: skill.files.map((item) => item.path),
  })
}

/** The tool only where there is a package to read; no tool bytes otherwise. */
export async function botPackageToolModule(
  ctx: PreviewToolContext,
  deps: PackageDeps = livePackageDeps,
  audience: Audience = memoryAudience,
): Promise<PreviewToolModule> {
  const installed = (await readPackage(ctx.sessionId, ctx.teamId, deps))?.installed

  if (
    !installed ||
    ![installed.skills, installed.commands, installed.memories].some((l) => l.length)
  )
    return EMPTY

  return {
    definitions: [READ],
    handlers: (current) => ({ read_bot_package: (args) => read(current, args, deps, audience) }),
  }
}
