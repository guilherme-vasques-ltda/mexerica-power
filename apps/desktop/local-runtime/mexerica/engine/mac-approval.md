<!-- Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE. -->

# Confirmação nativa no macOS

O addon pertence ao processo principal da versão de teste do
Desktop, não ao renderer, preload ou runtime do agente. A integração deve carregar
apenas a cópia empacotada do `.node`, sem expor a chamada a IPC, API local, links
ou entrada do agente. A assinatura do aplicativo e as travas do Electron contra
execução de código externo continuam sendo parte dessa fronteira.

## Contrato

- `publicKey(): Buffer` inicializa ou carrega a chave do aplicativo no Secure
  Enclave, sem abrir um diálogo. Devolve uma cópia do ponto público P-256 no
  formato X9.63 não comprimido (65 bytes, primeiro byte `04`). Se falhar, lança
  `ERR_MAC_APPROVAL_UNAVAILABLE`. Chame antes de `sign`.
- `sign(hash: Buffer, summary: string): Promise<Buffer>` copia os 32 bytes antes de
  iniciar o trabalho nativo. O sistema recebe `summary` como motivo da confirmação.
  Use texto curto, localizado e construído pelo host a partir dos dados do cartão:
  uma linha, até 512 bytes UTF-8, sem controles ASCII e com a ação, a pasta e o
  aparelho relevantes. Não inclua segredos nem aceite texto livre do agente como
  motivo. O retorno ECDSA é X9.62 DER sobre o digest, **sem** aplicar SHA-256 de
  novo. Cada chamada carrega a mesma chave, conferida contra `publicKey()`, com um
  `LAContext` novo e reaproveitamento Touch ID igual a zero. Uma segunda chamada
  durante uma aprovação é recusada.
- `cancel(): boolean` invalida o contexto do pedido em curso e impede a entrega
  de sua assinatura, mesmo se a operação nativa já tiver terminado mas a Promise
  ainda não tiver resolvido. Devolve `false` sem pedido em curso. Aguarde o pedido
  anterior terminar antes de iniciar outro.

O Keychain de proteção de dados armazena a chave privada no Secure Enclave com
`privateKeyUsage` e `biometryCurrentSet OR devicePasscode`. O addon não usa
`deviceOwnerAuthentication`, não aceita uma chave de fora, não exporta a privada e
não usa chave de software. A consulta e a criação usam apenas o grupo de acesso
`<TeamID>.computer.mexerica.desktop.pilot`, obtido da identidade assinada do processo,
e falham se ele não estiver autorizado. A identidade `computer.mexerica.desktop.pilot`
precisa de assinatura Apple válida e autorização para esse grupo (por meio do
identificador do app ou de um perfil e entitlement aprovados, conforme o
empacotamento). Não compartilhe o grupo com outro executável. Não use assinatura
ad hoc como prova de integração. O app registra só o resumo SHA-256 da chave
pública nas preferências do piloto. Se uma chave conhecida desaparecer ou
mudar, a operação falha e o app avisa a pessoa, sem gerar outra em silêncio.
`remove()` exige a mesma identidade assinada e o mesmo item; somente o menu
do piloto pode solicitá-la, após confirmação do sistema.

O host deve prender a confirmação ao pedido, à conta e ao prazo, chamar `cancel()`
ao expirar, trocar de conta ou fechar o cartão e descartar qualquer resultado
tardio ou fora do contexto. Só o host decide se a assinatura sobre o desafio
original autoriza a exceção e impede repetição. Se a chave mudar entre sessões,
não troque silenciosamente uma chave pública já vinculada a uma autorização.

## Build e testes offline (macOS)

De `apps/desktop`, com Xcode/Command Line Tools, Node e as dependências
instaladas:

```sh
headers="$(node -p 'require("node:path").join(require("node:path").dirname(require.resolve("node-api-headers/package.json")), "include")')"
out="$(mktemp -d)"
engine=local-runtime/mexerica/engine
sh "$engine/mac-approval-build.sh" "$headers" "$out/mac-approval.node"
lipo -archs "$out/mac-approval.node"
NODE_API_HEADERS="$headers" MAC_APPROVAL_ADDON="$out/mac-approval.node" \
  node --test "$engine/mac-approval.test.mjs"
```

O build deve conter `arm64` e `x86_64`, com alvo base macOS 12. O teste usa Node
standalone: valida a API negativa e recusa a chave sem a identidade assinada do
app. Não abre diálogos, não cria chave no Keychain e não precisa de hardware.
No Linux, rode `node --test local-runtime/mexerica/engine/mac-approval.test.mjs`
em `apps/desktop`; o parser N-API é compilado para esse teste, mas não existe
addon de aprovação Linux.

## Validação antes de ligar, em Mac físico

Em um Mac com Secure Enclave (Apple silicon ou Intel compatível), use uma
instalação de teste do app com a identidade e o grupo já autorizados. Só nessa
etapa é criado o registro de chave do aplicativo no Keychain. Não use o perfil
pessoal nem altere o empacotamento de produção para rodar o smoke offline.

1. Obtenha duas cópias da chave pública e compare antes e depois de reiniciar o
   app: mesmo ponto de 65 bytes. A leitura não deve abrir diálogo.
2. Para cada pedido de teste, calcule SHA-256 sobre um desafio único. Confira
   que o diálogo do sistema mostra o resumo correto. Aprove primeiro com
   Touch ID, depois com a senha do Mac. São dois diálogos; o segundo pedido
   nunca deve aproveitar silenciosamente o primeiro.
3. Verifique o DER com a chave pública. Em Node, importe o ponto como JWK
   `EC`/`P-256` (`x`: bytes 1–32; `y`: bytes 33–64, ambos em base64url).
   `crypto.verify('sha256', desafioOriginal, chaveImportada, assinatura)` deve
   passar; o mesmo teste com outro desafio deve falhar. Use a mensagem antes
   do hash nesse método do Node, não o digest como entrada.
4. Cancele no diálogo e pelo host (`cancel()`); deixe outro pedido expirar;
   tente outra aprovação em paralelo. Confira recusa sem assinatura, sem clique
   alternativo e sem executar a operação. Sem Touch ID disponível, confirme
   que só a senha do Mac é permitida; o Apple Watch não pode aprovar.
5. No teste integrado, verifique que assinatura repetida, outra conta, link/IPC
   e entrada sintética pelo agente não aprovam o cartão. Se o grupo, a chave ou
   o Secure Enclave estiverem indisponíveis, o app deve recusar. Não habilite a
   função se o macOS não honrar o resumo, as alternativas de autenticação ou a
   exigência de uma confirmação nova por pedido.
