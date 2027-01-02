// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
const SHAPE_REQUEST = /^(?:draw|sketch|trace|desenhe|desenha|trace|traça|contorne|contorna)\s+\S/iu
const POINT_REQUEST =
  /^(?:circule|circula|circle|aponta|point at|mostr[ae] onde|show me where|where do i click|onde (?:fica|está|clico))\s+\S/iu

function explicitInkRequest(text: string, grammar: RegExp) {
  return text.length <= 240 && !/[\r\n]/u.test(text) && grammar.test(text.trim())
}

export const explicitShapeRequest = (text: string) => explicitInkRequest(text, SHAPE_REQUEST)
export const explicitPointRequest = (text: string) => explicitInkRequest(text, POINT_REQUEST)
