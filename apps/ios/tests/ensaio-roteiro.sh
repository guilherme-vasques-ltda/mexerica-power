monta atual; monta novo
rm -rf "$W/dd-atual" "$W/dd-novo"
limpa; instala novo-1024; abre "limpa sem conta"; abre "limpa primeira entrada" conta; abre "limpa de novo"
for c in light dark; do xcrun simctl ui "$U" appearance $c
limpa; instala atual-1024; LIVRE=1; abre "versao atual $c com conta" conta; LIVRE=; instala novo-1024; abre "por cima $c"; done
xcrun simctl ui "$U" appearance light
# cada tela abre pelo inicio, entao a medida cobre as duas
telas() { limpa; instala novo-1024; for d in berga-chat chat-release agent-ops; do export SIMCTL_CHILD_ENSAIO_DESTINO=$d; abre "$1 $d" conta; done; unset SIMCTL_CHILD_ENSAIO_DESTINO; }
telas iPhone
xcrun simctl shutdown "$U"; liga '^iPad Pro 13-inch'; telas iPad
