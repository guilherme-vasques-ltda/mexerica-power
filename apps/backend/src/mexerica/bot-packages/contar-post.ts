// `contar_post`: the length of a social post as each network counts it. Some AIs give an Agent no
// terminal, so the server counts. It reads only the text it was given.
import { z } from 'zod'

import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'

// X's rule: https://docs.x.com/fundamentals/counting-characters and twitter-text's config v3.
const TAIL = String.raw`[!-~\u00c0-\u024f]`
const ENDINGS =
  'com|net|org|br|pt|io|co|app|dev|ai|me|gov|edu|info|tv|xyz|shop|store|online|site|blog'
// With a scheme, or a bare domain with a common ending; closing punctuation is not the link's.
const WITH_SCHEME = `https?://${TAIL}+`
const BARE = String.raw`(?<![@\p{L}\p{N}_.\-])(?:[a-z0-9\-]+\.)+(?:${ENDINGS})(?![a-z0-9\-])(?:/${TAIL}*)?`
const NOT_PUNCTUATION = String.raw`(?<![.,;:!?'")\]\}])`
const LINK = new RegExp(`(?:${WITH_SCHEME}|${BARE})${NOT_PUNCTUATION}`, 'giu')
const LINK_WEIGHT = 23
const LIGHT: readonly [number, number][] = [
  [0, 4351],
  [8192, 8205],
  [8208, 8223],
  [8242, 8247],
]

const between = (code: number, from: number, to: number) => code >= from && code <= to
const isEmoji = (code: number) => between(code, 0x1f000, 0x1faff) || between(code, 0x2190, 0x2bff)
const isFlagLetter = (code: number) => between(code, 0x1f1e6, 0x1f1ff)

/** How many code points make the keycap, flag or © emoji that starts here; 0 when none does. */
function sequenceAt([code = 0, next = 0, after = 0]: number[]) {
  if ('0123456789#*'.includes(String.fromCodePoint(code))) {
    if (next === 0x20e3) return 2

    return next === 0xfe0f && after === 0x20e3 ? 3 : 0
  }
  if (isFlagLetter(code)) return isFlagLetter(next) ? 2 : 0

  return (code === 0xa9 || code === 0xae) && next === 0xfe0f ? 2 : 0
}

/** Every emoji weighs 2 however it is composed; the rest, by its range. */
function weigh(text: string) {
  const codes = Array.from(text, (char) => char.codePointAt(0)!)
  let total = 0
  let afterEmoji = false

  for (let at = 0; at < codes.length; at += 1) {
    const code = codes[at]!
    const sequence = sequenceAt(codes.slice(at, at + 3))

    if (sequence) {
      total += 2
      afterEmoji = true
      at += sequence - 1
    } else if (afterEmoji && code === 0x200d && isEmoji(codes[at + 1] ?? 0)) at += 1
    else if (
      code !== 0xfe0f &&
      !between(code, 0xe0020, 0xe007f) &&
      !(afterEmoji && between(code, 0x1f3fb, 0x1f3ff))
    ) {
      total += LIGHT.some(([from, to]) => between(code, from, to)) ? 1 : 2
      afterEmoji = isEmoji(code)
    }
  }

  return total
}

function onX(post: string) {
  const text = post.normalize('NFC')

  return weigh(text.replace(LINK, '')) + LINK_WEIGHT * (text.match(LINK)?.length ?? 0)
}

// LinkedIn's help gives the 3,000 limit and not how it counts. UTF-16 units, as typed, never count
// less than characters would.
const NETWORKS = {
  x: { limit: 280, length: onX },
  linkedin: { limit: 3_000, length: (post: string) => post.length },
  // Meta's limit for a caption, which it does not say how it counts; same units as above:
  // https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media
  instagram: { limit: 2_200, length: (post: string) => post.length },
  // https://developers.google.com/youtube/v3/docs/videos
  youtube_titulo: { limit: 100, length: (post: string) => post.length },
  youtube_descricao: { limit: 5_000, length: (post: string) => post.length },
}

/** The packages that get the tool. */
export const SOCIAL_PACKAGES: ReadonlySet<string> = new Set([
  'gravatanga',
  'xuxu',
  'instapera',
  'tubacate',
])

/** A video script is measured in speaking time, not against a limit. */
const SCRIPT = 'roteiro'
const WORDS_PER_MINUTE = 130
const MAX_POST = 10_000
/** A 20-minute script is some 2,600 words, about 15,000 characters. */
const MAX_SCRIPT = 30_000
const REDES = [...(Object.keys(NETWORKS) as (keyof typeof NETWORKS)[]), SCRIPT] as const

const input = z
  .strictObject({
    rede: z.enum(REDES),
    posts: z.array(z.string().max(MAX_SCRIPT)).min(1).max(10),
  })
  .refine(({ rede, posts }) => rede === SCRIPT || posts.every((post) => post.length <= MAX_POST))

function spoken(post: string) {
  const palavras = post.split(/\s+/u).filter((word) => /[\p{L}\p{N}]/u.test(word)).length

  return { palavras, segundos: Math.round((palavras * 60) / WORDS_PER_MINUTE) }
}

export const CONTAR_POST = {
  name: 'contar_post',
  description:
    'Count social posts the way the network does, up to 10 at once (a thread is one item per post). Returns for each: size, limit and how much it is over, and in `confirmar` the sentences that claim something not in what the person wrote or in their brand and idea notes: cut each one, or deliver it and copy it under the line asking them to confirm; with `origem: "nao_conferida"`, say the origin was not checked. With rede "roteiro", pass only the words spoken in a video: each item returns its words and its seconds at 130 words a minute, with no limit. Saves and publishes nothing.',
  inputSchema: toolInputJsonSchema(input),
}

export function contarPost(args: Record<string, unknown>) {
  const parsed = input.safeParse(args)

  if (!parsed.success)
    return toolError(`invalid_post_input: pass rede (${REDES.join(' or ')}) and 1 to 10 posts.`)
  const { rede, posts } = parsed.data

  if (rede === SCRIPT)
    return toolResult({ rede, posts: posts.map((post, at) => ({ post: at + 1, ...spoken(post) })) })
  const { limit, length } = NETWORKS[rede]

  return toolResult({
    rede,
    posts: posts.map((post, at) => {
      const tamanho = length(post.replaceAll('\r\n', '\n').trim())

      return { post: at + 1, tamanho, limite: limit, passa: Math.max(0, tamanho - limit) }
    }),
  })
}
