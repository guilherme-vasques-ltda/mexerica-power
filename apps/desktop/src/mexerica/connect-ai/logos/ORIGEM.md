# Origem dos logos de Conecte sua IA

As imagens são locais, sem requisições a servidores de marca durante o uso da tela. Os símbolos identificam o serviço selecionado; não indicam parceria, patrocínio ou endosso. A licença de um arquivo não é licença geral para usar a marca nele representada.

## Lobe Icons

Arquivos em `lobe/` vêm, sem alterações, do pacote [`@lobehub/icons-static-svg` 1.107.0](https://www.npmjs.com/package/@lobehub/icons-static-svg/v/1.107.0), [commit `979a584`](https://github.com/lobehub/lobe-icons/tree/979a584b5e04a0354532c3ec296092ce57d9a9c9). MIT, Copyright (c) 2023 LobeHub. O crédito está no `NOTICE` e a [licença completa](../../../../public/third-party/lobe-icons-MIT.txt) fica nos recursos distribuídos do Desktop.

| Cartões                                        | Arquivo original       |
| ---------------------------------------------- | ---------------------- |
| Amazon Bedrock                                 | `bedrock-color.svg`    |
| Ant Ling                                       | `ling-color.svg`       |
| Anthropic                                      | `anthropic.svg`        |
| Baseten                                        | `baseten.svg`          |
| Cerebras                                       | `cerebras-color.svg`   |
| Cloudflare AI Gateway                          | `cloudflare-color.svg` |
| Cloudflare Workers AI                          | `workersai-color.svg`  |
| DeepSeek                                       | `deepseek-color.svg`   |
| Fireworks                                      | `fireworks-color.svg`  |
| GitHub Copilot                                 | `githubcopilot.svg`    |
| GLM, Z.AI Coding Plan e Z.AI Coding Plan China | `zai.svg`              |
| Google Gemini                                  | `gemini-color.svg`     |
| Google Vertex AI                               | `vertexai-color.svg`   |
| Groq                                           | `groq.svg`             |
| Meta Muse                                      | `meta-color.svg`       |
| Microsoft Azure                                | `azure-color.svg`      |
| MiniMax Global e MiniMax China                 | `minimax-color.svg`    |
| Mistral                                        | `mistral-color.svg`    |
| Moonshot China                                 | `moonshot.svg`         |
| NVIDIA                                         | `nvidia-color.svg`     |
| OpenAI                                         | `openai.svg`           |
| OpenAI Codex                                   | `codex-color.svg`      |
| OpenCode Zen API e Go API                      | `opencode.svg`         |
| Qwen Token Plan Global e China                 | `qwen-color.svg`       |
| Together AI                                    | `together-color.svg`   |
| Typesafe                                       | `typesafeai.svg`       |
| xAI                                            | `xai.svg`              |

Os arquivos monocromáticos (`fill="currentColor"`) aparecem em preto, sempre num ladrilho branco com borda, então valem no modo claro e no escuro.

## Outros arquivos

| Cartões                                              | Origem e regra                                                                                                                                                                                                                                   |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Kimi e Kimi For Coding                               | Marca `K only` para fundo claro do [guia da Moonshot](https://moonshotai.github.io/Branding-Guide/).                                                                                                                                             |
| OpenRouter                                           | Glifo Grape da [página de marca](https://openrouter.ai/brand), sem alteração.                                                                                                                                                                    |
| Hugging Face                                         | `hf-logo.svg` do [kit oficial de marca](https://huggingface.co/datasets/huggingface/brand-assets/tree/f0f32c486dede7d548c2f02cb7efb62f655de595); [a página de marca](https://huggingface.co/brand) disponibiliza o símbolo para uso em projetos. |
| Xiaomi Global e Token Plan Europe, China e Singapore | `icons/xiaomi.svg` de [Simple Icons 16.41.0](https://www.npmjs.com/package/simple-icons/v/16.41.0), CC0-1.0, com a cor oficial `#FF6900` que o próprio Simple Icons registra para a marca (`xiaomi.svg`).                                        |
| Maritaca AI                                          | `favicon.svg` do [site oficial](https://www.maritaca.ai/favicon.svg), sem alteração (`maritaca.svg`).                                                                                                                                            |
| Vercel AI Gateway                                    | `icons/vercel.svg` de [Simple Icons 16.41.0](https://www.npmjs.com/package/simple-icons/v/16.41.0), CC0-1.0; o [guia de marca](https://vercel.com/geist/brands) prevê esse símbolo em conjuntos de várias marcas.                                |
| Verboo Code API                                      | Ícone do [site oficial](https://code.verboo.ai/icon-192x192.png), sem alteração.                                                                                                                                                                 |
| Experiential Labs                                    | Ícone da [plataforma oficial](https://platform.experientiallabs.ai/icon.svg), sem alteração.                                                                                                                                                     |
| Impossibl                                            | Ícone publicado pelo [Impossibl](https://impossibl.com/brand/impossibl-icon.png) nos metadados da documentação, sem alteração.                                                                                                                   |
| Concentrate AI                                       | Ícone do [site oficial](https://concentrate.ai/icon.svg), sem alteração.                                                                                                                                                                         |
| IA do Mexerica                                       | Símbolo de `brand/`, servido em `/mexerica/logo/`; `brand/LICENCA-DA-ARTE.md`.                                                                                                                                                                   |
| Outra IA compatível                                  | Ícone genérico `Plug` do Lucide, ISC.                                                                                                                                                                                                            |

## iOS e Android

Os cartões do celular usam os mesmos arquivos: `maritaca.svg` (acima), `fireworks-color.svg` e `zai.svg` do Lobe Icons. Ficam em `apps/ios/nuphos-ios/Assets.xcassets/connect-ai-*.imageset/` e `apps/android/app/src/main/assets/connect-ai-logos/`, com duas mudanças técnicas para os leitores de SVG do celular: largura e altura `1em` viram `24`, e `currentColor` vira preto (`#000000`). A licença MIT do Lobe Icons vai junto nos dois apps: no iOS como `lobe-icons-MIT.txt` (arquivo em `apps/ios/nuphos-ios/Mexerica/`, copiado para o pacote do app) e no Android como `connect-ai-logos/lobe-icons-MIT.txt`.

A logo da Maritaca aparece só como rótulo do provedor (cartões e seletor). O avatar do Bot Maritaca (`logo-maritaca` no iOS e `agent-logos/maritaca.svg` no Android) continua com o símbolo neutro do Mexerica, porque os [termos da Maritaca](https://www.maritaca.ai/termos/) reservam a marca e um avatar pode sugerir parceria.

## Quando a letra fica

A letra aparece só quando o provedor não tem logo pública. Hoje é o caso de **Radius**, do catálogo: não há site nem kit de marca identificável.
