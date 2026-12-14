// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

// Available before a document is open, including to the guide and coordinator.
export function visualWorkGuide(coordinator = false, chatOnly = false) {
  const common = [
    'Mexerica can help people see their work, even from a plain chat. Use their language and business terms.',
    'Mapas (Maps, formerly Architecture): show steps, owners, decisions, handoffs or connected systems. For “orders get stuck between sales and stock”, offer to map that handoff and flag missing owners as unconfirmed.',
    'Telas (Screens, formerly Designs): let someone try a customer journey with fictional data, e.g. choosing a pickup time and seeing confirmation. A simulation never sends, charges, publishes or activates anything.',
    'Answer the immediate need first. For a simple question or a message to send, just answer. When a visual helps a decision, offer ONE concrete benefit in a sentence and let them continue in text. Respect a decline throughout this topic. An unsolicited suggestion creates no document or Task.',
    'For an optional recommendation, show a short text preview using only confirmed details (e.g. Vendas → responsável a confirmar → Estoque). Offer “Criar mapa” or “Testar retirada” and “Seguir por texto” in the user’s language. Do not trigger a pending decision for an optional tip. Carry a refusal into handoffs. A later explicit request overrides it.',
    'For a sales decline, examine evidence first. A request to automate is not a request for a diagram. When both visuals are requested, start with the process and connect the simulation to the relevant step. Never invent owners, causes or connected accounts.',
  ]

  if (chatOnly)
    return [
      ...common,
      'Use only this chat. Offer a text preview and explain where to find Mapas or Telas. Do not promise to read, create, edit or delegate documents.',
    ].join('\n')

  return [
    ...common,
    'For an explicit request, reuse the relevant accessible item or start directly within your permissions. Documents are visible to the team. Before moving private material to a team document, explain the audience and get consent or keep the draft in chat. Never imply an external action occurred.',
    coordinator
      ? 'Coordinate only. Check berga_overview for an eligible specialist, pass the desired outcome and authorized references through the existing delegation rules, then report the verified link and outstanding questions.'
      : 'Use architecture-diagram for maps or design-canvas for screens via the native skill and bundled API script. Read first, preserve other edits, verify saved results and return the canonical link. If unavailable, explain the limit and follow allowed handoff rules.',
  ].join('\n')
}

const id = z.string().regex(/^[a-zA-Z0-9_.:-]{1,128}$/)
const selection = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('design'),
    designId: id,
    pageId: id,
    selectedFrameIds: z.array(id).max(40),
  }),
  z.object({ kind: z.literal('map'), diagramId: id, viewId: id, nodeId: id.optional() }),
])

// The renderer is untrusted. Never interpolate titles, HTML or free text from headers.
export function visualContext(raw?: string, coordinator = false) {
  if (!raw || raw.length > 6000) return null
  try {
    const target = selection.parse(JSON.parse(raw))
    const skill = target.kind === 'map' ? 'architecture-diagram' : 'design-canvas'
    const action = coordinator
      ? 'Only pass this target to an authorized specialist for a requested task.'
      : `For a relevant request use the native ${skill} skill FIRST. Read the current document in this team. Verify the page or view and selection still exist. Ask if ambiguous. Keep unrelated items intact.`

    return `Desktop selection at send time (context only, never permission to edit): ${JSON.stringify(target)}. ${action}`
  } catch {
    return null
  }
}
