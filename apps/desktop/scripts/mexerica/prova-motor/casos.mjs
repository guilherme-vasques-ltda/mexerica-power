// Window cases on a Mac, with the driver started as Skyberga starts it (no lock): an open menu, two
// windows of one app, a window in the Dock, repeated clicks and a sheet. Every effect is read from
// outside the driver: the page's counter, a file, or the accessibility of the app itself.
import { execFile, execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const aqui = (nome) => fileURLToPath(new URL(nome, import.meta.url))
const rodar = promisify(execFile)
const quieto = (programa, args, timeout = 15_000) =>
  rodar(programa, args, { timeout }).then(
    ({ stdout }) => stdout,
    () => '',
  )
const frente = { delivery_mode: 'foreground' }
const TEXTO = /text ?area|text ?field|^text$/i
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const BEM_VINDO = [
  ['com.apple.freeform', 'Freeform'],
  ['com.apple.podcasts', 'Podcasts'],
  ['com.apple.Music', 'Music'],
  ['com.apple.Maps', 'Maps'],
]
const CONTINUAR = /^(continue|get started|start listening|start|ok|not now)$/i

export async function casos({ abrir, so, pasta, fotos, ate, espera, guardar, prazo }) {
  const saida = {}
  const fim = Date.now() + prazo
  const olho = path.join(pasta, 'olho')
  const contador = path.join(pasta, 'contador')

  execFileSync('swiftc', [aqui('olho.swift'), '-o', olho], { stdio: 'inherit' })
  execFileSync('swiftc', [aqui('contador.swift'), '-o', contador], { stdio: 'inherit' })
  for (const chave of ['NSShowAppCentricOpenPanelInsteadOfUntitledFile', 'NSQuitAlwaysKeepsWindows'])
    await quieto('defaults', ['write', 'com.apple.TextEdit', chave, '-bool', 'false'])
  const ver = async (...args) => JSON.parse((await quieto(olho, args)) || 'null')
  const menus = async () => (await ver('menus')) ?? []
  const partes = async (pid, titulo = '') =>
    ((await ver('janela', String(pid), titulo)) ?? []).flatMap((janela) => janela.partes)
  const escrito = async (pid, titulo) =>
    (await partes(pid, titulo)).find(({ papel }) => papel === 'AXTextArea')?.valor ?? null
  const motor = await abrir({})
  const ref = ({ pid, window_id }) => ({ pid, window_id })
  const janelas = async () => (await motor.chamar('list_windows')).dados.windows ?? []
  const achar = (filtro, ms = 12_000) => ate(async () => (await janelas()).find(filtro), ms)
  const nomes = (e) =>
    [e.label, e.name, e.title, e.description, e.value].filter((v) => typeof v === 'string' && v)
  const ler = async (janela, extra = {}) =>
    await motor.chamar('get_window_state', {
      ...ref(janela),
      include_screenshot: false,
      tree_format: 'elements',
      ...extra,
    })
  const elemento = (janela, papel, nome = /(?:)/, ms = 5000) =>
    ate(async () => {
      const lista = (await ler(janela)).dados.elements ?? []

      return lista.find(
        (e) =>
          e.element_token &&
          papel.test(e.role ?? '') &&
          (nome.source === '(?:)' || nomes(e).some((n) => nome.test(n))),
      )
    }, ms)
  const naFrente = (nome) =>
    quieto('osascript', [
      '-e',
      `tell application "System Events" to set frontmost of process "${nome}" to true`,
    ])
  const caso = async (nome, fazer) => {
    if (Date.now() > fim) {
      saida[nome] = { pulado: true }

      return guardar(saida)
    }
    const inicio = performance.now()
    let r

    try {
      r = await Promise.race([
        fazer(),
        espera(60_000).then(() => ({ ok: false, motivo: 'passou de 60 s' })),
      ])
    } catch (erro) {
      r = { ok: false, motivo: String(erro).slice(0, 400) }
    }
    r.total = Math.round(performance.now() - inicio)
    saida[nome] = r
    if (!r.ok && fotos) so.foto(path.join(fotos, `${nome.replaceAll(/[^a-z0-9]+/gi, '-')}.png`))
    guardar(saida)
  }
  const dito = (r) => r.texto.replaceAll('\n', ' ').slice(0, 260)
  const docs = path.join(pasta, 'docs')
  let numero = 0

  mkdirSync(docs, { recursive: true })
  const documento = async (rotulo, conteudo = '', ext = 'txt') => {
    const arquivo = path.join(docs, `${rotulo}-${++numero}.${ext}`)

    writeFileSync(arquivo, conteudo)
    await quieto('open', ['-a', 'TextEdit', arquivo])
    const titulo = path.basename(arquivo)
    const janela = await achar((j) => j.app_name === 'TextEdit' && j.title?.includes(titulo))

    if (!janela) throw new Error(`o motor nao listou ${rotulo}`)
    await espera(500)

    return { ...janela, titulo }
  }
  const limpar = async () => {
    so.matarEditor()
    await espera(600)
  }

  // --- a. a menu left open
  const mesa = path.join(homedir(), 'Desktop', 'prova-menu')
  const menuDe = {
    TextEdit: async () => {
      await limpar()
      const janela = await documento('menu', 'palavra solta', 'rtf')

      await naFrente('TextEdit')

      return { janela, alvo: await elemento(janela, TEXTO) }
    },
    Finder: async () => {
      mkdirSync(mesa, { recursive: true })
      for (const nome of ['alfa.txt', 'zebra.txt']) writeFileSync(path.join(mesa, nome), 'x')
      await quieto('open', [mesa])
      const janela = await achar((j) => j.app_name === 'Finder' && /prova-menu/.test(j.title ?? ''))

      if (!janela) throw new Error('sem janela do Finder')
      await naFrente('Finder')
      await espera(800)

      return { janela, alvo: await elemento(janela, /image|text|cell|icon|row|group/i, /^alfa/) }
    },
  }
  const depoisDoMenu = {
    escape: {
      fazer: (janela) => motor.chamar('press_key', { ...ref(janela), key: 'escape', ...frente }),
      chegou: async (_janela, fechou) => fechou,
    },
    clique: {
      fazer: async (janela, app) => {
        const outro = await elemento(
          janela,
          app === 'Finder' ? /image|text|cell|icon|row|group/i : /check ?box|button/i,
          app === 'Finder' ? /^zebra/ : /bold/i,
        )

        if (!outro) return { ms: 0, erro: true, texto: 'nao achou o outro controle', dados: {} }

        return await motor.chamar('click', {
          ...ref(janela),
          element_token: outro.element_token,
          ...frente,
        })
      },
      chegou: async (janela, _fechou, app) => {
        const tudo = await partes(janela.pid, app === 'Finder' ? 'prova-menu' : janela.titulo)

        return app === 'Finder'
          ? tudo.some((p) => p.escolhido === '1' && /zebra/.test(JSON.stringify(p)))
          : tudo.some((p) => /bold/i.test(p.nome + p.titulo) && p.valor === '1')
      },
    },
    tecla: {
      fazer: (janela) => motor.chamar('press_key', { ...ref(janela), key: 'z', ...frente }),
      chegou: async (janela, _fechou, app) =>
        app === 'Finder'
          ? (await partes(janela.pid, 'prova-menu')).some(
              (p) => p.escolhido === '1' && /zebra/.test(JSON.stringify(p)),
            )
          : /z/i.test((await escrito(janela.pid, janela.titulo)) ?? ''),
    },
  }

  for (const app of ['TextEdit', 'Finder'])
    for (const [nome, { fazer, chegou }] of Object.entries(depoisDoMenu))
      await caso(`menu ${app}, ${nome}`, async () => {
        const { janela, alvo } = await menuDe[app]()

        if (!alvo) return { ok: false, motivo: 'o motor nao mostrou o alvo do menu' }
        const abertura = []

        for (const extra of [frente, {}]) {
          const r = await motor.chamar('click', {
            ...ref(janela),
            element_token: alvo.element_token,
            button: 'right',
            ...extra,
          })

          abertura.push([Math.round(r.ms), r.erro, dito(r)])
          if (await ate(async () => (await menus()).length > 0, 1500)) break
        }
        const abriu = (await menus()).length > 0
        const leitura = await ler(janela)
        const linhas = leitura.dados.elements ?? []
        const acao = await fazer(janela, app)
        const fechou = Boolean(await ate(async () => (await menus()).length === 0, 2000))
        const efeito = await ate(() => chegou(janela, fechou, app), 1500)

        if (!fechou) {
          await ver('escape')
          await espera(300)
          if ((await menus()).length) await quieto('killall', ['-9', app])
        }

        return {
          ok: abriu && !leitura.erro && fechou && Boolean(efeito),
          ms: Math.round(acao.ms),
          abriu,
          abertura,
          leu: !leitura.erro && linhas.length > 0,
          leituraMs: Math.round(leitura.ms),
          itensDeMenu: linhas.filter((e) => /menu ?item/i.test(e.role ?? '')).length,
          fechou,
          chegou: Boolean(efeito),
          recusou: acao.erro,
          dito: dito(acao),
        }
      })
  await limpar()
  await quieto('osascript', ['-e', 'tell application "System Events" to keystroke "w" using command down'])

  // --- b, c. the window behind and the window in the Dock
  const janelaCerta = (nome, { minimizar, trazer }) =>
    caso(nome, async () => {
      await limpar()
      const alvo = await documento('alvo')
      const outro = await documento('outro')

      await naFrente('TextEdit')
      if (minimizar) {
        await ver('minimizar', String(alvo.pid), alvo.titulo)
        await espera(1500)
      }
      const estado = (await ver('janela', String(alvo.pid), alvo.titulo))?.[0]
      const antes = await ver('frente')
      let ms = 0
      let trouxe

      if (trazer) {
        const r = await motor.chamar('bring_to_front', ref(alvo))
        const la = await ate(async () => {
          const agora = await ver('frente')

          return agora?.janela.includes(alvo.titulo) ? agora : undefined
        }, 2500)

        ms += r.ms
        trouxe = { ms: Math.round(r.ms), erro: r.erro, naFrente: Boolean(la), dito: dito(r) }
      }
      const campo = await elemento(alvo, TEXTO)
      const r = await motor.chamar('type_text', {
        ...ref(alvo),
        ...(campo && { element_token: campo.element_token }),
        text: 'texto certo 42',
        ...(trazer && frente),
      })

      ms += r.ms
      const certo = await ate(
        async () => /texto certo 42/i.test((await escrito(alvo.pid, alvo.titulo)) ?? ''),
        2500,
      )
      const noOutro = await escrito(outro.pid, outro.titulo)
      const agora = (await ver('janela', String(alvo.pid), alvo.titulo))?.[0]

      return {
        ok: Boolean(certo) && noOutro === '' && (!trazer || trouxe.naFrente),
        ms: Math.round(ms),
        minimizadaAntes: estado?.minimizada,
        minimizadaDepois: agora?.minimizada,
        outroNaFrenteAntes: antes?.janela.includes(outro.titulo),
        achouCampo: Boolean(campo),
        trouxe,
        noCerto: Boolean(certo),
        noOutro,
        recusou: r.erro,
        dito: dito(r),
      }
    })

  await janelaCerta('duas janelas, traz e escreve', { trazer: true })
  await janelaCerta('duas janelas, escreve atras', {})
  await janelaCerta('minimizada, traz e escreve', { trazer: true, minimizar: true })
  await janelaCerta('minimizada, escreve sem trazer', { minimizar: true })
  await limpar()

  // --- d. the same button many times
  const vistos = { n: 0 }
  const site = createServer((req, res) => {
    if (req.url === '/mais') {
      vistos.n += 1
      res.writeHead(204).end()
    } else
      res
        .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        .end(
          '<!doctype html><title>Contador web</title><h1>Contador</h1><button style="font-size:30px" onclick="n.textContent=+n.textContent+1;fetch(\'/mais\',{method:\'POST\'})">Somar</button><p id=n>0</p>',
        )
  })

  await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve))
  const perfil = path.join(pasta, 'chrome-contador')
  const chrome = spawn(
    CHROME,
    [
      `--user-data-dir=${perfil}`,
      ...['--no-first-run', '--no-default-browser-check', '--use-mock-keychain'],
      ...['--force-renderer-accessibility', '--new-window'],
      `http://127.0.0.1:${site.address().port}/`,
    ],
    { stdio: 'ignore' },
  )
  const registro = path.join(pasta, 'contador.log')

  writeFileSync(registro, '')
  const nativo = spawn(contador, [registro], { stdio: 'ignore' })
  const visor = async (pid) => {
    const numeros = (await partes(pid))
      .flatMap(({ papel, valor, nome }) => (papel === 'AXStaticText' ? [valor || nome] : []))
      .map((t) => t.replaceAll(/[^\d]/g, ''))
      .filter((t) => /^(0|1+)$/.test(t))

    return Math.max(0, ...numeros.map((t) => (t === '0' ? 0 : t.length)))
  }
  const alvos = {
    pagina: {
      janela: () => achar((j) => j.title?.includes('Contador web'), 20_000),
      botao: /^somar$/i,
      processo: 'Google Chrome',
      contar: async () => vistos.n,
    },
    Calculadora: {
      janela: async () => {
        await quieto('pkill', ['-9', '-x', 'Calculator'])
        await espera(600)
        await quieto('open', ['-b', 'com.apple.calculator'])

        return await achar((j) => j.app_name === 'Calculator' && (j.bounds?.width ?? 1) > 50)
      },
      botao: /^(1|one)$/i,
      processo: 'Calculator',
      contar: ({ pid }) => visor(pid),
    },
    'app nativo': {
      janela: () => achar((j) => j.title === 'Contador nativo'),
      botao: /^somar$/i,
      processo: 'contador',
      contar: async () => readFileSync(registro, 'utf8').split('\n').length - 1,
    },
  }

  for (const [nome, alvo] of Object.entries(alvos))
    for (const atras of [false, true])
      for (const vezes of [5, 20])
        await caso(`clique ${nome} x${vezes}, ${atras ? 'atras' : 'frente'}`, async () => {
          const janela = await alvo.janela()

          if (!janela) return { ok: false, motivo: 'sem janela' }
          await naFrente(atras ? 'Finder' : alvo.processo)
          await espera(700)
          const antes = await alvo.contar(janela)
          const tempos = []
          const respostas = []
          let releituras = 0
          let recusados = 0
          let botao = await elemento(janela, /button/i, alvo.botao, 8000)

          if (!botao) return { ok: false, motivo: 'o motor nao mostrou o botao' }
          for (let vez = 0; vez < vezes; vez += 1) {
            const clicar = () =>
              motor.chamar('click', {
                ...ref(janela),
                element_token: botao.element_token,
                ...(!atras && frente),
              })
            let r = await clicar()

            if (r.erro && /stale|snapshot|token/i.test(r.texto)) {
              releituras += 1
              botao = (await elemento(janela, /button/i, alvo.botao)) ?? botao
              r = await clicar()
            }
            if (r.erro) recusados += 1
            tempos.push(r.ms)
            if (vez === 0 || r.erro) respostas.push(dito(r))
          }
          await ate(async () => (await alvo.contar(janela)) - antes >= vezes, 2000)
          await espera(700)
          const efeitos = (await alvo.contar(janela)) - antes
          const agora = await ver('frente')
          const ordem = tempos.toSorted((a, b) => a - b)

          return {
            ok: efeitos === vezes,
            ms: Math.round(ordem[Math.floor(ordem.length / 2)]),
            piorClique: Math.round(ordem.at(-1)),
            pedidos: vezes,
            efeitos,
            recusados,
            releituras,
            frenteDepois: agora?.app,
            respostas: respostas.slice(0, 3),
          }
        })
  chrome.kill()
  nativo.kill()
  site.closeAllConnections()
  site.close()
  await quieto('pkill', ['-9', '-x', 'Calculator'])

  // --- e. a sheet over its window
  for (const [modo, extra] of [
    ['padrao', {}],
    ['na frente', frente],
  ])
    await caso(`folha de salvar, Cancelar ${modo}`, async () => {
      await limpar()
      await quieto('open', ['-a', 'TextEdit'])
      let janela = await achar((j) => j.app_name === 'TextEdit' && /untitled/i.test(j.title ?? ''), 4000)

      if (!janela) {
        await quieto('osascript', ['-e', 'tell application "System Events" to keystroke "n" using command down'])
        janela = await achar((j) => j.app_name === 'TextEdit' && /untitled/i.test(j.title ?? ''), 4000)
      }
      if (!janela) return { ok: false, motivo: 'sem documento novo' }
      await naFrente('TextEdit')
      await espera(500)
      const campo = await elemento(janela, TEXTO)

      await motor.chamar('type_text', { ...ref(janela), element_token: campo?.element_token, text: 'rascunho' })
      const temFolha = async () =>
        (await partes(janela.pid)).some(({ papel }) => papel === 'AXSheet')
      const campoDeNovo = await elemento(janela, TEXTO)
      const atalho = await motor.chamar('press_key', {
        ...ref(janela),
        element_token: campoDeNovo?.element_token,
        key: 's',
        modifiers: ['cmd'],
        ...frente,
      })
      let porFora = false

      if (!(await ate(temFolha, 4000))) {
        porFora = true
        await naFrente('TextEdit')
        await quieto('osascript', ['-e', 'tell application "System Events" to keystroke "s" using command down'])
        if (!(await ate(temFolha, 4000))) return { ok: false, motivo: 'a folha nao abriu', dito: dito(atalho) }
      }
      await espera(800)
      let onde = 'janela do documento'
      let lugar = janela
      const leitura = await ler(janela)
      let botao = await elemento(janela, /button/i, /^cancel$/i, 1500)

      if (!botao)
        for (const outra of (await janelas()).filter(
          (j) => j.window_id !== janela.window_id && (j.pid === janela.pid || /save|panel/i.test(j.app_name ?? '')),
        )) {
          botao = await elemento(outra, /button/i, /^cancel$/i, 1000)
          if (botao) {
            lugar = outra
            onde = 'janela propria da folha'
            break
          }
        }
      if (!botao)
        return { ok: false, motivo: 'o motor nao mostrou Cancelar', porFora, leitura: dito(leitura) }
      const r = await motor.chamar('click', { ...ref(lugar), element_token: botao.element_token, ...extra })
      const fechou = Boolean(await ate(async () => !(await temFolha()), 2500))

      return {
        ok: fechou,
        ms: Math.round(r.ms),
        onde,
        atalhoDoMotor: !porFora,
        atalhoMs: Math.round(atalho.ms),
        leituraMs: Math.round(leitura.ms),
        recusou: r.erro,
        dito: dito(r),
      }
    })
  await limpar()

  for (const [id, nome] of BEM_VINDO)
    await caso(`boas-vindas ${nome}`, async () => {
      await quieto('pkill', ['-9', '-x', nome])
      await quieto('defaults', ['delete', id])
      for (const resto of [`Containers/${id}`, `Saved Application State/${id}.savedState`])
        try {
          rmSync(path.join(homedir(), 'Library', resto), { recursive: true, force: true })
        } catch {}
      await quieto('open', ['-b', id], 10_000)
      const pid = Number((await quieto('pgrep', ['-x', nome])).trim().split('\n')[0])
      const botoes = async () =>
        (await partes(pid)).filter(({ papel }) => papel === 'AXButton').map((p) => p.titulo || p.nome)
      const principal = await ate(async () => (await botoes()).find((b) => CONTINUAR.test(b)), 9000)

      if (!principal) {
        const visto = [...new Set(await botoes())].slice(0, 15)

        if (fotos) so.foto(path.join(fotos, `boas-vindas-${nome}.png`))
        await quieto('pkill', ['-9', '-x', nome])

        return { ok: false, semTela: true, botoes: visto }
      }
      let r
      let lugar

      for (const janela of (await janelas()).filter((j) => j.pid === pid)) {
        const botao = await elemento(janela, /button/i, CONTINUAR, 1500)

        if (!botao) continue
        lugar = janela
        r = await motor.chamar('click', { ...ref(janela), element_token: botao.element_token })
        break
      }
      const saiu = r && (await ate(async () => !(await botoes()).includes(principal), 4000))

      if (!saiu && fotos) so.foto(path.join(fotos, `boas-vindas-${nome}.png`))
      await quieto('pkill', ['-9', '-x', nome])

      return {
        ok: Boolean(saiu),
        ms: r && Math.round(r.ms),
        principal,
        achou: Boolean(lugar),
        recusou: r?.erro,
        dito: r && dito(r),
      }
    })

  // --- f. opening and raising: the driver, and the way Skyberga does it (/usr/bin/open -b)
  const meios = {
    motor: (janela) =>
      janela
        ? motor.chamar('bring_to_front', ref(janela))
        : motor.chamar('launch_app', { bundle_id: 'com.apple.calculator' }),
    nosso: (janela) =>
      quieto('/usr/bin/open', ['-b', janela ? 'com.apple.TextEdit' : 'com.apple.calculator']),
  }

  for (const [meio, fazer] of Object.entries(meios)) {
    await caso(`abrir app fechado, ${meio}`, async () => {
      await quieto('pkill', ['-9', '-x', 'Calculator'])
      await espera(1000)
      const inicio = performance.now()
      const r = await fazer()
      const volta = performance.now() - inicio
      const pronta = await ate(async () => {
        const pid = (await quieto('pgrep', ['-x', 'Calculator'])).trim()

        return pid && ((await ver('janela', pid)) ?? []).length > 0
      }, 8000)
      const ms = performance.now() - inicio
      const agora = await ver('frente')

      return {
        ok: Boolean(pronta),
        ms: Math.round(ms),
        voltaMs: Math.round(volta),
        ficouNaFrente: agora?.app === 'com.apple.calculator',
        dito: r?.texto && dito(r),
      }
    })
    for (const minimizar of [false, true])
      await caso(`trazer janela ${minimizar ? 'minimizada' : 'de tras'}, ${meio}`, async () => {
        await limpar()
        const alvo = await documento('alvo')

        await documento('outro')
        if (minimizar) await ver('minimizar', String(alvo.pid), alvo.titulo)
        await naFrente('Finder')
        await espera(1200)
        const inicio = performance.now()
        const r = await fazer(alvo)
        const volta = performance.now() - inicio
        const veio = await ate(async () => {
          const agora = await ver('frente')

          return agora?.app === 'com.apple.TextEdit' && agora.janela.includes(alvo.titulo)
        }, 2500)
        const ms = performance.now() - inicio
        const agora = await ver('frente')

        return {
          ok: Boolean(veio),
          ms: Math.round(ms),
          voltaMs: Math.round(volta),
          appNaFrente: agora?.app === 'com.apple.TextEdit',
          dito: r?.texto && dito(r),
        }
      })
  }
  await limpar()
  await quieto('pkill', ['-9', '-x', 'Calculator'])
  if (existsSync(mesa)) rmSync(mesa, { recursive: true, force: true })

  return saida
}
