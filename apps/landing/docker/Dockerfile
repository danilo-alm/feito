# A landing estática servida pelo Caddy. O contexto é apps/landing, com dist/ já gerado pela build
# (fotos do app, HTML de cada idioma e o ID do Umami entram lá, não aqui).
FROM caddy:2.10-alpine
# A porta 8080 dispensa a capability de abrir portas baixas que o binário traz; sem ela, o contêiner
# roda com todas as capabilities removidas (cap_drop: ALL no compose.yaml).
RUN apk add --no-cache --virtual .setcap libcap && setcap -r /usr/bin/caddy && apk del .setcap
COPY docker/Caddyfile /etc/caddy/Caddyfile
COPY dist /srv
USER 1000:1000
EXPOSE 8080
