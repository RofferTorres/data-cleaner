#!/usr/bin/env bash
# Pubblica Data Cleaner sulla homelab, dal Mac, dalla cartella datacleaner/:
#
#   deploy/homelab/deploy.sh
#
# 1. fa la build in locale, così traduzioni e riferimenti mancanti fermano tutto prima di partire;
# 2. copia i sorgenti in /opt/stacks/datacleaner/incoming e li scambia con src/ (il precedente resta in src.prev);
# 3. tagga l'immagine attuale come datacleaner-web:prev, ricostruisce, aspetta l'health check;
#    se fallisce rimette codice e immagine precedenti;
# 4. installa o aggiorna datacleaner.caddy nel Caddy di infra, validandolo prima del reload.
#
# Variabili: HOMELAB (alias ssh, default "homelab"), STACK_DIR (default /opt/stacks/datacleaner).
set -euo pipefail

HOMELAB=${HOMELAB:-homelab}
STACK_DIR=${STACK_DIR:-/opt/stacks/datacleaner}
SITE_DIR=$(cd "$(dirname "$0")/../.." && pwd)

echo "→ build locale"
python3 "$SITE_DIR/tools/build.py" >/dev/null

echo "→ invio i sorgenti a $HOMELAB:$STACK_DIR"
ssh "$HOMELAB" "set -e; mkdir -p '$STACK_DIR'; rm -rf '$STACK_DIR/incoming'; mkdir -p '$STACK_DIR/incoming'"
(cd "$SITE_DIR" && COPYFILE_DISABLE=1 tar --no-xattrs --no-mac-metadata \
  --exclude ./dist --exclude ./.git --exclude ./fixtures --exclude ./design --exclude .DS_Store --exclude __pycache__ -czf - .) \
  | ssh "$HOMELAB" "tar -xzf - --warning=no-unknown-keyword -C '$STACK_DIR/incoming'"

ssh "$HOMELAB" "STACK_DIR='$STACK_DIR' bash -s" <<'REMOTE'
set -euo pipefail
cd "$STACK_DIR"
SITE_DST=/opt/stacks/infra/caddy/sites/datacleaner.caddy

rm -rf src.prev
[ -d src ] && mv src src.prev
mv incoming src
sed 's|context: ../..|context: ./src|' src/deploy/homelab/compose.yaml > compose.yaml

had_prev=0
if docker image inspect datacleaner-web >/dev/null 2>&1; then
  docker tag datacleaner-web datacleaner-web:prev
  had_prev=1
fi

healthy() {
  for _ in $(seq 1 20); do
    [ "$(docker inspect --format '{{.State.Health.Status}}' datacleaner-web 2>/dev/null)" = healthy ] && return 0
    sleep 3
  done
  return 1
}

rollback() {
  echo "✗ deploy fallito: rimetto la versione precedente" >&2
  docker compose logs --tail 40 site >&2 || true
  if [ "$had_prev" = 1 ] && [ -d src.prev ]; then
    rm -rf src.failed && mv src src.failed && mv src.prev src
    sed 's|context: ../..|context: ./src|' src/deploy/homelab/compose.yaml > compose.yaml
    docker tag datacleaner-web:prev datacleaner-web
    docker compose up -d --no-build && healthy || echo "✗ anche la versione precedente non risponde" >&2
  fi
  exit 1
}

echo "→ build e avvio"
docker compose config --quiet
docker compose up -d --build --remove-orphans || rollback
healthy || rollback

if ! cmp -s src/deploy/homelab/datacleaner.caddy "$SITE_DST"; then
  echo "→ aggiorno $SITE_DST"
  [ -f "$SITE_DST" ] && cp -p "$SITE_DST" "$SITE_DST.bak"
  cp src/deploy/homelab/datacleaner.caddy "$SITE_DST"
  if docker exec infra-caddy caddy validate --config /etc/caddy/Caddyfile >/dev/null 2>&1 \
     && docker exec infra-caddy caddy reload --config /etc/caddy/Caddyfile; then
    rm -f "$SITE_DST.bak"
  else
    echo "✗ datacleaner.caddy non valido: ripristino il precedente, Caddy non è stato toccato" >&2
    if [ -f "$SITE_DST.bak" ]; then mv "$SITE_DST.bak" "$SITE_DST"; else rm -f "$SITE_DST"; fi
    exit 1
  fi
fi

printf '→ attraverso infra-caddy: '
docker exec infra-caddy wget -qO /dev/null --header 'Host: datacleaner.vtstudio.dev' --header 'X-Forwarded-Proto: https' \
  http://127.0.0.1/ && echo ok || echo "non risponde (controlla datacleaner.caddy)"
docker compose ps --format 'table {{.Name}}\t{{.Status}}'
REMOTE

echo "✓ deploy completato: https://datacleaner.vtstudio.dev"
