/** The pack catalog block after the rest of the system prompt; the prompt itself when nothing is listed. */
export function appendPackCatalog(prompt: string | undefined, block: string | undefined) {
  if (!block) return prompt

  return prompt ? `${prompt}\n\n${block}` : block
}
