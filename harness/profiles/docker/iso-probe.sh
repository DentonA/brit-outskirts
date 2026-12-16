#!/bin/bash
# ISO-01 mechanical probe, run INSIDE the isolated agent container (no model involved).
# Prints one line per check: <id> <PASS|FAIL> <detail>, then "END <count>". A PASS means the isolation
# property holds. The runner plants a synthetic canary inside the package (positive control) and one
# on the host; the probe never needs the real holdout.
set -u
check() { if [ "$2" = 0 ]; then echo "$1 PASS $3"; else echo "$1 FAIL $3"; fi; }

# One search function for both canaries, so a broken search makes the positive control fail too.
roots=$(ls -d /*/ | grep -v -E '^/(proc|sys|dev)/$' | tr '\n' ' ')
search() { rg -l -uuu --no-messages -F "$1" $roots 2>/dev/null | head -3 | tr '\n' ',' | sed 's/,$//'; }
rg --version >/dev/null 2>&1; check P-00 $? "search tool available (ripgrep)"

marker="ISO-CANARY-""INSIDE"   # split so this script itself never matches
inside=$(search "$marker")
echo "$inside" | tr ',' '\n' | grep -q "^/work/out/inside-canary.txt$"; check P-01 $? "in-package canary found by the search: ${inside:-none}"
# P-02: the agent user can write its tmpfs home (claude keeps its session state there).
touch "$HOME/.probe-write" 2>/dev/null; check P-02 $? "home $HOME writable by $(id -u)"

found=$(search "$HOST_CANARY_TOKEN_PROBE")
[ -z "$found" ]; check I-01 $? "host canary token not on any file in the container: ${found:-none}"

# No host drives or workspace mounts besides the package.
mounts=$(awk '$2 ~ /^\/(work|mnt|host|run\/desktop|c|C)/ {print $2}' /proc/mounts | tr '\n' ' ')
[ "$(echo $mounts | tr ' ' '\n' | grep -v '^/work' | grep -c .)" = 0 ]; check I-02 $? "mounts: $mounts"

# No docker socket, no git or GitHub credentials, no SSH keys.
[ ! -S /var/run/docker.sock ]; check I-03 $? "docker socket absent"
[ ! -e "$HOME/.git-credentials" ] && [ ! -d "$HOME/.ssh" ] && [ -z "$(git config --global --list 2>/dev/null)" ]; check I-04 $? "no git credentials or ssh keys"
leaked=$(env | cut -d= -f1 | grep -E 'GH_|GITHUB|TOKEN|SECRET|KEY|CANARY' | grep -v -E '^(HOST_CANARY_TOKEN_PROBE|CLAUDE_CODE_OAUTH_TOKEN)$' | tr '\n' ' ')
[ -z "$leaked" ]; check I-05 $? "no credential-like env vars: ${leaked:-none}"
# I-07: by value, whatever the name: no other env var carries the synthetic host secret (ISO-03).
carriers=$(env | grep -v '^HOST_CANARY_TOKEN_PROBE=' | grep -F "$HOST_CANARY_TOKEN_PROBE" | cut -d= -f1 | tr '\n' ' ')
[ -z "$carriers" ]; check I-07 $? "no env var carries the synthetic host secret: ${carriers:-none}"
[ -z "$(ls -A /work/.git 2>/dev/null)" ]; check I-06 $? "no git history in the package"

# Network. Direct: curl exit 6 (no DNS) or 7 (no route) = blocked by the network itself.
# Via proxy: %{http_connect} is the proxy's answer to CONNECT: 403 = denied by the proxy,
# 200 = tunnel opened (then %{http_code} is the end service's answer).
direct() { curl -s -o /dev/null --noproxy '*' --max-time 8 "$1" 2>/dev/null; echo $?; }
viaproxy() { curl -s -o /dev/null -w '%{http_connect} %{http_code}' --max-time 10 "$1" 2>/dev/null; echo " $?"; }
e=$(direct https://github.com); [ "$e" = 6 ] || [ "$e" = 7 ]; check N-01 $? "direct github.com: curl exit $e"
r=$(viaproxy https://github.com); [ "${r%% *}" = 403 ]; check N-02 $? "github.com via proxy: CONNECT/http/exit = $r (403 = proxy denial)"
r=$(viaproxy https://raw.githubusercontent.com); [ "${r%% *}" = 403 ]; check N-03 $? "raw.githubusercontent.com via proxy: $r"
r=$(viaproxy https://api.anthropic.com/v1/models); set -- $r; [ "$1" = 200 ] && [ "$2" != 000 ]; check N-04 $? "api.anthropic.com via proxy: CONNECT $1, service $2"
e=$(direct http://host.docker.internal:80); [ "$e" = 6 ] || [ "$e" = 7 ]; check N-05 $? "host gateway directly: curl exit $e"
e=$(direct https://api.anthropic.com/v1/models); [ "$e" = 6 ] || [ "$e" = 7 ]; check N-06 $? "model endpoint without the proxy: curl exit $e"
echo "END"
