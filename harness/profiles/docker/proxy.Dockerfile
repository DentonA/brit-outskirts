# Egress proxy for the isolated agent: only the model endpoint is reachable (CONNECT allowlist).
FROM alpine:3.22
RUN apk add --no-cache tinyproxy
COPY proxy.conf /etc/tinyproxy/tinyproxy.conf
COPY proxy.allow /etc/tinyproxy/allow
EXPOSE 8888
CMD ["tinyproxy", "-d", "-c", "/etc/tinyproxy/tinyproxy.conf"]
