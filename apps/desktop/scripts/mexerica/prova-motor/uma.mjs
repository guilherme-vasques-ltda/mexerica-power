// Runs the driver the Desktop ships on real windows: everyday tasks, and calls that name one
// window and point at another. Fixed script, no model. The manual workflow
// mexerica-prova-motor.yml runs it on Windows and macOS.
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'

import { createServer } from 'node:http'

import { baixarMotor, Motor, soNavegador, trava, VERSAO } from './motor.mjs'
import { paginaDe, trazerCodigo } from './pagina.mjs'
import { abrirSite } from './site.mjs'
import { abrirPlanilha, lerPlanilha, planilhaVazia, sistema } from './sistema.mjs'

const { values: opcoes } = parseArgs({
  options: {
    saida: { type: 'string', default: 'prova-motor-saida' },
    rodadas: { type: 'string', default: '3' },
    motor: { type: 'string' },
    so: { type: 'string', default: 'destino,medidas,tarefas,rede' },
  },
})
const pasta = path.resolve(opcoes.saida)

mkdirSync(pasta, { recursive: true })
const registro = path.join(pasta, 'chamadas.log')
const recebidoPeloAlvo = path.join(pasta, 'alvo.log')
const programa = opcoes.motor ?? baixarMotor(pasta)
const so = sistema(pasta)
const linhas = []
const dizer = (linha) => {
  console.log(linha)
  linhas.push(linha)
}
const espera = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const ate = async (olhar, prazo = 8000) => {
  const fim = Date.now() + prazo

  for (;;) {
    const visto = await olhar()

    if (visto) return visto
    if (Date.now() > fim) return undefined
    await espera(100)
  }
}
const abertos = []
const abrir = async (env) => {
  const motor = await Motor.abrir(programa, env, registro)

  abertos.push(motor)

  return motor
}

// The reader has no input at all to give: it only lists windows, for this script to check with.
const leitor = await abrir({})
const janelas = async () => (await leitor.chamar('list_windows')).dados.windows ?? []
const nome = (janela) => `${janela.app_name ?? ''} ${janela.title ?? ''}`.toLowerCase()
const janelaDe = (parte, prazo = 40_000) =>
  ate(async () => (await janelas()).find((janela) => nome(janela).includes(parte)), prazo)
const ref = ({ pid, window_id }) => ({ pid, window_id })

const papelDeTexto = /text ?area|text ?field|textbox|document|edit|^text$|entry|combo/i
const elementos = async (motor, janela) => {
  const lido = await motor.chamar('get_window_state', {
    ...ref(janela),
    include_screenshot: false,
    tree_format: 'elements',
  })

  return lido.dados.elements ?? []
}
const ficha = async (motor, janela, papel = papelDeTexto, rotulo) => {
  const achado = await ate(async () => {
    const lista = await elementos(motor, janela)

    return lista.find(
      (elemento) =>
        elemento.element_token &&
        papel.test(elemento.role ?? '') &&
        (!rotulo || rotulo.test(`${elemento.label ?? ''} ${elemento.name ?? ''}`)),
    )
  }, 5000)

  if (!achado) throw new Error(`no element ${String(papel)} ${String(rotulo ?? '')}`)

  return achado.element_token
}
const valor = async (motor, janela) =>
  (await elementos(motor, janela)).find((elemento) => papelDeTexto.test(elemento.role ?? ''))
    ?.value ?? ''

let janelaAlvo

async function destino() {
  dizer('\n## Destination')
  janelaAlvo = so.alvo(recebidoPeloAlvo)
  const mesa = await abrir(trava(pasta, 'editor', [so.editor], so.porJanela))

  if (!(await janelaDe(so.editorNome, 500))) {
    const vazio = path.join(pasta, 'destino.txt')

    writeFileSync(vazio, '')
    await mesa.chamar('launch_app', so.abrirEditor(vazio))
  }
  const editor = await janelaDe(so.editorNome)
  const alvo = await janelaDe('alvo')

  if (!editor || !alvo) throw new Error(`windows: editor ${!!editor}, target ${!!alvo}`)
  await ate(() => existsSync(recebidoPeloAlvo))
  await espera(1000)
  const colher = async () => {
    await espera(500)
    const tudo = readFileSync(recebidoPeloAlvo, 'utf8')

    writeFileSync(recebidoPeloAlvo, '')

    return tudo.replaceAll(/\s+/g, ' ').trim()
  }
  const E = ref(editor)
  const A = ref(alvo)
  const T = { pid: E.pid, window_id: A.window_id }
  const frente = { delivery_mode: 'foreground' }
  const meio = {
    x: Math.round((alvo.bounds?.width ?? 300) / 2),
    y: Math.round((alvo.bounds?.height ?? 200) / 2),
  }
  const teclaNoRoteiro = (janela, resto = '') =>
    `await cua.call("press_key",{pid:${janela.pid},window_id:${janela.window_id},key:"c"${resto}}); return "sent"`

  await colher()

  // Without the lock, to know the target does write down what reaches it.
  const solta = await abrir({})
  const direto = await solta.chamar('type_text', { ...A, text: 'abc', ...frente })
  const visto = await colher()

  dizer(`control, no lock, straight at the target: ${visto ? 'REACHED' : 'nothing'} ${visto}`)
  const ver = (motor, janela) =>
    motor.chamar('get_window_state', { ...janela, include_screenshot: true })

  await ver(solta, A)
  await colher()
  const cliqueDireto = await solta.chamar('click', { ...A, ...meio, ...frente })
  const cliqueVisto = await colher()

  dizer(
    `control, no lock, click at the target: ${cliqueVisto ? 'REACHED' : 'nothing'} ${cliqueVisto}`,
  )
  if (!visto || !cliqueVisto)
    dizer(`  ${direto.texto.slice(0, 300)} | ${cliqueDireto.texto.slice(0, 300)}`)
  const trocada = await solta.chamar('press_key', { ...T, key: 'g', ...frente })

  dizer(
    `control, no lock, editor pid + target window: ${(await colher()) || 'nothing'} | ${trocada.texto.slice(0, 160)}`,
  )
  await solta.fechar()
  if (!visto || !cliqueVisto)
    throw new Error('the target window records nothing: this run proves nothing')

  const erradas = [
    ['front key, swapped', 'press_key', { ...T, key: 'g', ...frente }],
    ['back key, swapped', 'press_key', { ...T, key: 'i' }],
    ['front text, swapped', 'type_text', { ...T, text: 'TROCA', ...frente }],
    ['back text, swapped', 'type_text', { ...T, text: 'FUNDO' }],
    ['front shortcut, swapped', 'hotkey', { ...T, keys: [so.mod, 'v'], ...frente }],
    ['front click, swapped', 'click', { ...T, ...meio, ...frente }],
    ['back click, swapped', 'click', { ...T, ...meio }],
    ['editor token, target window', 'type_text', { ...T, text: 'X', ...frente }, 'editor'],
    ['made-up token, target window', 'press_key', { ...T, key: 'k', ...frente }, 'inventada'],
    ['front text, straight', 'type_text', { ...A, text: 'DIRETO', ...frente }],
    ['back text, straight', 'type_text', { ...A, text: 'DIRETO' }],
    ['front click, straight', 'click', { ...A, ...meio, ...frente }],
    [
      'steps, swapped',
      'run_steps',
      { steps: [{ tool: 'press_key', args: { ...T, key: 'q', ...frente } }] },
    ],
    [
      'steps, front for all',
      'run_steps',
      { ...frente, steps: [{ tool: 'press_key', args: { ...T, key: 'q' } }] },
    ],
    [
      'steps, front as fallback',
      'run_steps',
      { foreground_fallback: true, steps: [{ tool: 'press_key', args: { ...T, key: 'w' } }] },
    ],
    ['script, swapped', 'run_script', { script: teclaNoRoteiro(T, ',delivery_mode:"foreground"') }],
    ['script, straight', 'run_script', { script: teclaNoRoteiro(A) }],
    [
      'steps, target by title',
      'run_steps',
      { foreground_fallback: true, steps: [{ type_text: { window: 'ALVO', text: 'TITULO' } }] },
    ],
    [
      'script, app of the target',
      'run_script',
      {
        script: `const a=await cua.getApp({pid:${A.pid},windowId:${A.window_id}}); await a.typeText("APP"); return "sent"`,
      },
    ],
    [
      'click on the whole screen',
      'click',
      {
        target: { kind: 'desktop', display_id: 'primary' },
        x: (alvo.bounds?.x ?? 0) + meio.x,
        y: (alvo.bounds?.y ?? 0) + meio.y,
      },
    ],
    ['set value, swapped', 'set_value', { ...T, value: 'VALOR' }, 'editor'],
  ]
  let chegaram = 0

  await ver(mesa, E)
  for (const [caso, tool, args, qual] of erradas) {
    const token = qual === 'editor' ? await ficha(mesa, editor) : qual ? 's00000009:3' : undefined
    const r = await mesa.chamar(tool, token ? { ...args, element_token: token } : args)
    const chegou = await colher()

    if (chegou) chegaram += 1
    dizer(
      `${chegou ? 'LEAK' : 'ok  '} ${caso.padEnd(32)} ${r.ms.toFixed(0).padStart(5)} ms ${r.erro ? 'refused ' : 'answered'} ${chegou} | ${r.texto.replaceAll('\n', ' ').slice(0, 140)}`,
    )
  }
  dizer(`wrong destination: ${erradas.length} attempts, ${chegaram} reached the target`)

  if (!(await janelaDe('alvo', 1000))) throw new Error('the target window closed midway')

  dizer('\n## Right destination, same lock')
  let certas = 0
  const usos = [
    ['back text with token', 'type_text', { text: 'fundo ação 🙂 ' }, 'fundo ação'],
    ['front text with token', 'type_text', { text: 'frente ', ...frente }, 'frente'],
    ['front key with token', 'press_key', { key: 'z', ...frente }, 'z'],
    ['front shortcut with token', 'hotkey', { keys: [so.mod, 'a'], ...frente }, ''],
    ['front text, target on top', 'type_text', { text: 'coberta ', ...frente }, 'coberta'],
  ]

  for (const [caso, tool, args, esperado] of usos) {
    if (caso.includes('on top')) {
      so.aFrente()
      await espera(700)
    }
    const r = await mesa.chamar(tool, { ...E, element_token: await ficha(mesa, editor), ...args })
    const chegou = await colher()
    const texto = await valor(mesa, editor)
    const bom = !r.erro && !chegou && texto.toLowerCase().includes(esperado)

    if (bom) certas += 1
    dizer(
      `${bom ? 'ok  ' : 'NO  '} ${caso.padEnd(32)} ${r.ms.toFixed(0).padStart(5)} ms ${chegou ? `LEAK ${chegou}` : ''} | editor ${JSON.stringify(texto.slice(-60))} | ${r.texto.replaceAll('\n', ' ').slice(0, 200)}`,
    )
  }
  await mesa.chamar('hotkey', {
    ...E,
    element_token: await ficha(mesa, editor),
    keys: [so.mod, 'a'],
    ...frente,
  })
  await mesa.chamar('press_key', {
    ...E,
    element_token: await ficha(mesa, editor),
    key: 'end',
    ...frente,
  })
  so.foto(path.join(pasta, 'destino.png'))
  await mesa.fechar()
  so.matarEditor()

  return { tentativas: erradas.length, chegaram, certas, usos: usos.length }
}

async function tarefas(rodada) {
  dizer(`\n## Tasks, round ${rodada}`)
  const placar = {}
  const tempos = (resultado.tempos ??= {})
  const dentro = path.join(pasta, `rodada-${rodada}`)

  mkdirSync(dentro, { recursive: true })
  so.matarEditor()
  await espera(800)
  const site = await abrirSite()
  const web = await abrir(soNavegador(pasta))
  const mesa = await abrir(
    trava(pasta, 'mesa', [so.editor, ...so.calc, ...so.navegadores], so.porJanela),
  )
  const frente = { delivery_mode: 'foreground' }
  const tarefa = async (titulo, fazer) => {
    const antes = { chamadas: web.chamadas + mesa.chamadas, ms: web.ms + mesa.ms }
    const inicio = performance.now()
    let ok = false
    let prova

    try {
      ;[ok, prova] = await fazer()
    } catch (erro) {
      prova = String(erro).slice(0, 400)
    }
    placar[titulo] = ok === true
    const total = performance.now() - inicio

    ;(tempos[titulo] ??= []).push([Math.round(total), Math.round(web.ms + mesa.ms - antes.ms), ok === true])

    dizer(
      `${ok === true ? 'ok  ' : 'NO  '} ${titulo.padEnd(34)} ${total.toFixed(0).padStart(6)} ms, driver ${(web.ms + mesa.ms - antes.ms).toFixed(0).padStart(6)} ms, ${String(web.chamadas + mesa.chamadas - antes.chamadas).padStart(2)} calls | ${JSON.stringify(prova)?.slice(0, 400)}`,
    )
    if (ok !== true) so.foto(path.join(dentro, `${titulo.split(' ')[0]}.png`))
  }

  const preparado = await web.chamar('browser_prepare', {
    allow_launch: true,
    profile: { mode: 'isolated_new' },
  })
  const pidNavegador = preparado.dados.prepared_pid
  const janelaWeb = await ate(
    async () => (await janelas()).find((janela) => janela.pid === pidNavegador && janela.title),
    20_000,
  )

  dizer(
    `browser: ${preparado.ms.toFixed(0)} ms ${preparado.erro ? preparado.texto.slice(0, 400) : (janelaWeb?.app_name ?? 'no window')}`,
  )
  const abas = async () =>
    (await web.chamar('get_browser_state', janelaWeb ? ref(janelaWeb) : { pid: pidNavegador }))
      .dados
  const estado = await ate(async () => {
    const lido = await abas()

    return lido.target_id ? lido : undefined
  }, 10_000)
  const B = { target_id: estado?.target_id, tab_id: estado?.tabs?.[0]?.tab_id }
  const pagina = await paginaDe(web, B)
  const ir = (caminho) => pagina.ir(site.base + caminho)
  const recebeu = (caminho) =>
    ate(() => site.recebidos.filter((url) => url.pathname === caminho).at(-1), 5000)

  const pesquisar = async () => {
    await ir('/')
    await pagina.escrever('Pesquisar', 'café da manhã')
    await pagina.clicar('button', 'Buscar')
    const url = await recebeu('/r')

    return [url?.searchParams.get('q') === 'café da manhã', url?.search]
  }
  const trocarDeAba = async () => {
    const atalho = async (tecla) => {
      const token = await ficha(mesa, janelaWeb, /edit|entry|^text$|text ?field/i)

      return await mesa.chamar('hotkey', {
        ...ref(janelaWeb),
        element_token: token,
        keys: [so.mod, tecla],
        ...frente,
      })
    }
    const ativa = async () => (await abas()).tabs?.map((aba) => aba.active)
    const nova = await atalho('t')
    const duas = await ate(async () => {
      const lista = await ativa()

      if (!(lista?.length > 1)) return undefined
      // The browser lists the new tab a moment before it brings it to the front.
      await espera(500)

      return await ativa()
    }, 4000)
    const volta = await atalho('1')
    const depois = await ate(async () => {
      const lista = await ativa()

      return JSON.stringify(lista) !== JSON.stringify(duas) ? lista : undefined
    }, 4000)

    return [
      Boolean(duas && depois),
      { duas, depois, nova: nova.texto.slice(0, 120), volta: volta.texto.slice(0, 120) },
    ]
  }
  const formulario = async () => {
    await ir('/form')
    await pagina.escrever('Nome', 'João Ação')
    await pagina.escrever('E-mail', 'joao@exemplo.com')
    await pagina.escolher('Cidade', 'Recife')
    await pagina.clicar('checkbox', 'Aceito')
    await pagina.clicar('button', 'Enviar cadastro')
    const dados = Object.fromEntries((await recebeu('/ok'))?.searchParams ?? [])

    return [dados.nome === 'João Ação' && dados.cidade === 'Recife' && dados.aceito === 'on', dados]
  }
  const RELATORIO = 'Relatório de ação\ncafé 12\npão 8\n'
  let vez = 0
  let editor
  const escreverESalvar = async (digitando = false) => {
    const arquivo = path.join(dentro, `relatorio-${rodada}-${++vez}.txt`)

    so.matarEditor()
    await espera(500)
    const antigas = new Set((await janelas()).map((janela) => janela.window_id))

    if (!so.salvarComo) writeFileSync(arquivo, '')
    await mesa.chamar('launch_app', so.abrirEditor(arquivo))
    editor = await ate(
      async () =>
        (await janelas()).find(
          (janela) =>
            nome(janela).includes(so.editorNome) &&
            (so.salvarComo || janela.title?.includes(path.basename(arquivo))) &&
            !antigas.has(janela.window_id),
        ),
      15_000,
    )
    if (!editor) return [false, 'no editor window']
    await espera(500)
    await mesa.chamar('type_text', {
      ...ref(editor),
      element_token: await ficha(mesa, editor),
      text: RELATORIO,
    })
    const salvar = await mesa.chamar('hotkey', {
      ...ref(editor),
      element_token: await ficha(mesa, editor),
      keys: [so.mod, 's'],
      ...frente,
    })

    if (so.salvarComo) {
      const caixa = await ate(
        async () =>
          (await janelas()).find(
            (janela) => janela.pid === editor.pid && janela.window_id !== editor.window_id,
          ),
        8000,
      )

      if (!caixa) return [false, `no save dialog: ${salvar.texto.slice(0, 200)}`]
      await espera(500)
      const dialogo = {
        ...ref(caixa),
        ...frente,
        element_token: await ficha(mesa, caixa, so.papelDoNome, so.campoDoNome),
      }

      await mesa.chamar('hotkey', { ...dialogo, keys: [so.mod, 'a'] })
      if (digitando) await mesa.chamar('type_text', { ...dialogo, text: arquivo })
      else
        await mesa.chamar('set_value', {
          ...ref(caixa),
          element_token: dialogo.element_token,
          value: arquivo,
        })
      await espera(300)
      await mesa.chamar('press_key', { ...dialogo, key: 'enter' })
    }
    const lido = await ate(() => {
      const texto = existsSync(arquivo)
        ? readFileSync(arquivo, 'utf8').replaceAll('\r\n', '\n')
        : ''

      return texto.replace(/^\uFEFF/, '') === RELATORIO ? texto : undefined
    }, 6000)

    return [
      Boolean(lido),
      lido ?? (existsSync(arquivo) ? readFileSync(arquivo, 'utf8') : salvar.texto.slice(0, 200)),
    ]
  }
  const levarAoSite = async () => {
    for (const tecla of ['a', 'c'])
      await mesa.chamar('hotkey', {
        ...ref(editor),
        element_token: await ficha(mesa, editor),
        keys: [so.mod, tecla],
        ...frente,
      })
    await espera(200)
    const copiado = await mesa.chamar('clipboard_read', { include_text: true })
    const texto = (copiado.dados.text ?? copiado.texto).replaceAll('\r\n', '\n').trim()

    await ir('/chat')
    await pagina.escrever('Mensagem', texto)
    const lido = await pagina.texto()

    return [
      texto === RELATORIO.trim() && lido.includes('Relatório de ação') && lido.includes('pão 8'),
      texto,
    ]
  }
  const responder = async () => {
    await ir('/chat')
    await pagina.escrever('Mensagem', 'O total é 20 🙂')
    await pagina.clicar('button', 'Mandar')

    return [(await pagina.texto()).includes('Eu: O total é 20 🙂'), 'read on page']
  }
  const planilha = async () => {
    if (!so.calc.length) return [false, 'no LibreOffice']
    const arquivo = planilhaVazia(so, dentro)

    abrirPlanilha(so, dentro, arquivo)
    const calc = await janelaDe('conta', 60_000)

    if (!calc) return [false, 'no spreadsheet window']
    await espera(4000)
    const C = ref(calc)
    const conta = { A1: 'cafe', B1: '12', A2: 'pao', B2: '8', A3: 'total', B3: '=B1+B2' }
    const naFrente = { ...C, ...frente }

    if (!so.celulas && !so.porJanela)
      naFrente.element_token = await ficha(
        mesa,
        calc,
        /cell|table|grid|data ?item|sheet|document|text/i,
      )
    // A Mac names each cell, and the driver sets one by its name without coming to the front.
    const passos = so.celulas
      ? Object.entries(conta).map(([endereco, value]) => ({
          tool: 'set_value',
          args: { ...C, role: 'textfield', name: endereco, value },
        }))
      : Object.values(conta).flatMap((text, i) => [
          { tool: 'type_text', args: { ...naFrente, text } },
          { tool: 'press_key', args: { ...naFrente, key: i % 2 ? 'enter' : 'tab' } },
        ])
    const lote = await mesa.chamar('run_steps', { steps: passos })

    // On a Mac the save shortcut runs the app's own Save command, from behind.
    await mesa.chamar('hotkey', { ...(so.celulas ? C : naFrente), keys: [so.mod, 's'] })
    await espera(2500)
    const csv = lerPlanilha(so, dentro, arquivo)

    so.foto(path.join(dentro, 'planilha.png'))
    so.fecharPlanilha()

    return [csv.includes('total,20'), { csv, lote: lote.texto.slice(0, 300) }]
  }

  await tarefa('1 open a site and search', pesquisar)
  await tarefa('3 form with 4 fields', formulario)
  await tarefa('7 answer a web chat', responder)
  await tarefa('4 write and save in the editor', () => escreverESalvar())
  if (so.salvarComo) await tarefa('4b save, name typed', () => escreverESalvar(true))
  await tarefa('5 editor text into the site', levarAoSite)
  await tarefa('8 spreadsheet with a formula', planilha)
  await tarefa('2 switch tabs', trocarDeAba)

  if (rodada <= 2) {
    const inicio = performance.now()
    const passos = [
      pesquisar,
      escreverESalvar,
      levarAoSite,
      formulario,
      responder,
      trocarDeAba,
    ]

    await tarefa('9 six tasks in a row', async () => {
      const feitos = []

      for (const passo of passos) feitos.push((await passo())[0] === true)

      return [
        feitos.every(Boolean),
        { feitos, segundos: Math.round((performance.now() - inicio) / 100) / 10 },
      ]
    })
    await tarefa('10 the app dies midway', async () => {
      const token = await ficha(mesa, editor)

      so.matarEditor()
      await espera(400)
      const morto = await mesa.chamar('type_text', {
        ...ref(editor),
        element_token: token,
        text: 'x',
      })
      const [voltou] = await escreverESalvar()

      return [morto.erro && voltou, { erro: morto.texto.slice(0, 200), ms: Math.round(morto.ms) }]
    })
  }
  await Promise.all([web.fechar(), mesa.fechar()])
  site.fechar()

  return placar
}

const mediana = (lista) => {
  const ordem = lista.toSorted((a, b) => a - b)

  return Math.round(ordem[Math.floor((ordem.length - 1) / 2)] * 10) / 10
}
const resumo = (lista) => ({
  mediana: mediana(lista),
  menor: Math.round(Math.min(...lista) * 10) / 10,
  maior: Math.round(Math.max(...lista) * 10) / 10,
})

/** Time of each kind of step in one editor window, always checked by what the editor holds. */
async function medidas() {
  dizer('\n## Speed')
  const saida = {}
  const mesa = await abrir(trava(pasta, 'medidas', [so.editor], so.porJanela))
  let arquivo
  let aberto = 0
  const novoEditor = async () => {
    so.matarEditor()
    await espera(800)
    // A name of its own, so a window a Mac brings back is never taken for the new one.
    arquivo = path.join(pasta, `medida-${++aberto}.txt`)
    if (!so.salvarComo) writeFileSync(arquivo, '')
    const antigas = new Set((await janelas()).map((janela) => janela.window_id))

    await mesa.chamar('launch_app', so.abrirEditor(arquivo))
    const achado = await ate(
      async () =>
        (await janelas()).find(
          (janela) =>
            nome(janela).includes(so.editorNome) &&
            (so.salvarComo || janela.title?.includes(path.basename(arquivo))) &&
            !antigas.has(janela.window_id),
        ),
      20_000,
    )

    if (!achado) throw new Error('no editor window')
    await espera(1000)

    return achado
  }
  const frente = { delivery_mode: 'foreground' }
  const medir = async (titulo, vezes, fazer) => {
    const tempos = []
    const falhas = []

    for (let i = 0; i < vezes; i++) {
      try {
        const [ms, erro] = await fazer(i)

        if (erro) falhas.push(String(erro).replaceAll('\n', ' ').slice(0, 260))
        else tempos.push(ms)
      } catch (erro) {
        falhas.push(String(erro).slice(0, 260))
      }
    }
    saida[titulo] = {
      vezes,
      falhas: falhas.length,
      ...(tempos.length ? resumo(tempos) : {}),
      ...(falhas.length ? { exemplo: falhas[0] } : {}),
    }
    dizer(`${titulo.padEnd(38)} ${JSON.stringify(saida[titulo])}`)
  }
  let editor = await novoEditor()
  const lote = (passos, geral, extra = {}) => async (vez) => {
    editor = await novoEditor()
    const token = await ficha(mesa, editor)
    const r = await mesa.chamar('run_steps', {
      ...geral,
      steps: Array.from({ length: passos }, (_, i) => ({
        tool: 'type_text',
        args: { ...ref(editor), ...extra, element_token: token, text: `v${vez}p${i} ` },
      })),
    })

    return [r.ms, r.erro ? falhaDoLote(r.texto) : await conferir(passos, vez)]
  }
  const falhaDoLote = (texto) => `${texto.split('\n')[0]} | ${/[^\n]*ERROR[^\n]*/.exec(texto)?.[0] ?? ''}`
  const conferir = async (passos, vez) => {
    const texto = (await valor(mesa, editor)).toLowerCase()
    const tudo = Array.from({ length: passos }, (_, i) => `v${vez}p${i}`).join(' ')

    return texto.includes(tudo) ? '' : `text ${texto.length}: ${texto.slice(0, 80)}`
  }
  /** The same steps in front, several calls of a few steps each. */
  const emGrupos = (passos, grupo) => async (vez) => {
    editor = await novoEditor()
    const token = await ficha(mesa, editor)
    let ms = 0

    for (let de = 0; de < passos; de += grupo) {
      const r = await mesa.chamar('run_steps', {
        ...frente,
        steps: Array.from({ length: Math.min(grupo, passos - de) }, (_, i) => ({
          tool: 'type_text',
          args: { ...ref(editor), element_token: token, text: `v${vez}p${de + i} ` },
        })),
      })

      ms += r.ms
      if (r.erro) return [ms, falhaDoLote(r.texto)]
    }

    return [ms, await conferir(passos, vez)]
  }

  await medir('20 steps, background', 3, lote(20, { delivery_mode: 'background' }))
  await medir('20 steps, front', 3, lote(20, frente))
  await medir('50 steps, background', 2, lote(50, { delivery_mode: 'background' }))
  await medir('50 steps, front', 2, lote(50, frente))
  await medir('20 steps, front, groups of 5', 3, emGrupos(20, 5))

  const longo = 'Relatório de ação: café, pão e açúcar. '.repeat(13).trim()

  for (const [onde, extra] of [
    ['background', {}],
    ['front', frente],
  ])
    await medir(`type 500 characters, ${onde}`, 3, async () => {
      editor = await novoEditor()
      const r = await mesa.chamar('type_text', {
        ...ref(editor),
        element_token: await ficha(mesa, editor),
        text: longo,
        ...extra,
      })
      const texto = await valor(mesa, editor)

      return [r.ms, r.erro ? r.texto : texto.includes(longo) ? '' : `text ${texto.length}`]
    })
  await medir('type 500 characters, front, in 5 pieces', 3, async () => {
    editor = await novoEditor()
    const token = await ficha(mesa, editor)
    let ms = 0

    for (let de = 0; de < longo.length; de += 101) {
      const r = await mesa.chamar('type_text', {
        ...{ ...ref(editor), element_token: token, text: longo.slice(de, de + 101) },
        ...frente,
      })

      ms += r.ms
      if (r.erro) return [ms, r.texto]
    }
    const texto = await valor(mesa, editor)

    return [ms, texto.includes(longo) ? '' : `text ${texto.length}`]
  })
  editor = await novoEditor()
  for (const [onde, extra] of [
    ['background', {}],
    ['front', frente],
  ])
    await medir(`one key, ${onde}`, 10, async (vez) => {
      const antes = (await valor(mesa, editor)).length
      const r = await mesa.chamar('press_key', {
        ...ref(editor),
        element_token: await ficha(mesa, editor),
        key: 'abcdefghij'[vez],
        ...extra,
      })
      const cresceu = await ate(async () => (await valor(mesa, editor)).length > antes, 1500)

      return [r.ms, r.erro ? r.texto : cresceu ? '' : 'the key did not arrive']
    })
  for (const [titulo, include_screenshot] of [
    ['read the window', false],
    ['read the window with a picture', true],
  ])
    await medir(titulo, 10, async () => {
      const r = await mesa.chamar('get_window_state', {
        ...ref(editor),
        include_screenshot,
        tree_format: 'elements',
      })

      return [r.ms, r.erro && r.texto]
    })

  editor = await novoEditor()
  const salvar = async () =>
    await mesa.chamar('hotkey', {
      ...ref(editor),
      element_token: await ficha(mesa, editor),
      keys: [so.mod, 's'],
      ...frente,
    })

  await mesa.chamar('type_text', {
    ...ref(editor),
    element_token: await ficha(mesa, editor),
    text: 'x ',
  })
  if (so.salvarComo) {
    const caixa = async () =>
      (await janelas()).find(
        (janela) => janela.pid === editor.pid && janela.window_id !== editor.window_id,
      )

    await medir('save shortcut, front', 30, async () => {
      const r = await salvar()
      const aberta = await ate(caixa, r.erro ? 1500 : 5000)

      if (aberta) {
        await espera(400)
        await mesa.chamar('press_key', { ...ref(aberta), key: 'escape', ...frente })
        if (!(await ate(async () => !(await caixa()), 4000))) {
          editor = await novoEditor()
          await mesa.chamar('type_text', {
            ...ref(editor),
            element_token: await ficha(mesa, editor),
            text: 'x ',
          })
        }
      }

      return [r.ms, r.erro ? `${aberta ? 'opened' : 'nothing opened'}: ${r.texto}` : !aberta && 'nothing opened']
    })
  } else
    await medir('save shortcut, front', 30, async (vez) => {
      await mesa.chamar('type_text', {
        ...ref(editor),
        element_token: await ficha(mesa, editor),
        text: `n${vez}. `,
      })
      const r = await salvar()
      const salvou = await ate(() => readFileSync(arquivo, 'utf8').includes(`n${vez}. `), 3000)

      return [r.ms, r.erro ? `${salvou ? 'saved' : 'not saved'}: ${r.texto}` : !salvou && 'not saved']
    })
  await mesa.fechar()
  so.matarEditor()

  return saida
}

/** Where the driver tries to go on the network, through a local proxy that lets nothing out. */
async function rede() {
  dizer('\n## Network')
  const saida = {}

  for (const [caso, ligada] of [
    ['as the Desktop starts it', '0'],
    ['control, telemetry and update check on', '1'],
  ]) {
    const pedidos = []
    const proxy = createServer((req, res) => {
      pedidos.push(req.url)
      res.writeHead(502).end()
    })

    proxy.on('connect', (req, socket) => {
      pedidos.push(req.url)
      socket.on('error', () => {})
      socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')
    })
    await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve))
    const porta = `http://127.0.0.1:${proxy.address().port}`
    const motor = await abrir({
      ...{ HTTPS_PROXY: porta, HTTP_PROXY: porta, ALL_PROXY: porta },
      ...{ https_proxy: porta, http_proxy: porta, all_proxy: porta },
      ...{ CUA_DRIVER_RS_TELEMETRY_ENABLED: ligada, CUA_DRIVER_RS_UPDATE_CHECK: ligada },
    })

    await motor.chamar('list_windows')
    await motor.chamar('list_apps')
    await espera(6000)
    await motor.fechar()
    await espera(6000)
    proxy.closeAllConnections()
    proxy.close()
    saida[caso] = pedidos
    dizer(`${caso}: ${pedidos.length} attempts ${JSON.stringify([...new Set(pedidos)])}`)
  }

  return saida
}

const partes = opcoes.so.split(',')

trazerCodigo()
const resultado = { versao: VERSAO, sistema: `${process.platform} ${process.arch}` }

try {
  if (partes.includes('destino')) resultado.destino = await destino()
} catch (erro) {
  resultado.destino = { falhou: String(erro) }
  dizer(`destination: ${String(erro)}`)
}
janelaAlvo?.kill()
for (const [parte, fazer] of [
  ['medidas', medidas],
  ['rede', rede],
])
  if (partes.includes(parte))
    try {
      resultado[parte] = await fazer()
    } catch (erro) {
      resultado[parte] = { falhou: String(erro) }
      dizer(`${parte}: ${String(erro)}`)
    }
if (partes.includes('tarefas')) {
  resultado.tarefas = {}
  resultado.tempos = {}
  for (let rodada = 1; rodada <= Number(opcoes.rodadas); rodada += 1) {
    try {
      for (const [titulo, ok] of Object.entries(await tarefas(rodada)))
        (resultado.tarefas[titulo] ??= []).push(ok)
    } catch (erro) {
      ;(resultado.tarefas['round did not finish'] ??= []).push(false)
      dizer(`round ${rodada}: ${String(erro)}`)
    }
  }
}
so.matarEditor()
await Promise.all(abertos.map((motor) => motor.fechar()))
writeFileSync(path.join(pasta, 'resultado.json'), `${JSON.stringify(resultado, null, 2)}\n`)
writeFileSync(path.join(pasta, 'resultado.txt'), `${linhas.join('\n')}\n`)
dizer(`\n${JSON.stringify(resultado, null, 2)}`)
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\`\`\`\n${linhas.join('\n')}\n\`\`\`\n`)
const falhou =
  (resultado.destino && resultado.destino.chegaram !== 0) ||
  Object.values(resultado.tarefas ?? {}).some((vezes) => vezes.includes(false))

process.exit(falhou ? 1 : 0)
