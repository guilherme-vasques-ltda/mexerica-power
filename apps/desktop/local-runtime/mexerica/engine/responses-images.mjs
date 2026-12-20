const IMAGE_PAYLOAD_BYTES = 24 * 1024 * 1024
const unavailable = 'Image kept in the conversation; not available to this model in this request.'
const overLimit =
  'Image kept in the conversation; omitted from this request to fit the image limit.'
const image = (part) => part?.type === 'input_image'
const otherMedia = (part) =>
  ['input_file', 'input_audio', 'input_video', 'item_reference'].includes(part?.type)

function parts(item) {
  if (Array.isArray(item?.content)) return ['content', item.content]
  if (Array.isArray(item?.output)) return ['output', item.output]

  return [undefined, [item]]
}

export function canRetryWithoutImages(input) {
  let found = false

  for (const item of input) {
    for (const part of parts(item)[1]) {
      if (otherMedia(part)) return false
      found ||= image(part)
    }
  }

  return found
}

export function projectResponsesImages(input, omit) {
  let remaining = IMAGE_PAYLOAD_BYTES
  let projected

  const replace = (part) => {
    if (!image(part)) return part
    if (!omit) {
      const bytes = Buffer.byteLength(JSON.stringify(part))

      if (bytes <= remaining) {
        remaining -= bytes

        return part
      }
    }

    return { type: 'input_text', text: omit ? unavailable : overLimit }
  }

  for (let index = input.length - 1; index >= 0; index--) {
    const item = input[index]
    const [field, blocks] = parts(item)
    let content

    for (let i = blocks.length - 1; i >= 0; i--) {
      const block = replace(blocks[i])

      if (block === blocks[i]) continue
      content ??= blocks.slice()
      content[i] = block
    }
    if (!content) continue
    projected ??= input.slice()
    projected[index] = field ? { ...item, [field]: content } : content[0]
  }

  return projected ?? input
}
