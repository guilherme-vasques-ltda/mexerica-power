monta atual; monta novo
rm -rf "$W/dd-atual" "$W/dd-novo"
for c in light dark; do xcrun simctl ui "$U" appearance $c
limpa; instala novo-1024; abre "limpa $c sem conta"; abre "limpa $c primeira entrada" conta; abre "limpa $c de novo"
limpa; instala atual-1024; LIVRE=1; abre "versao atual $c com conta" conta; LIVRE=; instala novo-1024; abre "por cima $c"; abre "por cima $c, de novo"; done
xcrun simctl ui "$U" appearance light
telas() { limpa; instala novo-1024; abre "$1 inicio" conta; for d in berga-chat chat-release agent-ops; do export SIMCTL_CHILD_ENSAIO_DESTINO=$d; abre "$1 $d"; done; unset SIMCTL_CHILD_ENSAIO_DESTINO; }
telas iPhone
xcrun simctl shutdown "$U"; liga '^iPad Pro 13-inch'; telas iPad
