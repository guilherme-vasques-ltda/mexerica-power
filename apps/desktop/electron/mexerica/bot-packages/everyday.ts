import agendaCard from './packages/agenda/card.json' with { type: 'json' }
import agendaFiles from './packages/agenda/files.json' with { type: 'json' }
import agendaManifest from './packages/agenda/manifest.json' with { type: 'json' }
import alimentacaoCard from './packages/alimentacao/card.json' with { type: 'json' }
import alimentacaoFiles from './packages/alimentacao/files.json' with { type: 'json' }
import alimentacaoManifest from './packages/alimentacao/manifest.json' with { type: 'json' }
import casaCard from './packages/casa/card.json' with { type: 'json' }
import casaFiles from './packages/casa/files.json' with { type: 'json' }
import casaManifest from './packages/casa/manifest.json' with { type: 'json' }
import clientesCard from './packages/clientes/card.json' with { type: 'json' }
import clientesFiles from './packages/clientes/files.json' with { type: 'json' }
import clientesManifest from './packages/clientes/manifest.json' with { type: 'json' }
import comprasCard from './packages/compras/card.json' with { type: 'json' }
import comprasFiles from './packages/compras/files.json' with { type: 'json' }
import comprasManifest from './packages/compras/manifest.json' with { type: 'json' }
import contasEGastosCard from './packages/contas-e-gastos/card.json' with { type: 'json' }
import contasEGastosFiles from './packages/contas-e-gastos/files.json' with { type: 'json' }
import contasEGastosManifest from './packages/contas-e-gastos/manifest.json' with { type: 'json' }
import escritaEIdeiasCard from './packages/escrita-e-ideias/card.json' with { type: 'json' }
import escritaEIdeiasFiles from './packages/escrita-e-ideias/files.json' with { type: 'json' }
import escritaEIdeiasManifest from './packages/escrita-e-ideias/manifest.json' with { type: 'json' }
import estudosCard from './packages/estudos/card.json' with { type: 'json' }
import estudosFiles from './packages/estudos/files.json' with { type: 'json' }
import estudosManifest from './packages/estudos/manifest.json' with { type: 'json' }
import recursosHumanosCard from './packages/recursos-humanos/card.json' with { type: 'json' }
import recursosHumanosFiles from './packages/recursos-humanos/files.json' with { type: 'json' }
import recursosHumanosManifest from './packages/recursos-humanos/manifest.json' with { type: 'json' }
import treinoCard from './packages/treino/card.json' with { type: 'json' }
import treinoFiles from './packages/treino/files.json' with { type: 'json' }
import treinoManifest from './packages/treino/manifest.json' with { type: 'json' }
import triagemEmailCard from './packages/triagem-email/card.json' with { type: 'json' }
import triagemEmailFiles from './packages/triagem-email/files.json' with { type: 'json' }
import triagemEmailManifest from './packages/triagem-email/manifest.json' with { type: 'json' }
import viagensCard from './packages/viagens/card.json' with { type: 'json' }
import viagensFiles from './packages/viagens/files.json' with { type: 'json' }
import viagensManifest from './packages/viagens/manifest.json' with { type: 'json' }

// Keep the two daily check-ins together at the top of the picker.
export const everydayPackages = [
  { manifest: agendaManifest, card: agendaCard, files: agendaFiles },
  { manifest: triagemEmailManifest, card: triagemEmailCard, files: triagemEmailFiles },
  { manifest: contasEGastosManifest, card: contasEGastosCard, files: contasEGastosFiles },
  { manifest: treinoManifest, card: treinoCard, files: treinoFiles },
  { manifest: alimentacaoManifest, card: alimentacaoCard, files: alimentacaoFiles },
  { manifest: estudosManifest, card: estudosCard, files: estudosFiles },
  { manifest: escritaEIdeiasManifest, card: escritaEIdeiasCard, files: escritaEIdeiasFiles },
  { manifest: comprasManifest, card: comprasCard, files: comprasFiles },
  { manifest: casaManifest, card: casaCard, files: casaFiles },
  { manifest: viagensManifest, card: viagensCard, files: viagensFiles },
  { manifest: clientesManifest, card: clientesCard, files: clientesFiles },
  { manifest: recursosHumanosManifest, card: recursosHumanosCard, files: recursosHumanosFiles },
]
