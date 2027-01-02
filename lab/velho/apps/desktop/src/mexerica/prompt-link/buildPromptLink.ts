// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  MAX_PROMPT_LINK_PROMPT_CHARS,
  MAX_PROMPT_LINK_TITLE_CHARS,
} from '../../../shared/mexerica/prompt-link.ts'
import { appLink } from '../brand.ts'

export { MAX_PROMPT_LINK_PROMPT_CHARS, MAX_PROMPT_LINK_TITLE_CHARS }

export type PromptLinkInput = {
  prompt: string
  teamId?: string
  projectId?: string
  repo?: string
  pr?: number
  title?: string
}

/** Builds a public agent-chat link anyone can open; it only prefills a draft. */
export function buildPromptLink(input: PromptLinkInput): string | null {
  const prompt = input.prompt.trim()

  if (!prompt || prompt.length > MAX_PROMPT_LINK_PROMPT_CHARS) return null
  if (input.title && input.title.length > MAX_PROMPT_LINK_TITLE_CHARS) return null
  const url = new URL(appLink('agent-chat'))

  url.searchParams.set('prompt', prompt)
  if (input.teamId) url.searchParams.set('teamId', input.teamId)
  if (input.projectId) url.searchParams.set('projectId', input.projectId)
  if (input.repo) url.searchParams.set('repo', input.repo)
  if (input.pr && Number.isInteger(input.pr) && input.pr > 0)
    url.searchParams.set('pr', String(input.pr))
  if (input.title) url.searchParams.set('title', input.title)

  return url.toString()
}
