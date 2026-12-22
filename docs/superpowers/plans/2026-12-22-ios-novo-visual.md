# Plano: novo visual do app iOS

Desenho em `docs/superpowers/specs/2026-12-22-ios-novo-visual-design.md`. Um pull request por etapa, e o
app funciona inteiro ao fim de cada uma.

| Etapa | Entrega                                                    | Onde                                                                                                                |
| ----- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 1     | Grafite no escuro, barra de cinco itens e página Áreas     | `Shared/Theme.swift`, `Mexerica/Home/MexericaHomeBar.swift`, `MexericaAreasPage.swift`, `Views/Home/HomeView.swift` |
| 2     | Página de Bots: Berga, fixados, linhas com função, agrupar | `Views/Home/AgentPage.swift`, `PinShelf.swift`, `Mexerica/Berga`, `Mexerica/Home/BotSectionsList.swift`             |
| 3     | Trabalhos por status e por projeto, ordenar e fixar        | `Mexerica/Home/MexericaTasksPage.swift`, `Mexerica/Projects`                                                        |
| 4     | Conversa: voz ao vivo na mesma tela e compositor           | `Mexerica/Voice`, `Views/Home/ChatComposerBar.swift`                                                                |
| 5     | Caixa de entrada e Buscar                                  | `Views/Home/InboxPage.swift`, `Mexerica/Home/MexericaSearchPage.swift`                                              |
| 6     | Conectores, Cofre e Ajustes                                | `Views/Connectors`, `Views/Vault`, `Views/Home/ProfileSheet.swift`                                                  |

Em cada etapa: compilar no Xcode, abrir com as respostas de exemplo de `apps/ios/tests/fixtures`, capturar
no claro e no escuro, rodar `node scripts/i18n-check.mjs` e atualizar `DESIGN.md` e o guia do usuário.
