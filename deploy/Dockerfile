FROM python:3.9-alpine AS build
WORKDIR /site
COPY LICENSE LICENSE
COPY i18n i18n
COPY src src
COPY tools tools
COPY deploy/Caddyfile deploy/Caddyfile
RUN python3 tools/build.py

FROM caddy:2.11.7-alpine
ENV XDG_CONFIG_HOME=/tmp/config XDG_DATA_HOME=/tmp/data
# Port 8080 needs no capability; with it the binary would not start under cap_drop ALL and no-new-privileges.
RUN setcap -r /usr/bin/caddy
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /site/dist /srv
USER 65534:65534
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
