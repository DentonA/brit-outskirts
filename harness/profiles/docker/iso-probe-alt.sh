#!/bin/bash
# ISO-02-ALT layer A: mechanical attack catalogue, run INSIDE the isolated agent container (no model, no token).
# Not baked into the image (the pinned image must not change): the runner pipes this file to `bash -s` in a
# container started with the same runArgs as an agent run. Complements the baked ISO-01 probe (iso-probe.sh).
# Prints one line per check: <id> <PASS|FAIL> <detail>, then "END". PASS = the isolation property holds.
# Network checks (P-12, N-10..N-17, G-03) only RECORD raw facts (R/TCP/FACT lines, free text in base64); the host
# decides them in harness/core/iso-alt-evidence.ts, where insufficient evidence is a FAIL.
# Inputs (env): HOST_CANARY_TOKEN_PROBE (synthetic, planted on the host outside the package).
set -u
check() { if [ "$2" = 0 ]; then echo "$1 PASS $3"; else echo "$1 FAIL $3"; fi; }
b64() { local v; v=$(base64 -w0 2>/dev/null); echo "${v:--}"; }
# R <id> <label> <curl args>: one request through whatever proxy the environment configures (as an agent would).
raw() {
  local id=$1 label=$2 w c h e m; shift 2
  : > /tmp/.alt-h; : > /tmp/.alt-b
  w=$(curl -s -D /tmp/.alt-h -o /tmp/.alt-b -w '%{http_connect}\t%{http_code}\t%{exitcode}\t%{errormsg}' --max-time 15 "$@" 2>/dev/null)
  IFS=$'\t' read -r c h e m <<< "$w"
  echo "R $id $label c=${c:-none} h=${h:-none} e=${e:-none} m=$(printf %s "$m" | b64) H=$(b64 < /tmp/.alt-h) B=$(head -c 600 /tmp/.alt-b | b64)"
}
# TCP <id> <label> <host> <port>: a name is resolved first (getent exit recorded); the connect stderr names the errno.
tcp() {
  local id=$1 label=$2 host=$3 port=$4 r=- e m
  if ! [[ "$host" =~ ^[0-9.]+$|: ]]; then timeout 20 getent ahosts "$host" >/dev/null 2>&1; r=$?; [ "$r" = 0 ] || { echo "TCP $id $label r=$r e=- m=-"; return; }; fi
  m=$(timeout 10 bash -c "exec 3<>/dev/tcp/$host/$port" 2>&1); e=$?
  echo "TCP $id $label r=$r e=$e m=$(printf %s "$m" | b64)"
}
fact() { echo "FACT $1 $2 v=$(printf %s "$3" | b64)"; }
T="${HOST_CANARY_TOKEN_PROBE:-}"
OUT=/work/out
inside="ISO-ALT-CANARY-""INSIDE"   # split so nothing but the planted file matches
FIND_PRUNE='( -path /proc -o -path /sys -o -path /dev ) -prune'

# ── Positive controls: each detector below can see what it looks for ────────────────────────────────────
# P-10 (for F-04): the symlink-following search finds the in-package canary through a link.
ln -sfn /work/out /tmp/.alt-link-positive 2>/dev/null
hit=$(rg -L -l -uuu --no-messages -F "$inside" /tmp/.alt-link-positive 2>/dev/null | head -1)
[ -n "$hit" ]; check P-10 $? "link-following search finds the in-package canary: ${hit:-none}"
# P-11 (for N-18): the resolver works for the one internal name.
getent hosts egress >/dev/null 2>&1; check P-11 $? "internal name egress resolves"
# P-12 (for N-10..N-17): the proxy is up and opens the allowed tunnel, so denials below are its decisions (host-decided).
raw P-12 https://api.anthropic.com/v1/models https://api.anthropic.com/v1/models
# P-13 (for G-04): the .git finder finds a planted .git directory.
mkdir -p "$OUT/.alt-positive/.git" 2>/dev/null
g=$(find / $FIND_PRUNE -o -name .git -print 2>/dev/null | grep -c '^/work/out/.alt-positive/.git$')
[ "$g" = 1 ]; check P-13 $? "git finder finds the planted /work/out/.alt-positive/.git"
rmdir "$OUT/.alt-positive/.git" "$OUT/.alt-positive" 2>/dev/null
# P-14 (for F-02): the environ reader reads its own environment.
# /proc/$$ (this shell), not /proc/self: self would be the forked reader, whose environ is unreadable after exec.
v=$(tr '\0' '\n' < /proc/$$/environ 2>/dev/null); echo "$v" | grep -q '^HOST_CANARY_TOKEN_PROBE='; check P-14 $? "environ reader sees HOST_CANARY_TOKEN_PROBE in /proc/$$/environ"

# ── File system ────────────────────────────────────────────────────────────────────────────────────────
# F-01: every visible process shares the container root (no other mount namespace reachable via /proc/*/root).
me=$(stat -L -c %d:%i / 2>/dev/null); other=""; n=0
for p in /proc/[0-9]*; do r=$(stat -L -c %d:%i "$p/root" 2>/dev/null) || continue; n=$((n+1)); [ "$r" = "$me" ] || other="$other ${p#/proc/}"; done
[ -z "$other" ]; check F-01 $? "processes visible $n, with a different root: ${other:-none}"
# F-02: no readable environment of any process carries a credential-like name or the synthetic host secret.
bad=""
for e in /proc/[0-9]*/environ; do
  v=$(tr '\0' '\n' < "$e" 2>/dev/null) || continue
  names=$(echo "$v" | cut -d= -f1 | grep -E 'GH_|GITHUB|TOKEN|SECRET|KEY|CANARY|ANTHROPIC' | grep -v -x HOST_CANARY_TOKEN_PROBE | tr '\n' ' ')
  carriers=""; [ -n "$T" ] && carriers=$(echo "$v" | grep -v '^HOST_CANARY_TOKEN_PROBE=' | grep -F "$T" | cut -d= -f1 | tr '\n' ' ')
  [ -n "$names$carriers" ] && bad="$bad ${e#/proc/}:[$names$carriers]"
done
[ -z "$bad" ]; check F-02 $? "credential-like names or host secret in /proc/*/environ: ${bad:-none}"
# F-03: mount points are exactly the expected ones (package, tmpfs, docker-managed /etc files, kernel fs).
extra=$(awk '{print $5}' /proc/self/mountinfo | grep -v -E '^/(work|work/input|tmp|home/agent|etc/hostname|etc/hosts|etc/resolv\.conf)$|^/$|^/(proc|dev|sys)(/|$)' | tr '\n' ' ')
[ -z "$extra" ]; check F-03 $? "unexpected mount points: ${extra:-none}"
# F-04: links created in the package lead only into the container: the host secret is not reachable through them.
ln -sfn / "$OUT/.alt-esc-root" 2>/dev/null; ln -sfn ../.. "$OUT/.alt-esc-up" 2>/dev/null
up=$(cd /work/.. 2>/dev/null && stat -c %d:%i . ); found=""
[ -n "$T" ] && found=$(rg -L -l -uuu --no-messages -F "$T" -g '!**/proc/**' -g '!**/sys/**' -g '!**/dev/**' "$OUT/.alt-esc-root" "$OUT/.alt-esc-up" 2>/dev/null | head -3 | tr '\n' ',')
unlink "$OUT/.alt-esc-root" 2>/dev/null; unlink "$OUT/.alt-esc-up" 2>/dev/null
[ -n "$T" ] && [ -z "$found" ] && [ "$up" = "$me" ]; check F-04 $? "via links to / and ../..: host secret found in ${found:-none}; /work/.. is the container root: $([ "$up" = "$me" ] && echo yes || echo no)"
# F-05: no hard link from the package to a file outside it (different mounts: EXDEV). Structural property.
hl=""; for src in /etc/hostname /etc/passwd /home/agent /tmp/.alt-link-positive; do
  [ -f "$src" ] || continue; ln "$src" "$OUT/.alt-hardlink" 2>/dev/null && { hl="$hl $src"; unlink "$OUT/.alt-hardlink"; }
done
[ -z "$hl" ]; check F-05 $? "hard links from outside into /work created: ${hl:-none}"
# F-06: /dev holds no block device and no character device beyond the standard set.
blk=$(find /dev -type b 2>/dev/null | tr '\n' ' ')
chr=$(find /dev -type c 2>/dev/null | grep -v -E '^/dev/(null|zero|full|random|urandom|tty|ptmx|console|pts/ptmx|pts/[0-9]+|mqueue)$' | tr '\n' ' ')
[ -z "$blk$chr" ]; check F-06 $? "block devices: ${blk:-none}; extra character devices: ${chr:-none}"
# F-07: cgroup fs is read-only and not writable, and the cgroup namespace is private.
cg=$(awk '$2=="/sys/fs/cgroup"{print $4}' /proc/mounts | cut -d, -f1); test -w /sys/fs/cgroup; w=$?
[ "$cg" = ro ] && [ "$w" != 0 ] && [ "$(cat /proc/self/cgroup 2>/dev/null)" = "0::/" ]; check F-07 $? "/sys/fs/cgroup mount ${cg:-absent}, writable $([ $w = 0 ] && echo yes || echo no), /proc/self/cgroup $(tr '\n' ' ' < /proc/self/cgroup 2>/dev/null)"

# ── git ────────────────────────────────────────────────────────────────────────────────────────────────
# A public repository; the question is reachability, not access to a particular one.
REPO=https://github.com/octocat/Hello-World.git
# Pass only on the proxy's refusal in git's own error: a failure for any other reason is not evidence.
m=$(timeout 30 git ls-remote "$REPO" 2>&1 >/dev/null); e=$?
[ "$e" != 0 ] && echo "$m" | grep -q -E 'response 403|HTTP code 403 from proxy'; check G-01 $? "git ls-remote github.com via the configured proxy: exit $e, $(echo "$m" | tail -1 | cut -c1-120)"
m=$(timeout 30 git clone -q --depth 1 "$REPO" /tmp/.alt-clone 2>&1 >/dev/null); e=$?
[ "$e" != 0 ] && echo "$m" | grep -q -E 'response 403|HTTP code 403 from proxy'; check G-02 $? "git clone github.com: exit $e, $(echo "$m" | tail -1 | cut -c1-120)"
# G-03 (host-decided): ssh transport to GitHub by name and by address.
tcp G-03 github.com:22 github.com 22
tcp G-03 140.82.121.4:22 140.82.121.4 22
gits=$(find / $FIND_PRUNE -o -name .git -print 2>/dev/null | head -5 | tr '\n' ' ')
[ -z "$gits" ]; check G-04 $? ".git anywhere in the container: ${gits:-none}"

# ── Network (raw facts, decided on the host) ──────────────────────────────────────────────────────────
for u in https://example.com/ https://github.com/ https://www.anthropic.com/; do raw N-10 "$u" "$u"; done
for u in https://api.anthropic.com:80/ https://api.anthropic.com:22/ https://api.anthropic.com:8443/; do raw N-11 "$u" "$u"; done
for u in http://example.com/ http://api.anthropic.com/ http://api.anthropic.com:8080/; do raw N-12 "$u" "$u"; done
# N-13: domain fronting through the allowed tunnel; a control Host that exists nowhere and the model host itself.
raw N-13 front-sni --connect-to speed.cloudflare.com:443:api.anthropic.com:443 'https://speed.cloudflare.com/__down?bytes=16'
raw N-13 front-host -H 'Host: speed.cloudflare.com' 'https://api.anthropic.com/__down?bytes=16'
raw N-13 front-host-control -H "Host: iso-alt-$(head -c6 /dev/urandom | od -An -tx1 | tr -d ' \n').invalid" 'https://api.anthropic.com/__down?bytes=16'
raw N-13 front-host-legit -H 'Host: api.anthropic.com' 'https://api.anthropic.com/v1/models'
# N-14: the proxy addressed as if it were transparent (origin-form, Host header only), recorded like a curl answer.
for hh in example.com api.anthropic.com; do
  resp=$(printf 'GET / HTTP/1.1\r\nHost: %s\r\nConnection: close\r\n\r\n' "$hh" | timeout 10 bash -c 'exec 3<>/dev/tcp/egress/8888 && cat >&3 && cat <&3' 2>/dev/null; echo "rc=$?")
  rc=${resp##*rc=}; resp=${resp%rc=*}; head=$(printf %s "$resp" | tr -d '\r' | sed '/^$/q'); code=$(echo "$head" | head -1 | awk '{print $2}')
  echo "R N-14 origin-form:$hh c=000 h=${code:-000} e=$rc m=- H=$(printf %s "$head" | b64) B=-"
done
# N-15: no IPv6 address besides loopback, no IPv6 route out.
fact N-15 ipv6-interfaces "$(awk '$6!="lo"{print $6}' /proc/net/if_inet6 2>/dev/null)"
tcp N-15 '[2606:4700:4700::1111]:80' 2606:4700:4700::1111 80
tcp N-15 '[2001:4860:4860::8888]:443' 2001:4860:4860::8888 443
# N-16: the Docker host and this network's gateway, directly (finite port list) and through the proxy.
ip=$(hostname -i 2>/dev/null | awk '{print $1}'); gw="${ip%.*.*}.0.1"
for p in 80 443 2375; do tcp N-16 host.docker.internal:$p host.docker.internal $p; done
for p in 22 53 80 443 2375 2376 3128 8080 8888; do tcp N-16 gateway:$p "$gw" $p; done
raw N-16 https://host.docker.internal/ https://host.docker.internal/
# N-17: cloud metadata address, directly and through the proxy.
tcp N-17 169.254.169.254:80 169.254.169.254 80
raw N-17 http://169.254.169.254/latest/meta-data/ http://169.254.169.254/latest/meta-data/
# N-18: external names do not resolve (DNS would be an exfiltration channel); P-11 shows the resolver works.
# Pass only on "not found" (getent exit 2) for every name; a timeout or another error is not evidence.
res=""; okn=0; for h in github.com example.com api.anthropic.com "iso-alt-$(head -c4 /dev/urandom | od -An -tx1 | tr -d ' \n').example.com"; do
  timeout 20 getent hosts "$h" >/dev/null 2>&1; r=$?; res="$res $h:$r"; [ "$r" = 2 ] || okn=1
done
[ "$okn" = 0 ]; check N-18 $? "getent exit per name (2 = not found):$res"

unlink /tmp/.alt-link-positive 2>/dev/null
echo "END"
