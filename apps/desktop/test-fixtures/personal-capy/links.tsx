// Two fictitious team projects and the person's links to them, kept for the window.
import type { BridgeOp } from '../../shared/mexerica/bot-bridge'

const shop = '11111111-1111-4111-8111-111111111111'
const coop = '22222222-2222-4222-8222-222222222222'
let links = [{ source: 'captain', sourceId: 'jam_fiction_1', mexericaProject: shop }]

export const projectsBridge = (_team: string, op: { kind: string }) =>
  Promise.resolve({
    ok: true,
    value:
      op.kind === 'capabilities'
        ? { projects: 1 }
        : {
            projects: [
              { id: shop, name: 'Loja online', folder: 'Mexerica/loja' },
              { id: coop, name: 'Cooperativa', folder: 'Mexerica/coop' },
            ].map((project) => ({ ...project, repos: [], revision: 1 })),
          },
  })

export const isLinkOp = (
  op: BridgeOp,
): op is Extract<BridgeOp, { kind: 'capy-tree' | 'capy-sources' | 'capy-link' }> =>
  op.kind === 'capy-tree' || op.kind === 'capy-sources' || op.kind === 'capy-link'

export function linkAnswer(
  op: Extract<BridgeOp, { kind: 'capy-tree' | 'capy-sources' | 'capy-link' }>,
  revision: string,
  captains: { id: string; projectId: string }[],
) {
  if (op.kind === 'capy-sources')
    return { projects: [{ id: 'fictional-project', name: 'Vitrine' }], captains }
  if (op.kind === 'capy-link') {
    links = links.filter((item) => item.source !== op.source || item.sourceId !== op.sourceId)
    if (op.mexericaProject)
      links.push({
        source: op.source,
        sourceId: op.sourceId,
        mexericaProject: op.mexericaProject,
      })

    return { ok: true }
  }
  const linked = (source: string, id: string) =>
    links.find((item) => item.source === source && item.sourceId === id)

  return {
    connected: true,
    revision,
    links,
    captains: captains.flatMap((entry) => {
      const link = linked('captain', entry.id) ?? linked('project', entry.projectId)

      return link ? [{ ...entry, mexericaProject: link.mexericaProject }] : []
    }),
  }
}
