// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

function isBlock(node: Node) {
  return node.nodeName === 'DIV' || node.nodeName === 'P'
}

function chipText(node: Node): string | undefined {
  const data = (node as HTMLElement).dataset

  if (data?.atlasUrl) return data.atlasUrl
  if (data?.imageRef) return `[Image #${data.imageRef}]`

  return data?.pastedText
}

export function composerDomText(
  editor: HTMLElement | null,
  onChip?: (node: HTMLElement, text: string, offset: number) => void,
) {
  let text = ''
  let afterImage = false

  function append(value: string, chip?: HTMLElement) {
    if (!value) return
    const image = chip?.dataset?.imageRef !== undefined

    // Keep image references separated from adjacent words and other images
    // without storing spaces beside a pending image or taking them from the draft.
    if ((image || afterImage) && text && !/\s$/.test(text) && !/^\s/.test(value)) text += ' '
    if (chip) onChip?.(chip, value, text.length)
    text += value
    afterImage = image
  }

  function walk(parent: Node) {
    const children = Array.from(parent.childNodes ?? []).filter(
      // Pending images have no text and must not introduce block boundaries.
      (node) =>
        (node.nodeType === 1 && (node as HTMLElement).dataset?.pendingImage === undefined) ||
        (node.nodeType === 3 && node.textContent),
    )
    let previous: Node | undefined

    for (const [index, node] of children.entries()) {
      const block = isBlock(node)

      // Chromium represents each paragraph as a block, including empty paragraphs.
      if (previous && (block || isBlock(previous))) append('\n')

      const value = chipText(node)
      const mention = (node as HTMLElement).getAttribute?.('data-mention-user-id')
      const last = index === children.length - 1

      if (value !== undefined || mention) {
        append(value ?? node.textContent ?? '', node as HTMLElement)
      } else if (node.nodeType === 3) {
        // A soft break at the end in pre-wrap adds a second newline text node
        // to give Chromium a caret row. Only the first break is content.
        if (!(
          last &&
          node.textContent === '\n' &&
          previous?.nodeType === 3 &&
          previous.textContent?.endsWith('\n')
        ))
          append(node.textContent ?? '')
      } else if (node.nodeName === 'BR') {
        // Unmarked lone BRs are caret fillers in empty blocks. A final BR
        // after an explicit break can also be a filler.
        if (
          (node as HTMLElement).dataset?.composerBreak !== undefined ||
          !(children.length === 1 || (last && previous?.nodeName === 'BR'))
        )
          append('\n')
      } else walk(node)

      previous = node
    }
  }

  if (editor) walk(editor)

  return text
}
