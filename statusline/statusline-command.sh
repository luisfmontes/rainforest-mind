#!/usr/bin/env bash
# Ponto de entrada da statusline instalado fora do repositorio.
#
# Acha a versao mais nova do statusline.py dentro do cache do plugin e a executa,
# passando o JSON da barra por stdin. Roda fora do repositorio porque a barra do
# harness precisa disso sempre, mesmo quando o plugin nao esta instalado.

set -u

# A raiz de busca sai da variavel RAINFOREST_STATUSLINE_CACHE, com default que
# cobre as duas pastas de configuracao (trabalho e pessoal). A variavel existe
# para a bateria poder provar as tres bordas sem depender do plugin instalado.
# Recebe a raiz (sem curinga de versao); a busca acrescenta o nivel de versao.
CACHE_ROOT="${RAINFOREST_STATUSLINE_CACHE:-$(cd ~ 2>/dev/null && pwd || echo "$HOME")/.claude*/plugins/cache/rainforest-mind/rainforest-mind}"

# Escolhe o statusline.py com mtime mais novo. Se a ordenacao do ls -1t sobre
# o diretorio nao der isso de forma confiavel (edge cases de cache de disco ou
# fuso), ordene pelo mtime do proprio statusline.py.
STATUSLINE=$(ls -1t $CACHE_ROOT/*/statusline/statusline.py 2>/dev/null | head -1)

if [ -z "$STATUSLINE" ]; then
  # Nao achou nada: sai 0 em silencio, sem imprimir nada e sem mensagem de erro.
  # Barra vazia e ruim; barra que trava ou suja o harness e pior.
  exit 0
fi

# Achou: exec do interpretador preservando stdin, porque o harness manda o JSON
# da barra por stdin.
# python3 primeiro (no Ubuntu so ele existe), python depois (no Windows o
# instalador cria so esse). No Windows, qualquer um dos dois pode ser o atalho da
# Microsoft Store, que mora em WindowsApps e nao roda nada: so ali vale gastar um
# processo para provar que ele executa. O /dev/null impede a sonda de comer o JSON.
for cand in python3 python; do
  caminho=$(command -v "$cand" 2>/dev/null) || continue
  case "$caminho" in
    */WindowsApps/*) "$cand" -c '' </dev/null >/dev/null 2>&1 || continue ;;
  esac
  exec "$cand" "$STATUSLINE"
done

# Nenhum interpretador: sai 0 em silencio, como no caso "nenhum casamento" —
# barra vazia e ruim; barra que trava ou suja o harness e pior.
exit 0
