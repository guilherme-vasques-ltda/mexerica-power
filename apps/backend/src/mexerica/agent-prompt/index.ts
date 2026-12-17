import { config } from '@/config'
import { getSystemPrompt, loadTemplate, renderPromptTemplate } from '@/lib/agent/system-prompt'
import { logEvent } from '@/lib/observability'

import type { ResolvedPrompt } from '@/lib/agent/system-prompt'

// Every Bot reads the Mexerica core first, then the origin's base prompt from its own file, so
// the origin's fixes keep arriving. Only the origin's opening paragraph and its Zeabur section
// describe another product; both are cut by their anchors, and a missing anchor falls back to
// the origin's prompt as it is (the tests fail first, so an upstream sync cannot hide it).
const UPSTREAM_FILE = 'atlas-agent-system.md'
const CORE_FILE = 'core.md'
const CORE_DIR = new URL('./', import.meta.url)
const ENGINE_FILE = 'core-engine.md'

export const UPSTREAM_OPENING = 'You are the Nuphos Agent.'
export const UPSTREAM_ZEABUR_HEADING = '# Nuphos ≠ Zeabur'

/** The origin's base prompt behind the Mexerica core, without what describes another product. */
export function withMexericaCore(upstream: string, core: string): string {
  const openingEnd = upstream.indexOf('\n\n')
  const zeabur = upstream.indexOf(`\n${UPSTREAM_ZEABUR_HEADING}\n`)
  const afterZeabur = zeabur < 0 ? -1 : upstream.indexOf('\n# ', zeabur + 1)
  const missing = [
    !upstream.startsWith(UPSTREAM_OPENING) || openingEnd < 0 ? UPSTREAM_OPENING : null,
    zeabur < 0 || afterZeabur < 0 ? UPSTREAM_ZEABUR_HEADING : null,
  ].filter(Boolean)

  if (missing.length) throw new Error(`Upstream prompt anchors missing: ${missing.join(', ')}`)

  const rest = upstream.slice(openingEnd + 2, zeabur + 1) + upstream.slice(afterZeabur + 1)

  return `${core.trim()}\n\n${rest}`
}

// The Engine has four chat actions, so it reads a short map of its own and, from the core, only
// the sections that hold without Tasks, cards or files. Once it has the other runtimes' tools,
// it reads the whole core instead.
export const ENGINE_CORE_HEADINGS = ['# How to answer', '# Truth', '# What counts as permission']

/** The Engine's opening and map, then the core sections it can follow, picked by heading. */
export function withEngineCore(head: string, core: string): string {
  const sections = ENGINE_CORE_HEADINGS.map((heading) => {
    const start = core.indexOf(`\n${heading}\n`)
    const end = core.indexOf('\n# ', start + 1)

    if (start < 0) throw new Error(`Core prompt anchor missing: ${heading}`)

    return (end < 0 ? core.slice(start + 1) : core.slice(start + 1, end)).trim()
  })

  return [head.trim(), ...sections].join('\n\n')
}

/** The Mexerica core for the Engine, a runtime that reads none of the origin's base prompt. */
export function agentCorePrompt(): string {
  if (!config.mexericaAgentCorePrompt) return ''
  try {
    return withEngineCore(loadTemplate(ENGINE_FILE, CORE_DIR), loadTemplate(CORE_FILE, CORE_DIR))
  } catch (error) {
    logEvent('error', 'mexerica.agent_prompt.core_missing', { error: String(error) })

    return ''
  }
}

/** The base prompt every conversation's system prompt starts with. */
export async function agentBasePrompt(locale: string, dir?: URL): Promise<ResolvedPrompt> {
  if (!config.mexericaAgentCorePrompt) return getSystemPrompt(locale)
  let template: string

  try {
    template = withMexericaCore(loadTemplate(UPSTREAM_FILE, dir), loadTemplate(CORE_FILE, CORE_DIR))
  } catch (error) {
    logEvent('error', 'mexerica.agent_prompt.anchor_missing', { error: String(error) })

    return getSystemPrompt(locale)
  }

  return {
    prompt: renderPromptTemplate(UPSTREAM_FILE, template, { locale }),
    source: 'repo',
    slug: UPSTREAM_FILE,
  }
}
