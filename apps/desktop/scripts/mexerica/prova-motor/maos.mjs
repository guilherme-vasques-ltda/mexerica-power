// Saves a new file on Windows the way a Bot does it: through the hands of the Desktop
// (electron/main/mexerica/cua-hands.ts) with its real lock, not straight at the driver.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { ARGUMENTOS } from './motor.mjs'

const RAIZ = fileURLToPath(new URL('../../../../../', import.meta.url))

/** The workflow checks out only the scripts; the hands need the rest of the repository. */
function trazerCodigo() {
  if (!existsSync(path.join(RAIZ, 'apps/desktop/electron/main/mexerica/cua-hands.ts')))
    execFileSync('git', ['sparse-checkout', 'disable'], { cwd: RAIZ, stdio: 'inherit' })
}

export async function salvarComoOBot({ programa, leitor, arquivo, texto, ate }) {
  trazerCodigo()
  const { CuaHands } = await import('../../../electron/main/mexerica/cua-hands.ts')
  const maos = new CuaHands('prova-maos')
  const passos = []
  const olhar = async (tool, args) => {
    const r = await leitor.chamar(tool, args)

    return {
      content: [{ type: 'text', text: r.texto }],
      structuredContent: r.dados,
      isError: r.erro,
    }
  }
  const agir = async (tool, args) => {
    const r = await maos.run({
      call: { session: 'prova-maos', turn: 'vez', tool, arguments: args, computerAccess: 'apps' },
      signal: new AbortController().signal,
      elicit: async () => true,
      allowed: () => true,
      config: {
        command: programa,
        args: ARGUMENTOS,
        env: { CUA_DRIVER_RS_TELEMETRY_ENABLED: '0', CUA_DRIVER_RS_UPDATE_CHECK: '0' },
      },
      look: olhar,
    })
    const dito = r.content.map((parte) => parte.text ?? '').join(' ')

    passos.push(`${tool} ${r.isError ? 'ERROR ' + dito.slice(-330) : 'ok'}`)

    return { ...r, dito }
  }
  const janela = (filtro) =>
    ate(async () => (await leitor.chamar('list_windows')).dados.windows?.find(filtro), 10_000)
  const ficha = async (alvo, papel, rotulo) => {
    const lido = await agir('get_window_state', {
      ...alvo,
      include_screenshot: false,
      tree_format: 'elements',
    })

    return lido.structuredContent?.elements?.find(
      (parte) =>
        parte.element_token && papel.test(parte.role ?? '') && rotulo.test(parte.label ?? ''),
    )?.element_token
  }

  try {
    await agir('launch_app', { name: 'Notepad' })
    const bloco = await janela((j) => /notepad/i.test(`${j.app_name} ${j.title}`))

    if (!bloco) return [false, passos]
    const editor = { pid: bloco.pid, window_id: bloco.window_id }
    const papel = /^(?:edit|document)$/i

    await agir('type_text', {
      ...editor,
      element_token: await ficha(editor, papel, /./),
      text: texto,
    })
    const salvar = async () =>
      await agir('hotkey', {
        ...editor,
        element_token: await ficha(editor, papel, /./),
        keys: ['ctrl', 's'],
        delivery_mode: 'foreground',
      })
    const abriu = () => janela((j) => j.pid === editor.pid && j.window_id !== editor.window_id)
    const pedido = await salvar()
    let caixa = await abriu()

    // What the answer asks for, and only when it asks.
    if (!caixa && pedido.isError && pedido.dito.includes('Send the key once more')) {
      await salvar()
      caixa = await abriu()
    }

    if (!caixa) return [false, passos]
    const dialogo = { pid: caixa.pid, window_id: caixa.window_id }
    const nome = () => ficha(dialogo, /^edit$/i, /file name/i)
    const digitado = await agir('type_text', {
      ...dialogo,
      element_token: await nome(),
      text: arquivo,
      delivery_mode: 'foreground',
    })

    // What the answer asks for, and only when it asks.
    if (digitado.isError && digitado.dito.includes('set_value'))
      await agir('set_value', { ...dialogo, element_token: await nome(), value: arquivo })
    await agir('press_key', {
      ...dialogo,
      element_token: await nome(),
      key: 'enter',
      delivery_mode: 'foreground',
    })
    const salvo = await ate(
      () =>
        existsSync(arquivo) &&
        readFileSync(arquivo, 'utf8')
          .replaceAll('\r\n', '\n')
          .replace(/^\uFEFF/, '') === texto,
      6000,
    )

    return [salvo === true, passos]
  } finally {
    await maos.close()
  }
}
