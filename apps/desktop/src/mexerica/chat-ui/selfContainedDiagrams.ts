import type { DiagramPlugin, MermaidOptions } from 'streamdown'

/**
 * A diagram is drawn from its own text and nothing else: a picture from an address waits for a click,
 * as in the rest of a message. Mermaid has no switch for that, so what its settings cannot stop is
 * shown as code.
 */
export const SELF_CONTAINED_CONFIG: NonNullable<MermaidOptions['config']> = {
  // A diagram's own directives cannot change these.
  secure: [
    'secure',
    'securityLevel',
    'startOnLoad',
    'maxTextSize',
    'suppressErrorRendering',
    'maxEdges',
    'dompurifyConfig',
    'themeCSS',
    'themeVariables',
    'fontFamily',
    'altFontFamily',
  ],
  // What a label written in HTML may not hold.
  dompurifyConfig: {
    FORBID_TAGS: [
      'audio',
      'embed',
      'iframe',
      'image',
      'img',
      'input',
      'link',
      'object',
      'picture',
      'source',
      'style',
      'svg',
      'track',
      'video',
    ],
    FORBID_ATTR: ['background', 'poster', 'src', 'srcset', 'style'],
  },
}

/** `#40;` and `&#40;` are how a diagram spells a character. */
const spelled = (source: string) =>
  source.replace(/&?#(x[\da-f]+|\d+);/gi, (written, code: string) => {
    const point = Number(code.toLowerCase().startsWith('x') ? `0${code}` : code)

    return point <= 0x10ffff ? String.fromCodePoint(point) : written
  })

export function needsOutsideFile(source: string): boolean {
  const text = spelled(source)

  return (
    // A CSS address, or a style sheet brought in.
    /(?<![\w-])(?:url|(?:-webkit-)?image-set)(?:\(|[#&]lpar;)|@import/i.test(text) ||
    // A backslash escape spells the same words another way; `\n` is only a line break.
    /\\(?!n)/.test(text) ||
    // A picture in a node: `A@{ img: … }`.
    (text.includes('@{') && /\bimg\b/i.test(text))
  )
}

export function selfContained(plugin: DiagramPlugin): DiagramPlugin {
  return {
    ...plugin,
    getMermaid: (config) => {
      const mermaid = plugin.getMermaid(config)

      return {
        initialize: (next) => {
          mermaid.initialize(next)
        },
        render: async (id, source) => {
          if (needsOutsideFile(source)) throw new Error('This diagram needs an outside file')

          return mermaid.render(id, source)
        },
      }
    },
  }
}
