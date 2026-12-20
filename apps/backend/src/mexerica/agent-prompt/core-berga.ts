import { corePromptFile } from '.'

/**
 * The Mexerica core for Berga, which reads none of the origin's base prompt: the product map and
 * the answer contract, as one block after its fixed role. Empty with the core prompt off.
 */
export function bergaCorePrompt(): string {
  return corePromptFile('core-berga.md')
}
