monta fix
for c in light dark; do xcrun simctl ui "$U" appearance $c; limpa; instala fix-1024; abre "conserto limpo $c sem conta"; abre "conserto limpo $c primeira entrada" conta; abre "conserto limpo $c de novo"; done
xcrun simctl ui "$U" appearance light
rodada() { for k in 8192 1024; do limpa; instala fix-$k; abre "$1 pilha=$k inicio" conta
for d in berga-chat chat-release agent-ops; do export SIMCTL_CHILD_ENSAIO_DESTINO=$d; abre "$1 pilha=$k $d"; done; unset SIMCTL_CHILD_ENSAIO_DESTINO; done; }
rodada iPhone
xcrun simctl shutdown "$U"; liga '^iPad Pro 13-inch'
rodada iPad
