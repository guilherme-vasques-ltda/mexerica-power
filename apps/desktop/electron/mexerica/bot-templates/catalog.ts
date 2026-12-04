import atendimentoAoClienteManifest from './templates/atendimento-ao-cliente/manifest.json' with { type: 'json' }
import atendimentoAoClienteCard from './templates/atendimento-ao-cliente/template.json' with { type: 'json' }
import conteudoERedesManifest from './templates/conteudo-e-redes/manifest.json' with { type: 'json' }
import conteudoERedesCard from './templates/conteudo-e-redes/template.json' with { type: 'json' }
import financasECobrancaManifest from './templates/financas-e-cobranca/manifest.json' with { type: 'json' }
import financasECobrancaCard from './templates/financas-e-cobranca/template.json' with { type: 'json' }
import mexericaGuiaManifest from './templates/mexerica-guia/manifest.json' with { type: 'json' }
import mexericaGuiaCard from './templates/mexerica-guia/template.json' with { type: 'json' }
import rotinaDoDiaManifest from './templates/rotina-do-dia/manifest.json' with { type: 'json' }
import rotinaDoDiaCard from './templates/rotina-do-dia/template.json' with { type: 'json' }
import vendasEPedidosManifest from './templates/vendas-e-pedidos/manifest.json' with { type: 'json' }
import vendasEPedidosCard from './templates/vendas-e-pedidos/template.json' with { type: 'json' }

type Manifest = {
  source: { templateId: string; version: string }
  requirements: unknown[]
  bots: { name: string }[]
}

/** The Bot templates bundled with the app, in the order the picker lists them. */
const TEMPLATES: readonly (readonly [Manifest, Record<string, unknown>])[] = [
  [mexericaGuiaManifest, mexericaGuiaCard],
  [atendimentoAoClienteManifest, atendimentoAoClienteCard],
  [financasECobrancaManifest, financasECobrancaCard],
  [vendasEPedidosManifest, vendasEPedidosCard],
  [conteudoERedesManifest, conteudoERedesCard],
  [rotinaDoDiaManifest, rotinaDoDiaCard],
]

/** Every template's card in the catalog format: the manifest's id, version and name, then its card. */
export function bundledBotTemplateCatalog() {
  return {
    templates: TEMPLATES.map(([manifest, card]) => ({
      id: manifest.source.templateId,
      version: manifest.source.version,
      name: manifest.bots[0]?.name,
      ...card,
      requirements: manifest.requirements,
    })),
  }
}

/** The template's manifest as JSON text, or undefined when no bundled template has this id. */
export function bundledBotTemplateManifest(id: string) {
  const found = TEMPLATES.find(([manifest]) => manifest.source.templateId === id)

  return found ? JSON.stringify(found[0]) : undefined
}
