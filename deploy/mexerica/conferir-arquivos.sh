#!/bin/sh
# Confere se o destino e a chave de cada armazenamento de arquivos combinam,
# com as variaveis que o backend recebe: a chave do RustFS da pilha so vai a
# http://rustfs:9000, e um endereco de fora so com https, com outra chave e se
# estiver na lista de origens aprovadas (arquivo arquivos-origens-aprovadas na
# pasta da pilha: uma origem https://<servidor> por linha, # comenta). O
# endereco inteiro tem de ser igual a uma linha: espaco, quebra de linha ou
# outro caractere de controle e recusado antes da comparacao.
# O override roda este arquivo antes de subir o backend (servico
# guarda-arquivos) e os scripts o rodam antes de mexer nos arquivos (funcao
# conferir_arquivos do backup/lib.sh). Nao mostra chave nenhuma. Sai com 0 se
# tudo combina e com 2 se nao.
set -eu

erro=0
LISTA=${ORIGENS_APROVADAS:-/origens-aprovadas}
recusar() {
  echo "ERRO: $1" >&2
  erro=1
}

# conferir NOME ENDERECO CHAVE_ID CHAVE_SECRETA
conferir() {
  if [ "$2" = http://rustfs:9000 ]; then
    if [ "$3" != "$RUSTFS_ACCESS_KEY" ] || [ "$4" != "$RUSTFS_SECRET_KEY" ]; then
      recusar "$1: o endereco e o RustFS da pilha, mas a chave nao e a dele (no .env, ARQUIVOS_S3_ENDPOINT vazio pede as tres linhas ARQUIVOS_S3_ vazias)"
    fi
    return 0
  fi
  case $2 in
    *[[:space:][:cntrl:]]*)
      recusar "$1: o endereco de fora tem espaco, quebra de linha ou outro caractere de controle (ARQUIVOS_S3_ENDPOINT no .env)"
      return 0
      ;;
    https://*) ;;
    *)
      recusar "$1: o endereco de fora precisa comecar com https:// (ARQUIVOS_S3_ENDPOINT no .env)"
      return 0
      ;;
  esac
  case ${2#https://} in
    '' | */* | *'?'* | *'#'* | *@* | rustfs | rustfs:*)
      recusar "$1: o endereco de fora deve ser so https://<servidor>, sem caminho e sem barra no fim, e nao pode ser o RustFS da pilha"
      ;;
  esac
  if [ -z "$3" ] || [ -z "$4" ]; then
    recusar "$1: falta a chave do endereco de fora (ARQUIVOS_S3_CHAVE_ID e ARQUIVOS_S3_CHAVE_SECRETA)"
  elif [ "$3" = "$RUSTFS_ACCESS_KEY" ] || [ "$4" = "$RUSTFS_SECRET_KEY" ]; then
    recusar "$1: a chave do endereco de fora e a do RustFS da pilha; use a chave do token do R2"
  fi
  if [ ! -f "$LISTA" ]; then
    recusar "$1: falta a lista de origens aprovadas (arquivos-origens-aprovadas na pasta da pilha)"
  elif ! sed -e 's/#.*//' -e 's/[[:space:]]//g' "$LISTA" | grep -qxF -- "$2"; then
    recusar "$1: o endereco de fora nao esta na lista de origens aprovadas (arquivos-origens-aprovadas na pasta da pilha); confira a conta antes de acrescenta-lo"
  fi
}

if [ -z "${RUSTFS_ACCESS_KEY:-}" ] || [ -z "${RUSTFS_SECRET_KEY:-}" ]; then
  recusar "falta a chave do RustFS da pilha (S3_ACCESS_KEY e S3_SECRET_KEY no .env)"
fi
# MEP-395 Lote 3: prefere o nome MEXERICA_*; o gemeo NUPHOS_* segue aceito
# (a receita escreve os dois, mas um .env manual pode ter so um deles).
conferir "arquivos de transferencia" "${MEXERICA_FILE_TRANSFER_S3_ENDPOINT:-${NUPHOS_FILE_TRANSFER_S3_ENDPOINT:-}}" "${MEXERICA_FILE_TRANSFER_S3_ACCESS_KEY_ID:-${NUPHOS_FILE_TRANSFER_S3_ACCESS_KEY_ID:-}}" "${MEXERICA_FILE_TRANSFER_S3_SECRET_ACCESS_KEY:-${NUPHOS_FILE_TRANSFER_S3_SECRET_ACCESS_KEY:-}}"
conferir "skills" "${MEXERICA_SKILLS_S3_ENDPOINT:-${ATLAS_SKILLS_S3_ENDPOINT:-}}" "${MEXERICA_SKILLS_S3_ACCESS_KEY_ID:-${ATLAS_SKILLS_S3_ACCESS_KEY_ID:-}}" "${MEXERICA_SKILLS_S3_SECRET_ACCESS_KEY:-${ATLAS_SKILLS_S3_SECRET_ACCESS_KEY:-}}"
[ "$erro" = 0 ] || exit 2
