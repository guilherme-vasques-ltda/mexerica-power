monta novo
limpa; instala novo-1024; abre "limpa sem conta"; abre "limpa primeira entrada" conta; abre "limpa de novo"
xcrun simctl ui "$U" appearance dark; abre "escuro"; xcrun simctl ui "$U" appearance light
for d in berga-chat chat-release agent-ops; do export SIMCTL_CHILD_ENSAIO_DESTINO=$d; abre "$d"; done
