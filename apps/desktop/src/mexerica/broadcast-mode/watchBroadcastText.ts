import {
  BLOCK_SELECTOR,
  inlineTextContainer,
  isFormField,
  isInlineTextNode,
  isSkippedElement,
  maskFieldIfSensitive,
} from './broadcastDomHelpers.ts'

/** Discovers visible text blocks and reports changes in the observer's pre-paint microtask. */
export function watchBroadcastText(
  doc: Document,
  root: Element,
  terms: RegExp | null,
  queueBlock: (block: Element) => void,
  schedule: () => void,
): () => void {
  const queueForNode = (parent: Element | null) => {
    if (!parent || isSkippedElement(parent)) return
    if (isFormField(parent)) {
      maskFieldIfSensitive(parent, terms)

      return
    }
    const block = parent.closest(BLOCK_SELECTOR)

    if (block && !isSkippedElement(block)) queueBlock(block)
    else queueBlock(terms ? inlineTextContainer(parent, root) : parent)
  }

  const scanSubtree = (node: Node) => {
    if (node.nodeType === 3) {
      queueForNode(node.parentElement)

      return
    }
    if (node.nodeType !== 1) return
    const el = node as Element

    if (isSkippedElement(el)) return
    const walker = doc.createTreeWalker(el, 1 | 4)
    let current: Node | null = el

    while (current) {
      if (current.nodeType === 3) {
        if (current.nodeValue) queueForNode(current.parentElement)
      } else if (isFormField(current)) maskFieldIfSensitive(current, terms)
      current = walker.nextNode()
    }
  }

  const childrenChanged = (mutation: MutationRecord) => {
    const target = mutation.target as Element

    // Rescan the former surroundings of removed text without hiding unrelated UI,
    // such as the rest of the workspace when a portal is inserted into its root.
    if (
      isFormField(target) ||
      target.closest(BLOCK_SELECTOR) ||
      [...mutation.addedNodes, ...mutation.removedNodes].some(isInlineTextNode)
    ) {
      queueForNode(target)
    }
    for (const added of mutation.addedNodes) scanSubtree(added)
  }

  scanSubtree(root)
  const Observer = doc.defaultView?.MutationObserver ?? globalThis.MutationObserver

  if (!Observer) return () => undefined
  const observer = new Observer((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === 'childList') childrenChanged(mutation)
      else scanSubtree(mutation.target)
    }
    schedule()
  })

  observer.observe(root, {
    childList: true,
    subtree: true,
    characterData: true,
    attributeFilter: ['value', 'placeholder'],
  })

  return () => observer.disconnect()
}
