# Projeto com vários Agentes no app montado (Mac e Windows)

Roteiro descartável: este ramo nunca é mesclado. App montado no commit, servidor e banco locais, Claude Code, Codex e OpenCode de verdade e IA simulada. Sem conta, sem segredo, nada pago. Usa o workflow "Mexerica prova motor" como está.

Rodar num commit de corte (`<sha>`):

```sh
git fetch origin
git switch -c prova/projeto-corte <sha>
git checkout origin/prova/projeto-varios-agentes -- apps/desktop/scripts/mexerica/prova-motor
git commit -sm "prova: projeto com vários Agentes"
git push -u origin prova/projeto-corte
gh workflow run mexerica-prova-motor.yml --ref prova/projeto-corte -f sistema=windows -f rodadas=1
gh workflow run mexerica-prova-motor.yml --ref prova/projeto-corte -f sistema=macos -f rodadas=1
```

A execução fica verde só se tudo passar. O artefato traz `passos.log`, `resultado.json`, as imagens (claro, escuro, urdu) e `pedidos.jsonl` (o que chegou à IA simulada).

Com a conversa de equipe desligada (padrão) o roteiro confere que nada dela aparece. Contra um servidor mais antigo, num segundo ramo, some `apps/desktop/scripts/mexerica/prova-motor/servidor.txt` com o SHA completo do commit dele.
