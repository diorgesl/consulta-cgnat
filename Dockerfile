FROM node:22-alpine

ENV NODE_ENV=production \
    WEB_PORT=8080 \
    TZ=UTC

WORKDIR /app

COPY --chown=node:node server.js hubsoft.js sgp.js db.js ./

# Banco do cadastro de Graylogs; o volume herda o dono node.
RUN mkdir -p /app/data && chown node:node /app/data

USER node

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD wget -qO- "http://127.0.0.1:${WEB_PORT}/health" >/dev/null || exit 1

CMD ["node", "server.js"]
