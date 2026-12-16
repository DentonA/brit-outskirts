# Isolated agent image (ISO-01/02). Contains Node and Claude Code only: no repository, no git
# credentials, no host files. The context package is the only mount; see run-isolated.ts.
FROM node:24-alpine
ARG CLAUDE_CODE_VERSION=2.1.310
RUN apk add --no-cache bash git ripgrep curl \
 && npm install -g @anthropic-ai/claude-code@${CLAUDE_CODE_VERSION} \
 && npm cache clean --force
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
