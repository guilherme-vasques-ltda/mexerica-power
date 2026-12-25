# Smoke test do Desktop empacotado

Em `apps/desktop`, execute com Node 24 ou Node 22 com `WebSocket` nativo.

```sh
pnpm smoke:desktop "/Applications/Mexerica.app"
pnpm smoke:desktop "./release/Mexerica-0.170.0-arm64.dmg"
pnpm smoke:desktop "./release/Mexerica-0.170.0-x86_64.AppImage"
pnpm smoke:desktop "./release/Mexerica-0.170.0-amd64.deb" --timeout-ms=60000
```

No Windows, aponte para o aplicativo instalado.

```powershell
pnpm smoke:desktop "$env:LOCALAPPDATA\Programs\Mexerica\Mexerica.exe"
```

- **macOS** usa o executável de `.app`. Um `.dmg` exige `hdiutil` para montar o volume somente para leitura e desmontá-lo ao final.
- **Windows** exige `Mexerica.exe` com `resources/app.asar` na instalação. Instaladores NSIS e desinstaladores são incompatíveis.
- **Linux** exige uma sessão gráfica e suporte ao sandbox do Chromium. Em Linux headless, use `xvfb-run -a pnpm smoke:desktop <target>`. O AppImage usa extração temporária se o FUSE impedir a inicialização. O `.deb` exige `dpkg-deb` para extrair o pacote sem instalar.

Use artefatos confiáveis do projeto que incluam o modo de isolamento do MEP-784. Para pacotes anteriores, use uma conta descartável ou ambiente dedicado. Esses pacotes não confirmam o isolamento exigido pelo smoke.

O smoke exige que o Electron confirme o perfil temporário. Conecta ao renderer empacotado por CDP em loopback, recarrega a página com os coletores ativos e valida o formulário React e os métodos IPC de versão e plataforma. Digita e apaga `smoke@example.invalid` sem submeter o formulário. Observa o aplicativo por três segundos depois da interação. O cenário funciona sem autenticação e sem depender de serviços externos. Para provar a execução com tráfego externo bloqueado, use um ambiente que preserve loopback e bloqueie a saída de rede da aplicação.

O prazo funcional padrão é de 45 segundos, incluindo descoberta e eventuais novas tentativas. A limpeza tem limites próprios. Os códigos de saída são `0` para sucesso com limpeza concluída, `1` para falha no smoke ou limpeza e `2` para argumento, artefato incompatível ou pré-requisito ausente. `SIGHUP`, `SIGINT` e `SIGTERM` saem com `129`, `130` e `143` após tentar a limpeza. Se a desmontagem falhar, o diretório temporário fica retido. Encerramento forçado com `SIGKILL` ou desligamento pode deixar recursos temporários.

`pnpm test` executa os testes simulados de CDP e do harness, incluindo uma integração com processo Node filho. A execução de pacotes reais usa o comando explícito `pnpm smoke:desktop`.

# Bancada de latência do Skyberga Rápido (`skyberga-bench.mjs`)

Mede localmente (sem rede) os roteiros da bancada Practice com relógio monotônico (3 aquecimentos + 20 repetições por padrão), relatando `p50` e `p95` em tabela Markdown e saída opcional em JSONL (sem gravar texto digitado ou falado).

```sh
node apps/desktop/scripts/mexerica/skyberga-bench.mjs --mode no-model --runs 20 --warmup 3
node apps/desktop/scripts/mexerica/skyberga-bench.mjs --mode fake-model --runs 20 --warmup 3
node apps/desktop/scripts/mexerica/skyberga-bench.mjs --fixture /caminho/para/skyberga-fixture --locale pt-BR --out baseline.jsonl
```

Os testes unitários da bancada rodam automaticamente em `pnpm test` (`skyberga-bench.test.mjs`).

Para provar o motor de fundo num Mac ou num PC com Windows de verdade (12 × 7 na calculadora sem mexer no cursor nem no app da frente), use a [bancada de prova do motor](../../local-runtime/mexerica/engine-bench/README.md).

# Prova da atualização antes de anunciar uma versão (`feed-local.mjs`)

O fluxo `Mexerica prova atualizacao Windows` (disparo manual) instala a versão publicada, deixa o atualizador do próprio app baixar e instalar a nova a partir de um servidor local e confere se o app reabre com o perfil mantido. A versão publicada vem do GitHub Release dela e a nova vem dos arquivos de Windows de um run do `Mexerica envio Desktop` (guardados por 7 dias). Passe em `assinatura` o conteúdo do `latest.yml.sig` desse run, assinado e ainda não publicado. O app continua conferindo a assinatura do feed e o sha512 do instalador; a máquina descartável passa a confiar no certificado HTTPS do servidor local, porque o app instalado recusa `--ignore-certificate-errors`.

## openab reaproveitado no release

O fluxo `Mexerica openab assinado` compila na `main` o openab que o release do Desktop leva, sempre que o código dele ou o `local-runtime/prepare.mjs` muda (e uma vez por mês, porque um artefato dura no máximo 90 dias), e assina a origem de cada binário. No `Mexerica envio Desktop`, o job **Check the signed openab** repassa um binário só quando a assinatura prova que esse fluxo o compilou na `main`, para aquela plataforma e com o mesmo código do commit do release. Cada build confere o sha256 de novo antes de usar. O que não for provado é compilado no próprio release, como antes.

O resumo do run lista o que foi reaproveitado. Para obrigar o release a compilar tudo, apague os artefatos `openab-*` desse fluxo antes de disparar. Nenhum dos dois fluxos restaura o cache do Actions: restaurar um cache pode gravar qualquer arquivo na máquina antes da conferência.
