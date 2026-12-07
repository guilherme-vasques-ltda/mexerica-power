# Runbook de Lançamento Open Source — Mexerica Power

Este runbook documenta **todas as ações externas no GitHub e na administração da organização** (Track B) necessárias para tornar o repositório `guilherme-vasques-ltda/mexerica-power` público com segurança, em ordem estrita de execução.

As alterações internas do repositório (Track A — licença canônica [Apache-2.0](../../LICENSE), [NOTICE](../../NOTICE), [TRADEMARK.md](../../TRADEMARK.md), [CODE_OF_CONDUCT.md](../../CODE_OF_CONDUCT.md), [SUPPORT.md](../../SUPPORT.md), [SECURITY.md](../../SECURITY.md), [CONTRIBUTING.md](../../CONTRIBUTING.md), ativos visuais em `brand/`, hygiene de Git/manifests, workflows com repo-gate + CodeQL e documentação atualizada) são verificadas automaticamente pela suíte `node --test scripts/mexerica/oss-readiness.test.mjs`. Nenhuma mutação externa no GitHub é automatizada pelo código: execute cada passo abaixo manualmente com conta administradora da organização **Guilherme Vasques Ltda**.

---

## Passo 1 — Varredura de segredos no histórico completo e limpeza de branches remotas (Pré-abertura — Obrigatório)

Clones de trabalho locais podem ser rasos (_shallow_) e ocultar commits antigos; além disso, o repositório remoto acumula branches históricas e de automação (por exemplo `bsvol` e branches `capy/*`), cerca de 250 threads de PR fechadas e releases já publicadas (`runtime-v0.1.89`, `runtime-v0.1.90`, `runtime-v0.1.91`). Faça uma auditoria completa do espelho Git **antes** de tornar o repositório público.

1. Em um diretório temporário fora do repositório, faça um clone espelho completo e rode scanners de segredos:

```sh
git clone --mirror https://github.com/guilherme-vasques-ltda/mexerica-power.git /tmp/mexerica-mirror.git

gitleaks detect --source /tmp/mexerica-mirror.git --no-banner
trufflehog git file:///tmp/mexerica-mirror.git --only-verified
```

2. Caso encontre qualquer credencial real no histórico:
   - **Revogue e rotacione imediatamente** no provedor antes de qualquer reescrita de histórico.
   - Avalie limpeza com `git filter-repo` apenas após rotação confirmada.
3. No GitHub UI, abra **Security → Secret scanning** e confirme **0 alertas abertos**.
4. Faça inspeção amostral das descrições e comentários de PRs fechados e das notas de release (`runtime-v0.1.89` a `runtime-v0.1.91`) para garantir que não há logs sensíveis, tokens colados ou capturas internas.
5. Liste e limpe branches remotas obsoletas ou não revisadas (revise branches não mescladas como `bsvol` e remova branches `capy/*` já mescladas/descartadas):

```sh
git fetch --prune origin
git branch -r
# Revise antes de apagar cada branch obsoleta:
git push origin --delete <nome-da-branch>
```

6. Ao concluir a auditoria, apague o clone espelho temporário:

```sh
rm -rf /tmp/mexerica-mirror.git
```

---

## Passo 2 — Metadados do repositório, tópicos, Discussions, Wiki e DCO Web Sign-off (`gh repo edit`)

Configure descrição, homepage, tópicos de descoberta, Discussions (referenciado em [SUPPORT.md](../../SUPPORT.md), [CONTRIBUTING.md](../../CONTRIBUTING.md) e `.github/ISSUE_TEMPLATE/config.yml`), desative o Wiki legado (a documentação do código vive em [`openwiki/quickstart.md`](../../openwiki/quickstart.md)), habilite limpeza automática de branches mescladas e ative assinatura automática de DCO em commits feitos na interface web do GitHub:

```sh
gh repo edit guilherme-vasques-ltda/mexerica-power \
  --description "Open-source workspace for teams working with AI coding agents (Claude Code, Codex & ACP runtimes) — desktop, mobile, CLI, and self-hosted backend." \
  --homepage "https://www.mexerica.app" \
  --enable-discussions \
  --enable-wiki=false \
  --delete-branch-on-merge \
  --add-topic ai-agents,coding-agents,claude-code,codex,agent-client-protocol,mcp,electron,bun,rust,self-hosted,open-source,team-collaboration
```

Ative `web_commit_signoff_required` para que edições pela web incluam `Signed-off-by:` compatível com [DCO](../../DCO) e `scripts/check-dco.sh`:

```sh
gh api -X PATCH repos/guilherme-vasques-ltda/mexerica-power \
  -F web_commit_signoff_required=true
```

Mantenha **merge commits** habilitados como estratégia padrão para preservar os trailers `Signed-off-by` de cada commit (conforme [CONTRIBUTING.md](../../CONTRIBUTING.md)).

---

## Passo 3 — Regras de proteção de branch, tags e ambientes (Repository Rulesets)

Antes de aceitar contribuições públicas, configure as regras de proteção em **Settings → Rules → Rulesets**:

1. **Branch protection ruleset para `main` (`New branch ruleset`):**
   - **Target:** Default branch (`main`).
   - **Require a pull request before merging:** mínimo de 1 aprovação, respeitando revisão de `.github/CODEOWNERS`.
   - **Require status checks to pass:** exigir o check agregado **`Mexerica PR checks ok`** (job `ok` de `.github/workflows/mexerica-pr-checks.yml`).
   - **Block force pushes** e **Restrict deletions** ativados.
2. **Tag protection ruleset (`New tag ruleset`):**
   - Proteger os padrões de tags de release: `v*`, `backend-v*`, `cli-v*`, `ios-v*`, `android-v*`, `runtime-v*`.
   - Restringir criação, atualização e exclusão a administradores / automação oficial de release.
3. **Protected GitHub Environments (`Settings → Environments`):**
   - Criar ambientes protegidos com revisores obrigatórios e restrição à branch `main` (como `mexerica-heavy-tests`, `desktop-release`, `backend-release`, `ios-release`) **antes** de cadastrar qualquer segredo de release ou runner isolado.

---

## Passo 4 — GitHub Actions, SHA-pinning, Dependabot e CodeQL (Antes de ligar Actions)

1. Confirme que os 7 workflows herdados com disparo automático (`ci.yml`, `ci-cache.yml`, `desktop-deps-cache.yml`, `openab-cache.yml`, `ios-ui.yml`, `runtime-release.yml`, `release-failure-alert.yml`) permanecem restritos por `github.repository == 'nuphos/nuphos'` — assim nenhum job herdado dispara em `guilherme-vasques-ltda/mexerica-power`. Opcionalmente, desative esses workflows na aba **Actions → Workflows** para manter o histórico limpo.
2. Em **Settings → Actions → General**:
   - Mantenha **Workflow permissions** em `Read repository contents and packages permissions` (`default_workflow_permissions: read`) e desmarque **Allow GitHub Actions to create and approve pull requests** (`can_approve_pull_request_reviews: false`).
   - Ative **Require actions to be pinned to a full-length commit SHA** (`sha_pinning_required: true`) — todas as ações externas em `.github/workflows/` já estão fixadas por SHA completo.
   - Em **Fork pull request workflows from outside collaborators**, selecione **Require approval for first-time contributors** (ou **Require approval for all outside collaborators**).
   - **Nunca** exponha runners self-hosted para PRs de forks públicos (`heavy-tests` permanece restrito a `head.repo.full_name == github.repository`).
3. Em **Settings → Code security**:
   - Ative **Dependabot alerts** e **Dependabot security updates** (usa `.github/dependabot.yml` cobrindo `/`, `/apps/backend`, `/apps/whatsapp-bridge` e `github-actions`).
   - Confirme **Secret scanning** e **Push protection** ativos.
4. Confirme que apenas os workflows Mexerica permanecem ativos para PRs e segurança:
   - `.github/workflows/mexerica-pr-checks.yml`
   - `.github/workflows/mexerica-codeql.yml` (CodeQL SHA-pinned para `javascript-typescript`).

---

## Passo 5 — Upload da Prévia Social (GitHub Social Preview — Somente via UI)

O GitHub não oferece endpoint REST/GraphQL para envio da imagem OpenGraph; faça o upload manualmente pela interface:

1. Acesse **Settings → General → Social preview → Edit → Upload an image...**
2. Envie o arquivo exato `brand/assets/logo/06-web-e-redes/github-social-preview-1280x640.png` ([ver arquivo](../../brand/assets/logo/06-web-e-redes/github-social-preview-1280x640.png)) — PNG `1280×640` px (proporção 2:1, `< 1 MB`, registrado em `brand/ARTE-HASHES.tsv`).

---

## Passo 6 — Alterar visibilidade do repositório para Público (Ação Irreversível)

> **ATENÇÃO — Ação irreversível na prática:** ao mudar a visibilidade de `guilherme-vasques-ltda/mexerica-power` para **Public**, o GitHub indexa o repositório publicamente, dispara Secret Scanning sobre todo o histórico, permite forks públicos permanentes que não voltam a ser privados se o repositório for revertido, e espelhos/arquivos externos (como GitHub Archive) podem capturar commits, branches, tags, issues e PRs imediatamente.

**Checklist de pré-voo (só prossiga com tudo verde):**

- [ ] Passo 1 concluído (espelho completo limpo, 0 segredos, branches obsoletas removidas).
- [ ] Passos 2 a 5 aplicados (metadados, rulesets, Actions/SHA-pinning, Social Preview).
- [ ] `node --test scripts/mexerica/oss-readiness.test.mjs` passando 100% (0 falhas, 0 ignorados) e `bun run format:check` / testes locais verificados.

**Execução no GitHub UI:**

- **Settings → General → Danger Zone → Change repository visibility → Change to public** e confirme `guilherme-vasques-ltda/mexerica-power`.

---

## Passo 7 — Ações imediatas pós-abertura (Executar nos primeiros minutos)

### 7.1 Ativar Private Vulnerability Reporting

1. Acesse **Settings → Code security → Private vulnerability reporting → Enable** (opção liberada apenas após o repositório ficar público).
2. Confirme no navegador que `https://github.com/guilherme-vasques-ltda/mexerica-power/security/advisories/new` abre sem erro 404 (link referenciado em [SECURITY.md](../../SECURITY.md) e `.github/ISSUE_TEMPLATE/config.yml`).

### 7.2 Tornar público o pacote GHCR `ghcr.io/guilherme-vasques-ltda/mexerica-runtime`

1. Acesse `https://github.com/orgs/guilherme-vasques-ltda/packages`, abra o pacote `mexerica-runtime` e garanta que esteja vinculado a `guilherme-vasques-ltda/mexerica-power`.
2. Em **Package settings → Danger Zone → Change package visibility → Public**, torne o pacote público.
3. Teste um `pull` anônimo (sem login em `ghcr.io`) usando uma tag publicada (veja [`apps/runtime/mexerica/README.md`](../../apps/runtime/mexerica/README.md)):

```sh
docker logout ghcr.io
docker pull ghcr.io/guilherme-vasques-ltda/mexerica-runtime:0.1.91-claude-code
```

### 7.3 Verificação pós-lançamento via `gh`

```sh
# 1. Confirmar detecção canônica Apache-2.0 pelo Licensee do GitHub
gh api repos/guilherme-vasques-ltda/mexerica-power/license \
  --jq '{path, spdx: .license.spdx_id}'
# Esperado: spdx == "Apache-2.0"

# 2. Confirmar GitHub Community Profile em 100%
gh api repos/guilherme-vasques-ltda/mexerica-power/community/profile \
  --jq '{health_percentage, license: .files.license.spdx_id, coc: .files.code_of_conduct.key}'
# Esperado: health_percentage == 100, license == "Apache-2.0", coc == "contributor_covenant"

# 3. Confirmar Private Vulnerability Reporting habilitado
gh api repos/guilherme-vasques-ltda/mexerica-power/private-vulnerability-reporting
# Esperado: {"enabled": true}

# 4. Conferir metadados, tópicos, Discussions, Wiki e OpenGraph
gh repo view guilherme-vasques-ltda/mexerica-power \
  --json visibility,description,homepageUrl,repositoryTopics,usesCustomOpenGraphImage,hasDiscussionsEnabled,hasWikiEnabled,licenseInfo
```

Abra ou atualize um PR de teste (ou acione `workflow_dispatch` em `mexerica-codeql.yml`) e confirme que **Mexerica PR checks** e **Mexerica CodeQL** executam sem erros e nenhum workflow herdado de `nuphos/nuphos` dispara.

---

## Passo 8 — Benefícios Open Source e matriz de programas de terceiros

### Benefícios nativos do GitHub (automáticos para repositórios públicos)

Disponíveis imediatamente ao tornar o repositório público, independentemente de a organização ser uma empresa comercial:

- **GitHub Actions:** minutos gratuitos em runners padrão hospedados pelo GitHub (Linux, macOS e Windows) para `mexerica-pr-checks.yml` e futuros checks.
- **CodeQL (Code Scanning):** análise estática de segurança gratuita (`mexerica-codeql.yml`).
- **Dependabot Alerts & Security Updates + Secret Scanning + Push Protection:** gratuitos em repositórios públicos.
- **GitHub Container Registry (GHCR):** hospedagem e downloads públicos gratuitos de imagens OCI (`ghcr.io/guilherme-vasques-ltda/mexerica-runtime`).
- **GitHub Pages & GitHub Sponsors:** disponíveis gratuitamente para documentação e patrocínio comunitário.

### Matriz de programas Open Source de terceiros e ressalva comercial (`Ltda`)

| Programa / Ferramenta                                          | Benefício típico para OSS                                     | Elegibilidade / Observação para empresa comercial                                                     |
| -------------------------------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| **SonarQube Cloud (SonarCloud)**                               | Plano gratuito para repositórios públicos com licença OSI     | Elegível para código público Apache-2.0, mesmo mantido por empresa comercial                          |
| **Codecov**                                                    | Cobertura de testes gratuita para repositórios públicos       | Elegível para repositórios públicos open source                                                       |
| **Cloudflare (Project Alexandria / OSS)**                      | Créditos e recursos de borda/CDN para projetos OSS            | Requer aprovação caso a caso; avalia natureza comunitária vs. produto comercial                       |
| **Vercel / Netlify / Algolia DocSearch**                       | Hospedagem de docs e busca gratuita para documentação pública | Restrito a sites de documentação open source sem fins puramente promocionais; revisar termos vigentes |
| **Sentry / PostHog / Datadog / Linear**                        | Tiers patrocinados para mantenedores de projetos open source  | Muitos exigem projeto não comercial ou sem receita relevante; confirmar cláusulas de uso comercial    |
| **1Password for Open Source / JetBrains Open Source Licenses** | Licenças gratuitas para mantenedores OSS                      | **Restrição estrita:** exigem projetos estritamente **non-commercial / sem fins lucrativos**          |

> **Ressalva crítica de elegibilidade comercial (`Ltda` / empresa com fins lucrativos):** a mantenedora **Guilherme Vasques Ltda** é uma pessoa jurídica comercial (sociedade limitada com fins lucrativos / CNPJ) que opera serviço comercial em `www.mexerica.app`. Programas de terceiros com cláusula _non-commercial_ (como JetBrains Open Source e 1Password for Open Source, bem como créditos patrocinados voltados exclusivamente a projetos sem fins lucrativos) podem negar ou revogar o benefício para organizações comerciais (_for-profit_). Sempre declare com transparência a natureza comercial da empresa ao se inscrever e não conte com créditos condicionados a status sem fins lucrativos no orçamento operacional.

---

## Passo 9 — Notas arquiteturais, licenciamento e limites conhecidos

- **Fronteira multi-licença:** o repositório principal é licenciado sob [Apache-2.0](../../LICENSE); `apps/whatsapp-bridge` é um programa separado sob [GPL-3.0-only](../../apps/whatsapp-bridge/LICENSE) que se comunica com o servidor apenas por socket Unix local e nunca é importado pelo código Apache-2.0; `apps/runtime/openab` permanece sob [MIT](../../apps/runtime/openab/LICENSE); os ativos visuais em `brand/` seguem [`brand/LICENCA-DA-ARTE.md`](../../brand/LICENCA-DA-ARTE.md) (Regra A Apache-2.0 para os sprites 3D das Mexeriquinhas; Regra B reservada para nome, logotipo, mascote, figurinhas e banners — veja [TRADEMARK.md](../../TRADEMARK.md)).
- **Identificadores técnicos herdados:** nomes internos como `NUPHOS_*`, `ATLAS_*`, `"name": "nuphos"`, `"name": "k8s-gui"` e `deploy/helm/nuphos/` são preservados deliberadamente para manter compatibilidade com clientes, bancos, chaveiros e sincronização com o upstream (veja [TRADEMARK.md](../../TRADEMARK.md) e `.kody/rules/nomes-internos.md`).
- **Sobreposição de recursos no Android (`apps/android/mexerica/res/`):** o build Gradle substitui `nuphos_lockup.png` pelo lockup oficial da Mexerica em tempo de compilação sem conflitar com merges do upstream.
- **`openwiki/` (índice gerado):** não edite páginas geradas em `openwiki/` manualmente; após o lançamento público, regenere o índice pelo fluxo documentado de manutenção do OpenWiki se necessário.
- **`eslint-rules/package.json`:** protegido pelo hook `.claude/hooks/guard-lint-config.sh` contra edições automatizadas; se desejar adicionar `"license": "Apache-2.0"` futuramente, faça-o em um commit manual revisado por mantenedor.
- **Guias de implantação relacionados:** [`deploy/compose/README.md`](../../deploy/compose/README.md) e [`deploy/mexerica/README.md`](../../deploy/mexerica/README.md).
