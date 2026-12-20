FROM mcr.microsoft.com/playwright:v1.56.1-noble@sha256:f1e7e01021efd65dd1a2c56064be399f3e4de00fd021ac561325f2bfbb2b837a
ARG APP_UID=1000
ARG APP_GID=1000
WORKDIR /app
COPY renderer/package*.json ./renderer/
COPY server/package*.json ./server/
RUN npm ci --prefix renderer && npm ci --prefix server --omit=dev && mkdir -p /data && chown ${APP_UID}:${APP_GID} /data
COPY --chown=pwuser:pwuser renderer ./renderer
COPY --chown=pwuser:pwuser server ./server
COPY --chown=pwuser:pwuser firmware/informer/connection-fixtures.json ./firmware/informer/connection-fixtures.json
USER ${APP_UID}:${APP_GID}
ENV DATA_DIR=/data PORT=8088 HOME=/tmp
EXPOSE 8088
CMD ["node", "server/main.js"]
