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

export function countResponsesImages(input) {
  let count = 0
  for (const item of input) for (const part of parts(item)[1]) if (image(part)) count++

  return count
}

export function projectResponsesImages(input, omit, earlier = 0) {
  let remaining = IMAGE_PAYLOAD_BYTES
  let projected
  let omitted = false
  let number = earlier + countResponsesImages(input)

  for (let index = input.length - 1; index >= 0; index--) {
    const item = input[index]
    const [field, blocks] = parts(item)
    let content

    for (let i = blocks.length - 1; i >= 0; i--) {
      const block = blocks[i]

      if (!image(block)) {
        content?.push(block)
        continue
      }
      const label = `Image ${number--}.`
      const bytes = omit ? 0 : Buffer.byteLength(JSON.stringify(block))
      const keep = !omit && bytes <= remaining
      const marker = {
        type: 'input_text',
        text: keep ? label : `${label} ${omit ? unavailable : overLimit}`,
      }
      content ??= blocks.slice(i + 1).reverse()
      if (keep) {
        remaining -= bytes
        content.push(block)
      } else omitted = true
      content.push(marker)
    }
    if (!content) continue
    content.reverse()
    projected ??= input.slice()
    projected[index] = field ? { ...item, [field]: content } : { role: 'user', content }
  }

  return { input: projected ?? input, omitted }
}
