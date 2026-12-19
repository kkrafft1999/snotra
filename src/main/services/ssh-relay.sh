#!/bin/sh
# Git's SSH inside the Linux sandbox (#1155) — the launcher, the half that
# runs outside the seccomp filter.
#
# The relay that scripts/patch-sandbox-runtime.js starts in the runtime's
# inner script hands every connection from the run to this script. It still
# runs inside bubblewrap — same files, same network namespace, the private
# key files as unreadable as for the run — but without the filter, so the ssh
# it starts can reach the ssh-agent. That is exactly what the run must not
# get on its own, so everything read here comes from the run and is checked
# before it is used: one request in the form ssh-relay-client.sh writes it,
# a host and a port, and one of git's three commands — never an ssh option,
# never anything to execute here. ssh goes out through the runtime's proxy,
# with its GIT_SSH_COMMAND, so the run's network rules apply unchanged.
# Writes go to the client's folder only, and to one empty marker file next
# to it that remembers a port-443 fallback for the run (#1598).
#
# The request, one line each:
#   SNOTRA-SSH 1 / the client's folder / -4, -6 or empty / port or empty /
#   host / GIT_PROTOCOL or empty / the command git wants run on the host
# then git's stream. `read` takes the lines a byte at a time, so the stream
# stays where ssh reads it.
#
# Its input and output are the TCP connection itself (socat's `nofork`):
# git's end of input reaches ssh as such, and when this script ends, the
# connection closes and git sees its end — even while git still has more to
# say, as after a failed sign-in.

# Programs by absolute PATH entries only, from /: the run's folder is where
# the relay starts, and a relative entry would find what the run put there.
cd / || exit 2
set -f
paths=
IFS=:
for entry in $PATH; do
  case $entry in /*) paths=${paths:+$paths:}$entry ;; esac
done
unset IFS
PATH=$paths
export PATH

IFS= read -r magic || exit 2
[ "$magic" = 'SNOTRA-SSH 1' ] || exit 2
IFS= read -r dir || exit 2
# The client's own folder from mktemp: errors and the exit status go there.
# Nothing written there could not be written by the run itself.
case $dir in /*/snotra-ssh.??????) ;; *) exit 2 ;; esac
[ -d "$dir" ] && [ ! -L "$dir" ] || exit 2

fail() {
  printf 'snotra-ssh-relay: %s\n' "$1" >>"$dir/stderr"
  printf '255\n' >"$dir/status"
  exit 255
}

IFS= read -r family && IFS= read -r port && IFS= read -r host \
  && IFS= read -r protocol && IFS= read -r command || fail 'incomplete request'
case $family in '' | -4 | -6) ;; *) fail 'invalid address family' ;; esac
case $port in '') ;; *[!0-9]* | ??????*) fail 'invalid port' ;; esac
case $host in '' | -* | *[!A-Za-z0-9._@:-]*) fail "invalid host: $host" ;; esac
case $protocol in *[!A-Za-z0-9=:._-]*) fail 'invalid GIT_PROTOCOL' ;; esac
case $command in
  "git-upload-pack '"* | "git-receive-pack '"* | "git-upload-archive '"*) ;;
  *) fail 'only git commands are relayed' ;;
esac

if [ -n "$protocol" ]; then
  GIT_PROTOCOL=$protocol
  export GIT_PROTOCOL
else
  unset GIT_PROTOCOL
fi

# The runtime's GIT_SSH_COMMAND comes from bubblewrap's environment, not from
# the run: ssh through the proxy with its credentials, connection sharing
# off. The checked values reach it as parameters, never as code. The first
# argument is the port, or empty; the rest go to ssh before the host.
run_ssh() {
  _port=$1
  shift
  [ -z "$_port" ] || set -- -p "$_port" "$@"
  [ -z "$family" ] || set -- "$family" "$@"
  [ -z "$protocol" ] || set -- "$@" -o SendEnv=GIT_PROTOCOL
  eval "${GIT_SSH_COMMAND:-ssh -o ControlMaster=no -o ControlPath=none}"' "$@" -- "$host" "$command"' 2>>"$dir/stderr"
}

# Networks that block outgoing port 22 (VPNs, guest Wi-Fi) leave GitHub and
# GitLab reachable on 443 (#1598), with the same host keys; ssh checks them
# under the name git asked for. sandbox-service.js and ssh-proxy.pl carry the
# same table.
name=${host#*@}
fallback=
case $name:${port:-22} in
  github.com:22) fallback=ssh.github.com ;;
  gitlab.com:22) fallback=altssh.gitlab.com ;;
esac
# No SSH server ever answered: the proxy could not open the tunnel. ssh has
# read nothing of git's stream by then, so trying again loses nothing.
unanswered() {
  grep -q 'Connection closed by UNKNOWN port 65535' "$dir/stderr" 2>/dev/null
}
# Within one run, a fallback that worked once goes first: a blocked port 22
# can take a minute to time out, and git connects more than once. The run's
# own temporary folder; whatever is written there the run could write itself.
marker=${dir%/*}/snotra-ssh-443-$name

status=
if [ -n "$fallback" ] && [ -e "$marker" ]; then
  run_ssh 443 -o "HostName=$fallback" -o "HostKeyAlias=$name"
  status=$?
  if [ "$status" -eq 255 ] && unanswered; then
    : >"$dir/stderr"
    status=
  fi
fi
if [ -z "$status" ]; then
  run_ssh "$port"
  status=$?
  # Port 22 is back: the next connection tries it first again.
  if [ -e "$marker" ] && ! unanswered; then rm -f "$marker"; fi
  if [ -n "$fallback" ] && [ "$status" -eq 255 ] && unanswered && [ ! -e "$marker" ]; then
    : >"$dir/stderr"
    run_ssh 443 -o "HostName=$fallback" -o "HostKeyAlias=$name"
    status=$?
    if [ "$status" -eq 255 ] && unanswered; then
      printf 'snotra-ssh-relay: no SSH server answered on %s:%s or %s:443\n' "$name" "${port:-22}" "$fallback" >>"$dir/stderr"
    else
      : >"$marker" 2>/dev/null
      printf 'snotra-ssh-relay: %s:%s is unreachable from this network, using %s:443\n' "$name" "${port:-22}" "$fallback" >>"$dir/stderr"
    fi
  fi
fi
printf '%s\n' "$status" >"$dir/status"
exit 0
