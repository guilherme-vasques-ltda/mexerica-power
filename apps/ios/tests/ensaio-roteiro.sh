rodada() { for k in 8192 1024; do limpa; instala fix-$k; abre "$1 pilha=$k inicio" conta
for d in berga-chat chat-release agent-ops; do export SIMCTL_CHILD_ENSAIO_DESTINO=$d; abre "$1 pilha=$k $d"; done; unset SIMCTL_CHILD_ENSAIO_DESTINO; done; }
rodada iPhone
ipad=$(xcrun simctl list devicetypes | sed -n 's/^iPad Pro 13-inch.*(\(com.*\))$/\1/p' | tail -1); xcrun simctl shutdown "$U"
U=$(xcrun simctl create ensaio-ipad "$ipad" "$rt"); xcrun simctl boot "$U"; xcrun simctl bootstatus "$U" -b >/dev/null; echo "ENSAIO $ipad"
rodada iPad
