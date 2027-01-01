import descriptions from './descriptions.json' with { type: 'json' }
import agendaCard from './packages/agenda/card.json' with { type: 'json' }
import agendaManifest from './packages/agenda/manifest.json' with { type: 'json' }
import triagemEmailCard from './packages/triagem-email/card.json' with { type: 'json' }
import triagemEmailManifest from './packages/triagem-email/manifest.json' with { type: 'json' }
import contasEGastosCard from './packages/contas-e-gastos/card.json' with { type: 'json' }
import contasEGastosManifest from './packages/contas-e-gastos/manifest.json' with { type: 'json' }
import treinoCard from './packages/treino/card.json' with { type: 'json' }
import treinoManifest from './packages/treino/manifest.json' with { type: 'json' }
import alimentacaoCard from './packages/alimentacao/card.json' with { type: 'json' }
import alimentacaoManifest from './packages/alimentacao/manifest.json' with { type: 'json' }
import estudosCard from './packages/estudos/card.json' with { type: 'json' }
import estudosManifest from './packages/estudos/manifest.json' with { type: 'json' }
import escritaEIdeiasCard from './packages/escrita-e-ideias/card.json' with { type: 'json' }
import escritaEIdeiasManifest from './packages/escrita-e-ideias/manifest.json' with { type: 'json' }
import comprasCard from './packages/compras/card.json' with { type: 'json' }
import comprasManifest from './packages/compras/manifest.json' with { type: 'json' }
import casaCard from './packages/casa/card.json' with { type: 'json' }
import casaManifest from './packages/casa/manifest.json' with { type: 'json' }
import viagensCard from './packages/viagens/card.json' with { type: 'json' }
import viagensManifest from './packages/viagens/manifest.json' with { type: 'json' }
import clientesCard from './packages/clientes/card.json' with { type: 'json' }
import clientesManifest from './packages/clientes/manifest.json' with { type: 'json' }
import recursosHumanosCard from './packages/recursos-humanos/card.json' with { type: 'json' }
import recursosHumanosManifest from './packages/recursos-humanos/manifest.json' with { type: 'json' }

// Keep the two daily check-ins together at the top of the picker.
export const everydayPackages = [
  { manifest: agendaManifest, card: agendaCard, descriptions: descriptions['agenda'] },
  {
    manifest: triagemEmailManifest,
    card: triagemEmailCard,
    descriptions: descriptions['triagem-email'],
  },
  {
    manifest: contasEGastosManifest,
    card: contasEGastosCard,
    descriptions: descriptions['contas-e-gastos'],
  },
  { manifest: treinoManifest, card: treinoCard, descriptions: descriptions['treino'] },
  {
    manifest: alimentacaoManifest,
    card: alimentacaoCard,
    descriptions: descriptions['alimentacao'],
  },
  { manifest: estudosManifest, card: estudosCard, descriptions: descriptions['estudos'] },
  {
    manifest: escritaEIdeiasManifest,
    card: escritaEIdeiasCard,
    descriptions: descriptions['escrita-e-ideias'],
  },
  { manifest: comprasManifest, card: comprasCard, descriptions: descriptions['compras'] },
  { manifest: casaManifest, card: casaCard, descriptions: descriptions['casa'] },
  { manifest: viagensManifest, card: viagensCard, descriptions: descriptions['viagens'] },
  { manifest: clientesManifest, card: clientesCard, descriptions: descriptions['clientes'] },
  {
    manifest: recursosHumanosManifest,
    card: recursosHumanosCard,
    descriptions: descriptions['recursos-humanos'],
  },
]
