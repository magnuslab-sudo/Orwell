#!/bin/bash
# Every variant of e2e-votacoes-do-fundador.mjs, one after the other (the machine is shared:
# one browser pair at a time). Each run has its own alarm. Usage: bash scripts/e2e-votacoes-do-fundador-todas.sh [etiqueta]
cd "$(dirname "$0")/.." || exit 1
etiqueta="${1:-gate}"
falhas=0
for criador in fundador admin; do
  for privada in 0 1; do
    for motor in chromium webkit; do
      for ecra in computador telemovel; do
        echo "== CRIADOR=$criador PRIVADA=$privada MOTOR=$motor ECRA=$ecra"
        CRIADOR=$criador PRIVADA=$privada MOTOR=$motor ECRA=$ecra perl -e 'alarm 600; exec @ARGV' \
          node --dns-result-order=ipv4first scripts/e2e-votacoes-do-fundador.mjs "$etiqueta" 2>&1 | grep -E "FALHA|verificações|Variante"
        [ "${PIPESTATUS[0]}" -eq 0 ] || falhas=$((falhas + 1))
      done
    done
  done
done
echo "variantes a falhar: $falhas"
[ "$falhas" -eq 0 ]
