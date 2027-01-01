# Conversa de projeto compartilhado no app montado

Roteiro descartável: este ramo nunca é mesclado. App montado no commit, servidor e banco locais, três pessoas, cada uma com seu app, computador, Claude Code e IA simulada. Sem conta, sem segredo, nada pago. Usa o workflow "Mexerica prova motor" como está.

```sh
gh workflow run mexerica-prova-motor.yml --ref prova/projeto-equipe -f sistema=windows -f rodadas=1
gh workflow run mexerica-prova-motor.yml --ref prova/projeto-equipe -f sistema=macos -f rodadas=1
```

O artefato traz `passos.log`, `resultado.json`, as imagens e `pedidos.jsonl` (o que chegou às IAs simuladas).
