# Prova do Navegador no canto no Mac

Este ramo é só para a prova. Não mesclar.

1. No ramo `prova/corner-browser-mac`, ajuste `REV` em `montar-corner.sh` para o commit do corte e envie o ramo.
2. Rode `gh workflow run mexerica-prova-motor.yml --ref prova/corner-browser-mac -f sistema=macos -f rodadas=1`.
3. Baixe o artefato `prova-motor-macos-<run-id>-1` da rodada. Abra `corner-cases.json`: 16 pedidos, 4 entregas manuais, saída imediata, `checks.switch`, `checks.urdu.light`/`dark` e `checks.liveTheme` precisam passar. Em `corner-smoke.json`, confirme `noAutomaticPost: true`.
4. Confira as capturas `corner-urdu-bar-*`, `corner-urdu-corner-*` e `corner-urdu-result-*`, nos dois temas. A página de teste e a conta são fictícias.
