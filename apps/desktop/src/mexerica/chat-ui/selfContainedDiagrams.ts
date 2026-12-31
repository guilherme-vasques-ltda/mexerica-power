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

/** `#40;`, `&#40;` and `#lpar;` are how a diagram spells a character. */
const spelled = (source: string) =>
  source
    .replace(/&?#(x[\da-f]+|\d+);/gi, (written, code: string) => {
      const point = Number(code.toLowerCase().startsWith('x') ? `0${code}` : code)

      return point <= 0x10ffff ? String.fromCodePoint(point) : written
    })
    .replace(/[#&]lpar;/gi, '(')
    .replace(/[#&]bsol;/gi, '\\')

/** Mermaid drops some `;` before drawing, so a word may be written with them inside. */
const word = (text: string) => Array.from(text).join(';*')

/** A CSS address, or a style sheet brought in. */
const ADDRESS = new RegExp(
  `(?<![\\w-])(?:${word('url')}|(?:${word('-webkit-')};*)?${word('image-set')});*\\(|${word('@import')}`,
  'i',
)

export function needsOutsideFile(source: string): boolean {
  const text = spelled(source)

  return (
    ADDRESS.test(text) ||
    // A backslash escape spells the same words another way; `\n` is only a line break.
    /\\(?!n)/.test(text) ||
    // A picture in a node: `A@{ img: … }`.
    (text.includes('@{') && /\bimg\b/i.test(text)) ||
    // Mermaid's own marks for a spelled character, turned back into it at the end.
    /ﬂ°|¶ß/.test(text) ||
    // A directive is cut out before drawing, which joins what is on each side of it.
    /\S%%\{/.test(text) ||
    // The styles of a class also lose comments and tags, so they may call only what a colour needs.
    source
      .split('\n')
      .some((line) => /classDef[^]*?(?<!\b(?:rgba?|hsla?|var))\(/i.test(spelled(line)))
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
