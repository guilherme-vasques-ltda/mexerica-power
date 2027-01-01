// Diz se um chaveiro está aberto ou trancado, sem abrir janela e sem ler nada dele.
//   osascript -l JavaScript estado-chaveiro.js <chaveiro>
ObjC.import('Security')
ObjC.bindFunction('SecKeychainOpen', ['int', ['char *', 'void **']])
ObjC.bindFunction('SecKeychainGetStatus', ['int', ['void *', 'uint32 *']])
function run([caminho]) {
  const chaveiro = Ref()
  const estado = Ref()
  if ($.SecKeychainOpen(caminho, chaveiro) !== 0) return 'erro ao achar'
  if ($.SecKeychainGetStatus(chaveiro[0], estado) !== 0) return 'erro ao ler'
  return estado[0] & 1 ? 'aberto' : 'trancado'
}
