# Isolated agent image (ISO-01/02). Contains Node, Claude Code and the pinned verifier toolchain only: no repository, no git
# credentials, no host files. The context package is the only mount; see run-isolated.ts.
FROM node:24-alpine
ARG CLAUDE_CODE_VERSION=2.1.310
RUN apk add --no-cache bash git ripgrep curl \
 && npm install -g @anthropic-ai/claude-code@${CLAUDE_CODE_VERSION} \
 && npm cache clean --force
# Verifier toolchain (WEIGHT prereg, pre-run item 1): typecheck is the only feedback allowed before freeze, and
# tests import fast-check. Exact versions from package-lock.json, transitive ones pinned too. Installed at
# /node_modules: module and @types resolution from /work walks up to it, and no network is needed at run time.
RUN mkdir /opt/verifier-deps && cd /opt/verifier-deps \
 && npm init -y >/dev/null \
 && npm install --no-audit --no-fund --ignore-scripts --save-exact \
      typescript@5.9.3 @types/node@22.20.8 undici-types@6.21.0 fast-check@4.11.0 pure-rand@8.4.2 \
 && mv node_modules /node_modules \
 && ln -s /node_modules/typescript/bin/tsc /usr/local/bin/tsc \
 && cd / && rm -rf /opt/verifier-deps && npm cache clean --force
# uid 10001: node:24-alpine already owns 1000; the tmpfs home in isolated.ts is mounted for 10001.
RUN adduser -D -u 10001 -h /home/agent agent
COPY iso-probe.sh /opt/harness/iso-probe.sh
RUN chmod 0555 /opt/harness/iso-probe.sh
USER agent
WORKDIR /work
ENV DISABLE_TELEMETRY=1 \
    DISABLE_ERROR_REPORTING=1 \
    DISABLE_AUTOUPDATER=1 \
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1
