// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Static CSS property allowlists, denylists & vendor alias lookup table (MEP-900).

function buildAliasMap(spec: string): Map<string, string> {
  return new Map(
    spec.split(' ').map((pair) => {
      const [from, to] = pair.split(':')

      return [from ?? '', to ?? '']
    }),
  )
}

export const CSS_PROP_ALIASES = buildAliasMap(
  'margin-start:margin-inline-start margin-end:margin-inline-end margin-before:margin-block-start margin-after:margin-block-end padding-start:padding-inline-start padding-end:padding-inline-end padding-before:padding-block-start padding-after:padding-block-end border-start:border-inline-start border-end:border-inline-end border-before:border-block-start border-after:border-block-end border-start-color:border-inline-start-color border-end-color:border-inline-end-color border-before-color:border-block-start-color border-after-color:border-block-end-color border-start-width:border-inline-start-width border-end-width:border-inline-end-width border-before-width:border-block-start-width border-after-width:border-block-end-width logical-width:inline-size logical-height:block-size max-logical-width:max-inline-size max-logical-height:max-block-size min-logical-width:min-inline-size min-logical-height:min-block-size',
)
export const OVERFLOW_SINGLE_PROPS = new Set(
  'overflow-x overflow-y overflow-inline overflow-block'.split(' '),
)
export const SAFE_DISPLAY_VALUES = new Set(
  'block inline inline-block flex inline-flex grid inline-grid table table-row table-cell table-caption table-row-group table-header-group table-footer-group list-item flow-root contents'.split(
    ' ',
  ),
)
export const SAFE_POSITION_VALUES = new Set(['static', 'relative'])
export const SAFE_BOX_DIM_KEYWORDS = new Set('auto max-content min-content fit-content'.split(' '))
export const SAFE_MAX_DIM_KEYWORDS = new Set('none max-content min-content fit-content'.split(' '))
export const SAFE_FONT_SIZE_KEYWORDS = new Set(
  'xx-small x-small small medium large x-large xx-large xxx-large'.split(' '),
)
export const UNSAFE_ALWAYS_PROPS = new Set(
  'all clip clip-path filter backdrop-filter zoom mix-blend-mode mask mask-image transform translate rotate offset text-stroke border-image box-reflect'.split(
    ' ',
  ),
)
export const UNSAFE_PROP_PREFIXES = [
  'mask-',
  'clip-',
  'offset-',
  'text-stroke-',
  'border-image-',
  'outline-',
]
export const OUT_OF_BOX_PROPS = new Set(
  'all position z-index box-shadow outline border-image box-reflect transform translate rotate scale offset filter backdrop-filter zoom mix-blend-mode'.split(
    ' ',
  ),
)
export const OUT_OF_BOX_PREFIXES = ['outline-', 'border-image-', 'offset-']
export const NONE_ONLY_PROPS = new Set([
  'contain',
  'font-size-adjust',
  'box-shadow',
  'text-decoration',
  'text-decoration-line',
  'outline',
])
export const BASE_DIM_PROPS = new Set('width height inline-size block-size'.split(' '))
export const MAX_DIM_PROPS = new Set(
  'max-width max-height max-inline-size max-block-size'.split(' '),
)
export const MIN_DIM_PROPS = new Set(
  'min-width min-height min-inline-size min-block-size'.split(' '),
)
export const OFFSET_PROPS = new Set('left right top bottom inset'.split(' '))
export const GEOMETRY_PROPS = new Set(
  'scale width height min-width min-height max-width max-height inline-size block-size min-inline-size min-block-size max-inline-size max-block-size font-size font line-height text-indent opacity'.split(
    ' ',
  ),
)
export const SENSITIVE_STYLE_PROPS = new Set(
  'display visibility content-visibility contain font-size-adjust box-shadow outline text-decoration text-decoration-line opacity all clip clip-path transform translate rotate offset text-stroke border-image box-reflect scale filter backdrop-filter mix-blend-mode mask mask-image zoom width height max-width max-height min-width min-height inline-size block-size max-inline-size max-block-size min-inline-size min-block-size font font-size line-height position z-index left right top bottom inset overflow overflow-x overflow-y overflow-inline overflow-block pointer-events text-indent color text-fill-color box-sizing'.split(
    ' ',
  ),
)
