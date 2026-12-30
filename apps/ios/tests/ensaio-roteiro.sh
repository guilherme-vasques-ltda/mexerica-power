monta v83
for k in 1024 8192; do limpa; instala v83-$k; abre "v83 pilha=$k sem conta"; abre "v83 pilha=$k primeira entrada" conta; abre "v83 pilha=$k de novo com conta"; done
monta fix
for c in light dark; do xcrun simctl ui "$U" appearance $c
limpa; instala v83-1024; abre "$c 83 com conta" conta; abre "$c 83 usada"; instala fix-1024; abre "$c conserto por cima da 83"; abre "$c conserto por cima da 83, de novo"
limpa; instala v83-1024; abre "$c 83 sem conta"; instala fix-1024; abre "$c conserto por cima da 83 sem conta"
done
