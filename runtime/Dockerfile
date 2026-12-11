FROM docker.io/library/node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8
COPY runtime/package.json runtime/package-lock.json /opt/workflow-factory/
RUN npm ci --prefix /opt/workflow-factory --omit=dev --ignore-scripts --no-audit --no-fund \
    && ln -s /opt/workflow-factory/node_modules/.bin/codex /usr/local/bin/codex \
    && npm cache clean --force
COPY runtime/egress.mjs /opt/workflow-factory/egress.mjs
COPY runtime/keeper.mjs runtime/keeper-protocol.mjs runtime/capture-artifacts.mjs /opt/workflow-factory/
LABEL org.workflow-factory.runtime="1" org.workflow-factory.codex="0.166.0"
USER node
WORKDIR /workspace
CMD ["node", "/opt/workflow-factory/keeper.mjs"]
