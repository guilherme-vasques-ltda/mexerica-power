import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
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
    const visto = await ate(() => existsSync(arquivo) && readFileSync(arquivo, 'utf8'))
    if (!visto) throw new Error('fixture')
    const [id, x, y] = visto.split(',')
    const click = () => existsSync(`${arquivo}.click`)
    const entrada = (tipo) =>
      spawnSync(form, ['input', id, x, y, tipo], { stdio: 'ignore', timeout: 2000 }).status === 0
    const ver = () =>
      ate(() => {
        const atual = frente()
        return atual?.appPid === processo.pid && atual.windowId === Number(id) && atual.focused
          ? atual
          : null
      })

    return { processo, click, entrada, ver }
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
