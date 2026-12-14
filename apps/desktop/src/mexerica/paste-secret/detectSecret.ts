export { detectSecret } from './detectSecretText.ts'
export type { DetectedSecret } from './detectSecretText.ts'

/**
 * Puts `name` where `value` is in the composer, when one stretch of its text holds it; false
 * when the value is split across the editor's markup, and the draft is left as it was.
 */
export function replaceInEditor(root: Node, value: string, name: string): boolean {
  const walker = (root.ownerDocument ?? (root as Document)).createTreeWalker(root, 4)

  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue ?? ''

    if (text.includes(value)) {
      node.nodeValue = text.split(value).join(name)

      return true
    }
  }

  return false
}
