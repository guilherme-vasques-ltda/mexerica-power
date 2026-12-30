import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

export async function ate(ler, limite = 5000) {
  const fim = performance.now() + limite
  do {
    const valor = await ler()
    if (valor) return valor
    await sleep(75)
  } while (performance.now() < fim)
  return null
}

export function fixtures(raiz) {
  const filhos = []
  const helper = path.join(raiz, 'guard.exe')
  const form = path.join(raiz, 'form.exe')
  const frente = () => {
    const r = spawnSync(helper, ['--surface'], {
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 2300,
    })
    if (r.status !== 0 || !r.stdout) return null
    try {
      return JSON.parse(r.stdout.toString('utf8'))
    } catch {
      return null
    } finally {
      r.stdout.fill(0)
    }
  }
  const janela = async (tipo) => {
    const arquivo = path.join(raiz, `${tipo}.txt`)
    const processo = spawn(form, [tipo, arquivo], { stdio: 'ignore' })
    processo.on('error', () => {})
    filhos.push(processo)
    const dados = () => existsSync(arquivo) && readFileSync(arquivo, 'utf8')
    const visto = await ate(dados)
    if (!visto) throw new Error('fixture')
    const [id, x, y] = visto.split(',')
    const click = () => existsSync(`${arquivo}.click`)
    const entrada = (tipo) =>
      spawnSync(form, ['input', id, x, y, tipo], { stdio: 'ignore', timeout: 2000 }).status === 0
    const ver = () =>
      ate(() => {
        const atual = frente()
        const hwnd = Number(dados()?.split(',')[0])
        return atual?.appPid === processo.pid && atual.windowId === hwnd && atual.focused
          ? atual
          : null
      })

    return {
      processo,
      click,
      entrada,
      ver,
      change: (acao) => writeFileSync(`${arquivo}.action`, acao),
    }
  }
  return {
    helper,
    frente,
    janela,
    fechar: () => {
      for (const f of filhos) f.kill()
    },
  }
}
