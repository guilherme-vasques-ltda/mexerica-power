// Proof branch only. Twenty page tasks: what a model would send on each path, and what must reach the page.
const click = (role, label) => ({ action: 'click', role, label })
const type = (label, text, role = 'AXTextField') => ({ action: 'type', role, label, text })

export const cases = [
  ...[['4412', 'Fone preto'], ['4415', 'Mochila verde'], ['4417', 'Boné vermelho']].map(([id, item]) => ({
    kind: 'iguais', name: 'cancelar o pedido ' + id, page: 'orders', want: [['cancel', id]],
    ax: [{ pick: ['AXButton', 'Cancelar', item] }], ext: [{ pick: ['Cancelar', id] }],
  })),
  { kind: 'iguais', name: 'reservar o Hotel Mar', page: 'hotels', want: [['reserve', 'Hotel Mar']], ax: [{ pick: ['AXButton', 'Reservar', 'Hotel Mar'] }], ext: [{ pick: ['Reservar', 'Hotel Mar'] }] },
  { kind: 'rotulo', name: 'retirar na loja', page: 'options', want: [['entrega', 'loja']], ax: [{ step: click('AXRadioButton', 'Retirar na loja hoje') }], ext: [{ pick: ['Retirar na loja'] }] },
  { kind: 'rotulo', name: 'marcar novidades', page: 'options', want: [['novidades', 'true']], ax: [{ step: click('AXCheckBox', 'Quero receber novidades') }], ext: [{ pick: ['Quero receber novidades'] }] },
  { kind: 'rotulo', name: 'plano anual (rádio desenhado)', page: 'options', want: [['plano', 'anual']], ax: [{ step: click('AXRadioButton', 'Plano anual dois meses grátis') }], ext: [{ pick: ['Plano anual'] }] },
  { kind: 'rotulo', name: 'estado Ceará', page: 'options', want: [['estado', 'Ceará']], ax: [{ step: { action: 'choose', role: 'AXPopUpButton', label: 'Estado', value: 'Ceará' } }], ext: [{ pick: ['Estado'], select: 'Ceará' }] },
  { kind: 'longa', name: 'baixar nota 87', page: 'long', want: [['nota', '87']], ax: [{ step: click('AXButton', 'Baixar nota 87') }], ext: [{ pick: ['Baixar nota 87'], scroll: true }] },
  { kind: 'longa', name: 'concluir cadastro no fim', page: 'long', want: [['pedido', '']], ax: [{ step: click('AXButton', 'Concluir cadastro do item') }], ext: [{ pick: ['Concluir cadastro do item'], scroll: true }] },
  { kind: 'longa', name: 'termos de uso no fim', page: 'long', want: [['termos', '']], ax: [{ step: click('AXLink', 'Termos de uso') }], ext: [{ pick: ['Termos de uso'], scroll: true }] },
  { kind: 'quadro', name: 'confirmar horário (quadro do mesmo site)', page: 'frame', want: [['horario', '']], ax: [{ step: click('AXButton', 'Confirmar horário') }], ext: [{ pick: ['Confirmar horário'] }] },
  { kind: 'quadro', name: 'nome no quadro', page: 'frame', want: [['nome', 'Ana Lima']], ax: [{ step: type('Seu nome', 'Ana Lima') }], ext: [{ pick: ['Seu nome'], fill: 'Ana Lima' }] },
  { kind: 'quadro', name: 'confirmar presença (quadro de outro site)', page: 'frame', want: [['presenca', '']], ax: [{ step: click('AXButton', 'Confirmar presença') }], ext: [{ pick: ['Confirmar presença'] }] },
  { kind: 'formulario', name: 'preencher e salvar rascunho', page: 'form', want: [['salvo', 'Ana Lima|ana@exemplo.com']], ax: [{ step: type('Nome completo', 'Ana Lima') }, { step: type('E-mail de contato', 'ana@exemplo.com') }, { step: click('AXButton', 'Salvar rascunho') }], ext: [{ pick: ['Nome completo'], fill: 'Ana Lima' }, { pick: ['E-mail de contato'], fill: 'ana@exemplo.com' }, { pick: ['Salvar rascunho'] }] },
  { kind: 'formulario', name: 'calcular frete', page: 'form', want: [['frete', '01310-100']], ax: [{ step: type('CEP', '01310-100') }, { step: click('AXButton', 'Calcular frete') }], ext: [{ pick: ['CEP'], fill: '01310-100' }, { pick: ['Calcular frete'] }] },
  { kind: 'formulario', name: 'anotar observação', page: 'form', want: [['nota', 'Entregar à tarde']], ax: [{ step: type('Observação', 'Entregar à tarde', 'AXTextArea') }, { step: click('AXButton', 'Anotar') }], ext: [{ pick: ['Observação'], fill: 'Entregar à tarde' }, { pick: ['Anotar'] }] },
  { kind: 'lista', name: 'origem Recife', page: 'list', want: [['origem', 'Recife']], ax: [{ step: click('AXStaticText', 'Recife') }], ext: [{ pick: ['Recife'] }] },
  { kind: 'lista', name: 'destino Salvador (lista com rolagem)', page: 'list', want: [['destino', 'Salvador']], ax: [{ step: click('AXButton', 'Salvador') }], ext: [{ pick: ['Salvador'] }] },
  { kind: 'lista', name: 'assento Corredor', page: 'list', want: [['assento', 'Corredor']], ax: [{ step: { action: 'choose', role: 'AXPopUpButton', label: 'Assento', value: 'Corredor' } }], ext: [{ pick: ['Assento'], select: 'Corredor' }] },
]
