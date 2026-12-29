// Confere que a cópia cifrada baixada do 1Password abre e contém a chave antiga certa.
// A chave de recuperação entra só pela área de transferência; nada é mostrado nem gravado.
// Uso: pbpaste | node conferir-copia.mjs <programa age> <cópia .age> <SHA-256 mostrado ao guardar>
import { spawnSync } from 'node:child_process'
import { createHash, createPrivateKey, createPublicKey } from 'node:crypto'
import { readFileSync } from 'node:fs'

const PUBLICA_DA_ASSINATURA = 'iN5D/AbC+Naup838PgMN0bnkoY038wXjff6fi+89zxw='
const [age, copia, esperado] = process.argv.slice(2)
const pare = (motivo) => {
  console.error(`PAROU: ${motivo}`)
  process.exit(1)
}

if (!age || !copia || !esperado) pare('faltou o age, a cópia ou o SHA-256')
if (process.stdin.isTTY) pare('a chave de recuperação deve vir da área de transferência, com pbpaste')
if (createHash('sha256').update(readFileSync(copia)).digest('hex') !== esperado)
  pare('a cópia não é igual ao arquivo guardado')
const recuperacao = readFileSync(0)
const aberta = spawnSync(age, ['-d', '-i', '-', copia], { input: recuperacao, stdio: ['pipe', 'pipe', 'ignore'] })

recuperacao.fill(0)
if (aberta.status !== 0) pare('a cópia não abriu com esta chave de recuperação')
let publica

try {
  const chave = createPrivateKey(Buffer.from(aberta.stdout.toString().trim(), 'base64').toString())

  publica = createPublicKey(chave).export({ type: 'spki', format: 'der' }).subarray(12).toString('base64')
} catch {
  pare('a cópia abriu, mas não contém uma chave válida')
}
aberta.stdout.fill(0)
if (publica !== PUBLICA_DA_ASSINATURA) pare('a cópia contém outra chave')
console.log('PRONTO: a cópia do 1Password abre e contém a chave antiga certa')
