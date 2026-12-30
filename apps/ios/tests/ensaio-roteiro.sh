D() { xcrun simctl spawn "$U" defaults "$@"; }
for c in light dark; do xcrun simctl ui "$U" appearance $c
limpa; instala v83-1024; abre "$c 83 com conta" conta; abre "$c 83 usada"; instala fix-1024; abre "$c conserto por cima da 83"; abre "$c conserto por cima da 83, de novo"
limpa; instala v83-1024; abre "$c 83 sem conta"; instala fix-1024; abre "$c conserto por cima da 83 sem conta"
limpa; instala v83-1024; abre "$c 83 com conta" conta; instala v84-1024; abre "$c 84 por cima da 83"; instala fix-1024; abre "$c conserto por cima da 84 que caiu"
limpa; instala v84-8192; abre "$c 84 usada com pilha grande" conta; D write $B mexerica.home.bar.order "inbox,aba-velha,berga,bots"; D read $B | cut -c1-200 | head -30; instala fix-1024; abre "$c conserto por cima da 84 usada, com aba que nao existe"
limpa; instala v84-1024; abre "$c 84 sem conta"; instala fix-1024; abre "$c conserto por cima da 84 sem conta"
done
