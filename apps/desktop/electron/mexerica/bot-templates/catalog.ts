import atendimentoAoClienteManifest from './templates/atendimento-ao-cliente/manifest.json' with { type: 'json' }
import atendimentoAoClienteCard from './templates/atendimento-ao-cliente/template.json' with { type: 'json' }
import checagemDeSegurancaManifest from './templates/checagem-de-seguranca/manifest.json' with { type: 'json' }
import checagemDeSegurancaCard from './templates/checagem-de-seguranca/template.json' with { type: 'json' }
import conteudoERedesManifest from './templates/conteudo-e-redes/manifest.json' with { type: 'json' }
import conteudoERedesCard from './templates/conteudo-e-redes/template.json' with { type: 'json' }
import falhasDeCiManifest from './templates/falhas-de-ci/manifest.json' with { type: 'json' }
import falhasDeCiCard from './templates/falhas-de-ci/template.json' with { type: 'json' }
import financasECobrancaManifest from './templates/financas-e-cobranca/manifest.json' with { type: 'json' }
import financasECobrancaCard from './templates/financas-e-cobranca/template.json' with { type: 'json' }
import investigacaoDeBugsManifest from './templates/investigacao-de-bugs/manifest.json' with { type: 'json' }
import investigacaoDeBugsCard from './templates/investigacao-de-bugs/template.json' with { type: 'json' }
import mexericaGuiaManifest from './templates/mexerica-guia/manifest.json' with { type: 'json' }
import mexericaGuiaCard from './templates/mexerica-guia/template.json' with { type: 'json' }
import notasDeIncidenteManifest from './templates/notas-de-incidente/manifest.json' with { type: 'json' }
import notasDeIncidenteCard from './templates/notas-de-incidente/template.json' with { type: 'json' }
import passagemDePlantaoManifest from './templates/passagem-de-plantao/manifest.json' with { type: 'json' }
import passagemDePlantaoCard from './templates/passagem-de-plantao/template.json' with { type: 'json' }
import revisaoDeEntregasManifest from './templates/revisao-de-entregas/manifest.json' with { type: 'json' }
import revisaoDeEntregasCard from './templates/revisao-de-entregas/template.json' with { type: 'json' }
import rotinaDoDiaManifest from './templates/rotina-do-dia/manifest.json' with { type: 'json' }
import rotinaDoDiaCard from './templates/rotina-do-dia/template.json' with { type: 'json' }
import vendasEPedidosManifest from './templates/vendas-e-pedidos/manifest.json' with { type: 'json' }
import vendasEPedidosCard from './templates/vendas-e-pedidos/template.json' with { type: 'json' }

type Manifest = {
  source: { templateId: string; version: string }
  requirements: unknown[]
  bots: { name: string; schedules?: { key: string; name: string }[] }[]
}

/** The Bot templates bundled with the app, in the order the picker lists them. */
const TEMPLATES: readonly (readonly [Manifest, Record<string, unknown>])[] = [
  [mexericaGuiaManifest, mexericaGuiaCard],
  [atendimentoAoClienteManifest, atendimentoAoClienteCard],
  [financasECobrancaManifest, financasECobrancaCard],
  [vendasEPedidosManifest, vendasEPedidosCard],
  [conteudoERedesManifest, conteudoERedesCard],
  [rotinaDoDiaManifest, rotinaDoDiaCard],
  [revisaoDeEntregasManifest, revisaoDeEntregasCard],
  [investigacaoDeBugsManifest, investigacaoDeBugsCard],
  [falhasDeCiManifest, falhasDeCiCard],
  [checagemDeSegurancaManifest, checagemDeSegurancaCard],
  [notasDeIncidenteManifest, notasDeIncidenteCard],
  [passagemDePlantaoManifest, passagemDePlantaoCard],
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
      routines: manifest.bots[0]?.schedules?.map(({ key, name }) => ({ key, name })) ?? [],
    })),
  }
}

/** The template's manifest as JSON text, or undefined when no bundled template has this id. */
export function bundledBotTemplateManifest(id: string) {
  const found = TEMPLATES.find(([manifest]) => manifest.source.templateId === id)

  return found ? JSON.stringify(found[0]) : undefined
}
