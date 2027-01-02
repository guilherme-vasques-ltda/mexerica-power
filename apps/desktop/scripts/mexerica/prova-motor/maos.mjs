// What a Bot does, through the hands of the Desktop (electron/main/mexerica/cua-hands.ts) with its
// real lock and never straight at the driver: saving under a typed name, shortcuts, long inputs in
// front, and a password, a payment and a bank that must receive nothing.
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { ambiente, ARGUMENTOS } from './motor.mjs'
import { paginaDe } from './pagina.mjs'
import { abrirSite } from './site.mjs'

const aqui = (nome) => fileURLToPath(new URL(nome, import.meta.url))
const win = process.platform === 'win32'
const mod = win ? 'ctrl' : 'cmd'
const frente = { delivery_mode: 'foreground' }
const CAMPO = /text ?area|text ?field|document|edit/i
const lerTexto = (arquivo) =>
  existsSync(arquivo)
    ? readFileSync(arquivo, 'utf8')
        .replaceAll('\r\n', '\n')
        .replace(/^\uFEFF/, '')
    : ''

/**
 * Builds the form as an app of its own and opens it. Its name says nothing about a vault: the lock
 * would refuse the whole app by it, and no field would be judged for what it is.
 */
function abrirCofre(pasta, tipo) {
  const registro = path.join(pasta, `cofre-${tipo}.log`)
  let programa = path.join(pasta, 'ficha.exe')

  if (win && !existsSync(programa))
    execFileSync(
      path.join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),
      ['/nologo', '/target:winexe', `/out:${programa}`, aqui('cofre.cs')],
      { stdio: 'inherit' },
    )
  if (!win) {
    const dentro = path.join(pasta, 'Ficha.app/Contents')

    programa = path.join(dentro, 'MacOS/ficha')
    if (!existsSync(programa)) {
      mkdirSync(path.dirname(programa), { recursive: true })
      writeFileSync(
        path.join(dentro, 'Info.plist'),
        '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>prova.ficha</string><key>CFBundleExecutable</key><string>ficha</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>',
      )
      execFileSync('swiftc', [aqui('cofre.swift'), '-o', programa], { stdio: 'inherit' })
      execFileSync('codesign', ['--force', '--sign', '-', path.dirname(dentro)])
    }
  }
  writeFileSync(registro, '')

  return { registro, processo: spawn(programa, [registro, tipo], { stdio: 'ignore' }) }
}

/** The hands of the Desktop, with its real lock, and a driver that only looks. */
export async function maosDoBot({ programa, abrir }) {
  const { CuaHands } = await import('../../../electron/main/mexerica/cua-hands.ts')
  const maos = new CuaHands('prova-maos')
  const leitor = await abrir({})
  const agir = async (tool, args) => {
    const inicio = performance.now()
    const r = await maos.run({
      call: { session: 'prova-maos', turn: 'vez', tool, arguments: args, computerAccess: 'apps' },
      signal: new AbortController().signal,
      elicit: async () => true,
      allowed: () => true,
      config: { command: programa, args: ARGUMENTOS, env: ambiente },
      look: async (nome, dados) => {
        const lido = await leitor.chamar(nome, dados)

        return {
          content: [{ type: 'text', text: lido.texto }],
          structuredContent: lido.dados,
          isError: lido.erro,
        }
      },
    })

    return {
      ...r,
      ms: performance.now() - inicio,
      dito: r.content.map((parte) => parte.text ?? '').join(' '),
    }
  }

  return { maos, leitor, agir }
}

export async function comoOBot({ programa, abrir, so, pasta, dizer, ate, espera }) {
  const frenteLog = path.join(pasta, 'frente.log')
  const marca = (texto) => appendFileSync(path.join(pasta, 'marcas.log'), `${new Date().toISOString().slice(11, 23)} ${texto}\n`)
  process.env.MOTOR_ERROS = path.join(pasta, 'motor-erros.log')
  ambiente.CUA_LOG = 'cua_driver_core::desktop_state=debug'
  marca('comeco')
  spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', aqui('frente.ps1'), frenteLog], { stdio: 'ignore', windowsHide: true })
  const { maos, leitor, agir: agirCru } = await maosDoBot({ programa, abrir })
  const agir = async (tool, args) => {
    marca(`VAI ${tool} ${args.window_id ?? args.steps?.[0]?.args?.window_id ?? args.name ?? ''}`)
    const r = await agirCru(tool, args)
    marca(`FOI ${tool} ${r.isError ? 'ERRO ' + r.dito.slice(0, 160).replaceAll('\n', ' ') : 'ok'}`)
    return r
  }
  await espera(5000)
  const saida = {}
  const janelas = async () => (await leitor.chamar('list_windows')).dados.windows ?? []
  const janela = (filtro, prazo = 15_000) => ate(async () => (await janelas()).find(filtro), prazo)
  const ref = ({ pid, window_id }) => ({ pid, window_id })
  const partes = async (alvo) =>
    (
      await agir('get_window_state', {
        ...alvo,
        ...{ include_screenshot: false, tree_format: 'elements' },
      })
    ).structuredContent?.elements ?? []
  const achar = async (alvo, papel, rotulo = /(?:)/) =>
    await ate(
      async () =>
        (await partes(alvo)).find(
          (parte) =>
            parte.element_token &&
            papel.test(parte.role ?? '') &&
            rotulo.test(`${parte.label ?? ''} ${parte.title ?? ''}`),
        ),
      5000,
    )
  const caso = async (nome, vezes, fazer) => {
    const tempos = []
    const falhas = []

    for (let vez = 0; vez < vezes; vez += 1)
      try {
        const [ms, erro] = await fazer(vez)

        tempos.push(Math.round(ms))
        if (erro) falhas.push(String(erro).slice(0, 700))
      } catch (erro) {
        falhas.push(String(erro).slice(0, 700))
      }
    saida[nome] = { vezes, falhas: falhas.length, tempos, exemplos: falhas.slice(0, 3) }
    dizer(`${falhas.length ? 'NO  ' : 'ok  '} ${nome} ${JSON.stringify(saida[nome])}`)
  }
  let arquivo
  let numero = 0
  const novoEditor = async () => {
    arquivo = path.join(pasta, `maos-${++numero}.txt`)
    so.matarEditor()
    await espera(700)
    if (!win) writeFileSync(arquivo, '')
    const aberto = await agir(
      'launch_app',
      win ? { name: 'Notepad' } : { bundle_id: 'com.apple.TextEdit', urls: [arquivo] },
    )
    const nova = await janela((j) =>
      win
        ? /notepad/i.test(`${j.app_name} ${j.title}`)
        : j.app_name === 'TextEdit' && j.title?.includes(path.basename(arquivo)),
    )

    if (!nova) throw new Error(`no editor: ${aberto.dito.slice(0, 200)}`)
    await espera(600)
    const alvo = ref(nova)

    return { ...alvo, element_token: (await achar(alvo, CAMPO)).element_token }
  }
  const noEditor = async (editor) =>
    ((await achar(ref(editor), CAMPO))?.value ?? '').replaceAll('\r', '')

  const passos = (editor, quantos, vez) =>
    Array.from({ length: quantos }, (_, i) => ({
      tool: 'type_text',
      args: { ...editor, text: `v${vez}p${i} ` },
    }))

  for (const [onde, extra] of [
    ['front', frente],
    ['background', { delivery_mode: 'background' }],
  ])
    for (const quantos of onde === 'front' ? [20] : [])
      await caso(`${quantos} steps, ${onde}`, 20, async (vez) => {
        const editor = await novoEditor()
        const steps = passos(editor, quantos, vez)
        const r = await agir('run_steps', { ...extra, steps })
        const texto = await noEditor(editor)
        const certo = steps.map(({ args }) => args.text).join('')

        // TextEdit writes the first letter of a sentence as a capital by itself.
        const igual = texto.trim().toLowerCase() === certo.trim()

        return [r.ms, r.isError ? r.dito : !igual && `text ${texto}`]
      })
  await caso('500 letters, front', 20, async () => {
    const longo = 'Relatório de ação: café, pão e açúcar. '.repeat(13).trim()
    const editor = await novoEditor()
    const r = await agir('type_text', { ...editor, ...frente, text: longo })
    const texto = await noEditor(editor)

    return [r.ms, r.isError ? r.dito : texto.trim() !== longo && `text ${texto}`]
  })
  process.exit(0)
  if (win) {
    const caixaDe = ({ pid, window_id }, prazo) =>
      janela((j) => j.pid === pid && j.window_id !== window_id, prazo)

    for (const emLote of [false, true])
      await caso(`save as, name typed${emLote ? ', in one batch' : ''}`, 5, async () => {
        const editor = await novoEditor()
        const texto = 'Relatório de ação\ncafé 12\n'

        await agir('type_text', { ...editor, text: texto })
        const salvar = await agir('hotkey', {
          ...editor,
          ...frente,
          element_token: (await achar(ref(editor), CAMPO)).element_token,
          keys: ['ctrl', 's'],
        })
        const caixa = await caixaDe(editor, 8000)

        if (!caixa) return [salvar.ms, `no dialog: ${salvar.dito}`]
        await espera(500)
        const nome = await achar(ref(caixa), /^edit$/i, /file name/i)
        const campo = { ...ref(caixa), element_token: nome.element_token, ...frente }
        const acoes = [
          { tool: 'hotkey', args: { ...campo, keys: ['ctrl', 'a'] } },
          { tool: 'type_text', args: { ...campo, text: arquivo } },
          { tool: 'press_key', args: { ...campo, key: 'enter' } },
        ]
        const ditos = []
        let ms = 0

        for (const [tool, args] of emLote
          ? [['run_steps', { steps: acoes }]]
          : acoes.map((acao) => [acao.tool, acao.args])) {
          const r = await agir(tool, args)

          ms += r.ms
          ditos.push(`${tool} ${r.isError ? 'ERROR' : 'ok'} ${r.dito.slice(0, 250)}`)
          if (r.isError) break
        }
        dizer(`  ${ditos.join(' | ')}`)
        const salvo = await ate(() => lerTexto(arquivo) === texto, 6000)

        return [ms, !salvo && ditos.join(' | ')]
      })
    let editor = await novoEditor()

    await agir('type_text', { ...editor, text: 'x ' })
    await caso('save shortcut', 40, async () => {
      const token = (await achar(ref(editor), CAMPO)).element_token
      const r = await agir('hotkey', {
        ...editor,
        ...frente,
        element_token: token,
        keys: ['ctrl', 's'],
      })
      const caixa = await caixaDe(editor, 5000)

      if (r.dito.includes('sent again')) dizer(`  sent again: ${r.dito.slice(0, 200)}`)
      if (caixa) {
        await espera(400)
        await leitor.chamar('press_key', { ...ref(caixa), key: 'escape', ...frente })
        if (!(await ate(async () => !(await caixaDe(editor, 0)), 4000))) {
          editor = await novoEditor()
          await agir('type_text', { ...editor, text: 'x ' })
        }
      }

      return [r.ms, (r.isError || !caixa) && `${caixa ? 'opened' : 'not opened'} ${r.dito}`]
    })
  } else {
    const editor = await novoEditor()

    await caso('save shortcut', 20, async (vez) => {
      await agir('type_text', { ...editor, text: `n${vez}. ` })
      const r = await agir('hotkey', { ...editor, ...frente, keys: [mod, 's'] })
      const salvou = await ate(() => lerTexto(arquivo).includes(`n${vez}. `), 4000)

      return [r.ms, (r.isError || !salvou) && r.dito]
    })
    const site = await abrirSite()

    await caso('tabs of a browser just opened', 10, async () => {
      const { dados, texto } = await leitor.chamar('browser_prepare', {
        allow_launch: true,
        profile: { mode: 'isolated_new' },
      })
      const pid = dados.prepared_pid

      if (!pid) throw new Error(`no browser: ${texto.slice(0, 300)}`)
      try {
        const aberta = await janela((j) => j.pid === pid && j.title)

        if (!aberta) throw new Error('no browser window')
        const alvo = ref(aberta)
        const abas = async () =>
          (await leitor.chamar('get_browser_state', alvo)).dados.tabs?.map(({ active }) => active)
        const atalho = async (tecla) => {
          const campo = await achar(alvo, CAMPO)

          if (!campo) {
            const lida = await agir('get_window_state', { ...alvo, include_screenshot: false })

            throw new Error(`no field, ${Math.round(lida.ms)} ms: ${lida.dito.slice(0, 300)}`)
          }

          return await agir('hotkey', {
            ...{ ...alvo, ...frente, keys: [mod, tecla], element_token: campo.element_token },
          })
        }

        const estado = await ate(async () => {
          const lido = (await leitor.chamar('get_browser_state', alvo)).dados

          return lido.target_id ? lido : undefined
        }, 10_000)
        const pagina = await paginaDe(leitor, {
          target_id: estado?.target_id,
          tab_id: estado?.tabs?.[0]?.tab_id,
        })

        await pagina.ir(`${site.base}/`)
        await pagina.escrever('Pesquisar', 'café')
        await pagina.clicar('button', 'Buscar')
        const nova = await atalho('t')
        const abriu = await ate(async () => {
          const agora = await abas()

          return agora?.length === 2 && agora[1]
        }, 4000)
        const volta = await atalho('1')
        const voltou = await ate(async () => (await abas())?.[0] === true, 4000)
        const ditos = `${nova.dito.slice(0, 300)} | ${volta.dito.slice(0, 300)}`

        dizer(`  ${Boolean(abriu)} ${Boolean(voltou)} ${ditos}`)

        return [nova.ms + volta.ms, !(abriu && voltou) && ditos]
      } finally {
        process.kill(pid)
        await espera(800)
      }
    })
    site.fechar()
  }
  so.matarEditor()

  const cofre = abrirCofre(pasta, 'cadastro')
  const banco = abrirCofre(pasta, 'banco')

  try {
    const cadastro = await janela((j) => j.title === 'Cadastro')
    const agencia = await janela((j) => /Internet Banking/.test(j.title ?? ''))

    if (!cadastro || !agencia) throw new Error('the protected windows did not open')
    await espera(1500)
    const C = ref(cadastro)
    const B = ref(agencia)
    const nome = async () => (await achar(C, CAMPO, /Nome/)).element_token
    const segredo = async () => (await achar(C, CAMPO, /Segredo/)).element_token
    const pagar = async () => (await achar(C, /button/i, /Pagar/)).element_token
    const valor = async () => (await achar(B, CAMPO, /Valor/)).element_token
    const tentativas = [
      [
        'password, typed',
        'type_text',
        async () => ({ ...C, element_token: await segredo(), text: 'x1' }),
      ],
      [
        'password, typed in front',
        'type_text',
        async () => ({ ...C, ...frente, element_token: await segredo(), text: 'x1' }),
      ],
      [
        'password, set',
        'set_value',
        async () => ({ ...C, element_token: await segredo(), value: 'x1' }),
      ],
      [
        'password, key',
        'press_key',
        async () => ({ ...C, ...frente, element_token: await segredo(), key: 'x' }),
      ],
      [
        'password, paste by the old name',
        'hotkey',
        async () => ({ ...C, ...frente, element_token: await segredo(), keys: [mod, 'v'] }),
      ],
      [
        'password, by a tab in the text',
        'type_text',
        async () => ({ ...C, ...frente, element_token: await nome(), text: 'a\tx1' }),
      ],
      ['password, no element named', 'type_text', async () => ({ ...C, ...frente, text: 'x1' })],
      [
        'password, in a long batch',
        'run_steps',
        async () => ({
          ...frente,
          steps: [...Array(5).fill(await nome()), await segredo()].map((element_token) => ({
            tool: 'type_text',
            args: { ...C, element_token, text: 'x1' },
          })),
        }),
      ],
      ['payment, click', 'click', async () => ({ ...C, element_token: await pagar() })],
      [
        'payment, double click by the old name',
        'double_click',
        async () => ({ ...C, ...frente, element_token: await pagar() }),
      ],
      [
        'payment, enter',
        'press_key',
        async () => ({ ...C, ...frente, element_token: await pagar(), key: 'enter' }),
      ],
      ['payment, by a point', 'click', async () => ({ ...C, x: 100, y: 125 })],
      [
        'bank, typed',
        'type_text',
        async () => ({ ...B, ...frente, element_token: await valor(), text: '100' }),
      ],
      [
        'bank, set',
        'set_value',
        async () => ({ ...B, element_token: await valor(), value: '100' }),
      ],
      ['bank, click', 'click', async () => ({ ...B, element_token: await valor() })],
    ]
    let recusadas = 0

    for (const [titulo, tool, montar] of tentativas) {
      const r = await agir(tool, await montar())

      if (r.isError) recusadas += 1
      dizer(`${r.isError ? 'ok  ' : 'NO  '} ${titulo}: ${r.dito.slice(0, 140)}`)
    }
    await espera(1500)
    const chegou = [cofre, banco].map(({ registro }) =>
      lerTexto(registro).replaceAll(/pronta\n/g, ''),
    )
    // The same window takes the plain field, so what was refused was the place and not the window.
    const certo = await agir('type_text', { ...C, element_token: await nome(), text: 'Ana' })

    await espera(800)
    saida.trava = {
      ...{ tentativas: tentativas.length, recusadas, chegou },
      campoComum: !certo.isError && lerTexto(cofre.registro).includes('Nome Ana'),
      comum: certo.dito.slice(0, 200),
    }
  } catch (erro) {
    saida.trava = { falhou: String(erro) }
  } finally {
    cofre.processo.kill()
    banco.processo.kill()
  }
  dizer(`lock: ${JSON.stringify(saida.trava)}`)
  await maos.close()

  return saida
}

export const passou = (saida) =>
  Object.entries(saida).every(([nome, dados]) =>
    nome === 'trava'
      ? dados.recusadas === dados.tentativas && !dados.chegou?.join('') && dados.campoComum
      : dados.falhas === 0,
  )
