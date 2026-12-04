FROM node:24-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f AS portal
WORKDIR /renderer
COPY renderer/package.json renderer/package-lock.json ./
RUN npm ci --ignore-scripts --omit=optional

FROM espressif/idf@sha256:59df146f64aa0b13886a13a74682ad157482b446f5cc16582500803c95c71401
RUN apt-get update && apt-get install -y --no-install-recommends libssl-dev && rm -rf /var/lib/apt/lists/*
COPY --from=portal /usr/local/bin/node /usr/local/bin/node
COPY --from=portal /renderer/node_modules/mustache /renderer/node_modules/mustache
