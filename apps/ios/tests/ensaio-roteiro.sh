D() { xcrun simctl spawn "$U" defaults "$@"; }
tres() { limpa; instala $1-$2; abre "$1 pilha=$2 sem conta"; abre "$1 pilha=$2 primeira entrada" conta; abre "$1 pilha=$2 de novo com conta"; }
monta v84; tres v84 1024; tres v84 8192
monta fix
for c in light dark; do xcrun simctl ui "$U" appearance $c
limpa; instala v84-1024; abre "$c 84 com conta" conta; instala fix-1024; abre "$c conserto por cima da 84 que caiu"
limpa; instala v84-8192; abre "$c 84 usada com pilha grande" conta; D write $B mexerica.home.bar.order "inbox,aba-velha,berga,bots"; instala fix-1024; abre "$c conserto por cima da 84 usada, aba que nao existe"; abre "$c conserto por cima da 84 usada, de novo"
limpa; instala v84-1024; abre "$c 84 sem conta"; instala fix-1024; abre "$c conserto por cima da 84 sem conta"
done
