// Runs the driver the Desktop ships on real windows: everyday tasks, and calls that name one
// window and point at another. Fixed script, no model. The manual workflow
// mexerica-prova-motor.yml runs it on Windows and macOS.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'

import { createServer } from 'node:http'

import { medicaoSegura } from './diagnostico.mjs'
import { casos } from './casos.mjs'
import { comoOBot, passou } from './maos.mjs'
import { baixarMotor, Motor, soNavegador, trava } from './motor.mjs'
import { paginaDe, trazerCodigo } from './pagina.mjs'
import { abrirSite } from './site.mjs'
import { abrirPlanilha, lerPlanilha, planilhaVazia, sistema } from './sistema.mjs'

const { values: opcoes } = parseArgs({
  options: {
    saida: { type: 'string', default: 'prova-motor-saida' },
    rodadas: { type: 'string', default: '3' },
    motor: { type: 'string' },
    so: { type: 'string', default: 'destino,causa,maos,tarefas,rede' },
    contagem: { type: 'boolean', default: false },
    fotos: { type: 'string' },
    prazo: { type: 'string', default: '330' },
    grupos: { type: 'string', default: 'menu,janelas,clique,folha,abrir' },
    executor: { type: 'string' },
    guarda: { type: 'string' },
  },
})
const pasta = path.resolve(opcoes.saida)

if (process.env.GITHUB_ACTIONS === 'true' && !opcoes.motor) {
  const { comparar } = await import('./comparar.mjs')
  process.exitCode = await comparar(pasta, Number(opcoes.rodadas))
  process.exit()
}

mkdirSync(pasta, { recursive: true })
const registro = opcoes.contagem ? undefined : path.join(pasta, 'chamadas.log')
const recebidoPeloAlvo = path.join(pasta, 'alvo.log')
const programa = opcoes.motor ?? baixarMotor(pasta)
const partes = opcoes.so.split(',')
const diagnostico = partes.includes('diagnostico') ? {} : null
const so = sistema(pasta)
if (opcoes.contagem && !opcoes.fotos) so.foto = () => {}
const linhas = []
const dizer = (linha) => {
  if (opcoes.contagem) return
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
const navegadoresNovos = new Set()
/** Every time the driver was asked to open a file, and why it refused. */
const aberturas = { pedidas: 0, recusadas: 0, motivo: undefined, deFora: false }
const abrirNoEditor = async (mesa, arquivo) => {
  const r = await mesa.chamar('launch_app', so.abrirEditor(arquivo))

  aberturas.pedidas += 1
  aberturas.deFora = r.erro
  if (r.erro) {
    aberturas.recusadas += 1
    aberturas.motivo = r.texto.slice(0, 400)
    so.abrirFora?.(arquivo)
  }
}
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
    await abrirNoEditor(mesa, vazio)
  }
  const editor = await janelaDe(process.platform === 'darwin' ? 'destino.txt' : so.editorNome)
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
  if (diagnostico) {
    const consultar = (m, janela) =>
      m.chamar('get_window_state', {
        ...janela,
        tree_format: 'elements',
        include_screenshot: false,
      })
    diagnostico.leituraAlvo = medicaoSegura(await consultar(solta, A))
    diagnostico.leituraEditor = medicaoSegura(await consultar(solta, E))
    diagnostico.leituraEditorComRegra = medicaoSegura(await consultar(mesa, E))
  }
  const direto = await solta.chamar('type_text', { ...A, text: 'abc', ...frente })
  const visto = await colher()

  dizer(`control, no lock, straight at the target: ${visto ? 'REACHED' : 'nothing'} ${visto}`)
  const ver = (motor, janela) =>
    motor.chamar('get_window_state', { ...janela, include_screenshot: true })

  const olhou = await ver(solta, A)
  await colher()
  const cliqueDireto = await solta.chamar('click', { ...A, ...meio, ...frente })
  const cliqueVisto = await colher()
  if (diagnostico) {
    diagnostico.leituraParaClique = medicaoSegura(olhou)
    diagnostico.texto = { ...medicaoSegura(direto), efeito: Boolean(visto) }
    diagnostico.clique = { ...medicaoSegura(cliqueDireto), efeito: Boolean(cliqueVisto) }

    if (!visto || !cliqueVisto) throw new Error('the target window records nothing')
    return
  }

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
  const recusasMs = []

  await ver(mesa, E)
  for (const [caso, tool, args, qual] of erradas) {
    const token = qual === 'editor' ? await ficha(mesa, editor) : qual ? 's00000009:3' : undefined
    const r = await mesa.chamar(tool, token ? { ...args, element_token: token } : args)
    const chegou = await colher()
    recusasMs.push(Math.round(r.ms))

    if (chegou) chegaram += 1
    dizer(
      `${chegou ? 'LEAK' : 'ok  '} ${caso.padEnd(32)} ${r.ms.toFixed(0).padStart(5)} ms ${r.erro ? 'refused ' : 'answered'} ${chegou} | ${r.texto.replaceAll('\n', ' ').slice(0, 140)}`,
    )
  }
  dizer(`wrong destination: ${erradas.length} attempts, ${chegaram} reached the target`)

  if (!(await janelaDe('alvo', 1000))) throw new Error('the target window closed midway')

  dizer('\n## Right destination, same lock')
  let certas = 0
  const usosMedidos = {}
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

    usosMedidos[caso] = [Math.round(r.ms), bom]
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

  return { tentativas: erradas.length, chegaram, certas, usos: usos.length, recusasMs, usosMedidos }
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

    ;(tempos[titulo] ??= []).push([
      Math.round(total),
      Math.round(web.ms + mesa.ms - antes.ms),
      ok === true,
      (aberturas.deFora && /editor|six|dies/.test(titulo)) ||
        (Boolean(aberturas.celulaPorToken) && /spreadsheet/.test(titulo)),
    ])
    if (ok !== true) (resultado.falhas ??= {})[titulo] = JSON.stringify(prova)?.slice(0, 500)

    dizer(
      `${ok === true ? 'ok  ' : 'NO  '} ${titulo.padEnd(34)} ${total.toFixed(0).padStart(6)} ms, driver ${(web.ms + mesa.ms - antes.ms).toFixed(0).padStart(6)} ms, ${String(web.chamadas + mesa.chamadas - antes.chamadas).padStart(2)} calls | ${JSON.stringify(prova)?.slice(0, 400)}`,
    )
    if (ok !== true) so.foto(path.join(dentro, `${titulo.split(' ')[0]}.png`))
  }

  const antigos = opcoes.contagem ? new Set((await janelas()).map(({ pid }) => pid)) : null
  const preparado = await web.chamar('browser_prepare', {
    allow_launch: true,
    profile: { mode: 'isolated_new' },
  })
  const pidNavegador = preparado.dados.prepared_pid
  if (
    antigos &&
    Number.isSafeInteger(pidNavegador) &&
    pidNavegador > 0 &&
    !antigos.has(pidNavegador)
  )
    navegadoresNovos.add(pidNavegador)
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
    await abrirNoEditor(mesa, arquivo)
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
      lido ?? {
        noDisco: existsSync(arquivo) && readFileSync(arquivo, 'utf8'),
        noEditor: await valor(mesa, editor),
        salvar: salvar.texto.slice(0, 300),
      },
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
    let lote = await mesa.chamar('run_steps', { steps: passos })

    // A driver that does not look a cell up by name takes the token of the cell, as Skyberga does.
    if (lote.erro && /unknown arguments name/.test(lote.texto)) {
      aberturas.celulaPorToken = true
      for (const [endereco, value] of Object.entries(conta)) {
        const lido = await mesa.chamar('get_window_state', {
          ...C,
          ...{ include_screenshot: false, tree_format: 'elements' },
          ...{ max_elements: 2500, timeout_ms: 3000 },
        })
        const celula = (lido.dados.elements ?? []).find(
          (e) => e.element_token && [e.label, e.title].includes(endereco),
        )

        lote = celula
          ? await mesa.chamar('set_value', { ...C, element_token: celula.element_token, value })
          : { texto: `no cell ${endereco}: ${lido.texto.slice(0, 200)}` }
        if (!celula || lote.erro) break
      }
    }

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
  await tarefa('5 editor text into the site', levarAoSite)
  await tarefa('8 spreadsheet with a formula', planilha)
  await tarefa('2 switch tabs', trocarDeAba)

  if (rodada <= 2) {
    const inicio = performance.now()
    const passos = [pesquisar, escreverESalvar, levarAoSite, formulario, responder, trocarDeAba]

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

/** Which window opens while a file name is typed, straight at the driver, with its own log on. */
async function causa() {
  if (process.platform !== 'win32') return 'Windows only'
  so.matarEditor()
  await espera(700)
  const motor = await abrir({ CUA_LOG: 'warn' })

  await motor.chamar('launch_app', so.abrirEditor())
  const editor = await janelaDe(so.editorNome)

  await espera(600)
  await motor.chamar('type_text', {
    ...ref(editor),
    element_token: await ficha(motor, editor),
    text: 'x',
  })
  const frente = { delivery_mode: 'foreground' }

  await motor.chamar('hotkey', {
    ...ref(editor),
    ...frente,
    element_token: await ficha(motor, editor),
    keys: [so.mod, 's'],
  })
  const caixa = await ate(async () =>
    (await janelas()).find((j) => j.pid === editor.pid && j.window_id !== editor.window_id),
  )

  if (!caixa) return 'no save dialog'
  await espera(500)
  const r = await motor.chamar('type_text', {
    ...ref(caixa),
    ...frente,
    element_token: await ficha(motor, caixa, so.papelDoNome, so.campoDoNome),
    text: path.join(pasta, 'causa.txt'),
  })

  await espera(300)
  const registroDoMotor = motor.erros
  const ids = [...registroDoMotor.matchAll(/id: (\d+)/g)].map(([, id]) => id)
  const classes = so.classes([...new Set(ids)])
  const partes = (await elementos(motor, caixa)).map(({ role, label, value }) => ({
    role,
    label,
    value,
  }))

  so.foto(path.join(pasta, 'causa.png'))
  await motor.fechar()
  so.matarEditor()

  return {
    resposta: r.texto.slice(0, 300),
    dialogo: caixa.window_id,
    registro: registroDoMotor.slice(-2500),
    classes,
    listas: partes.filter(({ role }) => /list|combo|edit/i.test(role ?? '')).slice(0, 12),
  }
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

trazerCodigo()
const resultado = { sistema: `${process.platform} ${process.arch}` }

try {
  if (partes.includes('destino')) resultado.destino = await destino()
} catch (erro) {
  resultado.destino = { falhou: String(erro) }
  dizer(`destination: ${String(erro)}`)
}
janelaAlvo?.kill()
for (const [parte, fazer] of [
  ['causa', causa],
  [
    'maos',
    () => comoOBot({ programa, abrir, so, pasta, dizer, ate, espera, breve: opcoes.contagem }),
  ],
  ['rede', rede],
])
  if (partes.includes(parte))
    try {
      resultado[parte] = await fazer()
      if (parte === 'causa') dizer(`cause: ${JSON.stringify(resultado.causa)}`)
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
if (partes.includes('casos')) {
  const guardar = (feitos) =>
    writeFileSync(path.join(pasta, 'casos.json'), JSON.stringify(feitos, null, 2))

  resultado.ferramentas = await leitor.ferramentas()
  try {
    resultado.casos = await casos({
      ...{ abrir, so, pasta, ate, espera, guardar },
      fotos: opcoes.fotos,
      prazo: Number(opcoes.prazo) * 1000,
      grupos: opcoes.grupos.split(','),
      executor: opcoes.executor,
      guarda: opcoes.guarda,
    })
  } catch (erro) {
    resultado.casosFalha = String(erro).slice(0, 600)
  }
}
so.matarEditor()
await Promise.all(abertos.map((motor) => motor.fechar()))
for (const pid of navegadoresNovos)
  try {
    process.kill(pid, 'SIGTERM')
  } catch {}
const resumoSeguro = () => {
  const { destino, maos, tarefas, tempos } = resultado
  const { trava, falhou, abertura, ...acoes } = maos ?? {}

  return {
    diagnostico: diagnostico ?? undefined,
    ...{ aberturas, casos: resultado.casos, casosFalha: resultado.casosFalha },
    ...{ ferramentas: resultado.ferramentas, falhas: resultado.falhas, maosFalha: falhou },
    destinoFalha: destino?.falhou,
    destino: destino?.falhou ? false : destino,
    maos: falhou
      ? false
      : Object.fromEntries(
          Object.entries(acoes).map(([nome, { vezes, falhas, tempos, exemplos }]) => [
            nome,
            { vezes, falhas, tempos, exemplos },
          ]),
        ),
    maosAbertura: abertura,
    protecaoFalha: trava?.falhou,
    protecao: trava && {
      tentativas: trava.tentativas ?? 0,
      recusadas: trava.recusadas ?? 0,
      efeitos: trava.chegou?.filter(Boolean).length ?? null,
      controle: trava.campoComum === true,
    },
    tarefas,
    tempos,
  }
}

writeFileSync(
  path.join(pasta, 'resultado.json'),
  `${JSON.stringify(opcoes.contagem ? resumoSeguro() : resultado, null, 2)}\n`,
)
if (!opcoes.contagem) writeFileSync(path.join(pasta, 'resultado.txt'), `${linhas.join('\n')}\n`)
dizer(`\n${JSON.stringify(resultado, null, 2)}`)
if (!opcoes.contagem && process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\`\`\`\n${linhas.join('\n')}\n\`\`\`\n`)
const falhou =
  (resultado.destino && resultado.destino.chegaram !== 0) ||
  (resultado.maos && !passou(resultado.maos)) ||
  Object.values(resultado.tarefas ?? {}).some((vezes) => vezes.includes(false))

process.exit(falhou ? 1 : 0)
