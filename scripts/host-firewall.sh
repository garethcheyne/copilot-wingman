#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  host-firewall.sh — only let the reverse proxy reach Wingman's published ports
# ─────────────────────────────────────────────────────────────────────────────
#  Run as root on the Docker host. Docker publishes ports through its own
#  iptables rules, so ufw/INPUT rules do not apply to them; the supported
#  place for your own rules is the DOCKER-USER chain, which this script uses.
#
#  It creates a WINGMAN-FW chain that RETURNs (lets through) new connections
#  from the allow-list and DROPs every other new connection, and jumps to it
#  from DOCKER-USER for each Wingman host port. Established/related traffic is
#  never sent to the chain, so open connections are left alone.
#
#  DOCKER-USER sees packets after Docker's DNAT (destination = container port),
#  so the ports are matched on conntrack's ORIGINAL destination port
#  (-m conntrack --ctorigdstport), i.e. the host port the client connected to.
#
#  USAGE
#    sudo scripts/host-firewall.sh                  # apply (idempotent)
#    sudo scripts/host-firewall.sh --dry-run        # print the rules only
#    sudo scripts/host-firewall.sh --remove         # take the rules out again
#    sudo scripts/host-firewall.sh --status         # show the current rules
#    sudo scripts/host-firewall.sh --allow 10.0.0.5 --ports 3200,3000
#
#  Settings, first match wins: the --allow / --ports flags, then these
#  variables in the environment, then the same names in the repo's .env:
#    WINGMAN_FW_ALLOW  comma-separated source IPs/CIDRs (required to apply)
#    WINGMAN_FW_PORTS  comma-separated host ports (default: PROXY_PORT and
#                      WEB_PORT from .env, else 3200,3000)
#
#  Notes
#    • IPv4 only. Wingman's ports are published on an IPv4 address
#      (PROXY_BIND / WEB_BIND), so there is no IPv6 path to them.
#    • The Docker host itself can still connect (its traffic does not pass
#      through FORWARD / DOCKER-USER).
#    • Requires Docker's iptables firewall backend (the default). With the
#      nftables backend there is no DOCKER-USER chain and the script stops.
#
#  PERSISTING ACROSS REBOOTS
#    Docker keeps DOCKER-USER rules across `systemctl restart docker`, but they
#    are lost on reboot. Either:
#
#    a) iptables-persistent (simple):
#         apt install iptables-persistent
#         scripts/host-firewall.sh
#         netfilter-persistent save        # writes /etc/iptables/rules.v4
#       This saves the whole ruleset, Docker's own chains included; Docker
#       rebuilds those at start-up, so re-run this script and save again after
#       changing the allow-list or ports.
#
#    b) a systemd unit that re-applies the rules after Docker starts
#       (/etc/systemd/system/wingman-firewall.service):
#         [Unit]
#         Description=Wingman port allow-list (DOCKER-USER)
#         After=docker.service
#         Requires=docker.service
#         [Service]
#         Type=oneshot
#         RemainAfterExit=yes
#         ExecStart=/opt/copilot-wingman/scripts/host-firewall.sh
#         ExecStop=/opt/copilot-wingman/scripts/host-firewall.sh --remove
#         [Install]
#         WantedBy=multi-user.target
#       then: systemctl daemon-reload && systemctl enable --now wingman-firewall
#
#  CHECK IT
#    From the reverse proxy:   curl -sI http://<this host>:<WEB_PORT>/login
#    From any other machine:   the same command must time out.
# ─────────────────────────────────────────────────────────────────────────────

set -euo pipefail

CHAIN="WINGMAN-FW"
TAG="wingman-firewall"
# Read one KEY=value from the repo's .env without executing the file.
ENV_FILE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/.env"
env_file_value() {
  [[ -f "$ENV_FILE" ]] || return 0
  grep -E "^$1=" "$ENV_FILE" | tail -n 1 | cut -d= -f2- | sed -e 's/[[:space:]]*#.*$//' -e 's/^["'\'']//' -e 's/["'\'']$//' || true
}
ALLOW="${WINGMAN_FW_ALLOW:-$(env_file_value WINGMAN_FW_ALLOW)}"
DEFAULT_PORTS="$(env_file_value PROXY_PORT)"; DEFAULT_PORTS="${DEFAULT_PORTS:-3200},$(env_file_value WEB_PORT)"
[[ "$DEFAULT_PORTS" == *, ]] && DEFAULT_PORTS="${DEFAULT_PORTS}3000"
PORTS="${WINGMAN_FW_PORTS:-$(env_file_value WINGMAN_FW_PORTS)}"
PORTS="${PORTS:-$DEFAULT_PORTS}"
MODE="apply"
DRY_RUN=0
IPT="${IPTABLES:-iptables}"

usage() { sed -n '2,25p' "$0"; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
    --remove)  MODE="remove" ;;
    --status)  MODE="status" ;;
    --allow)   ALLOW="${2:?--allow needs a value}"; shift ;;
    --allow=*) ALLOW="${1#*=}" ;;
    --ports)   PORTS="${2:?--ports needs a value}"; shift ;;
    --ports=*) PORTS="${1#*=}" ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done

IFS=',' read -r -a ALLOW_LIST <<<"${ALLOW// /}"
IFS=',' read -r -a PORT_LIST  <<<"${PORTS// /}"

# ── Validate input ───────────────────────────────────────────────────────────
for p in "${PORT_LIST[@]}"; do
  if ! [[ "$p" =~ ^[0-9]+$ ]] || (( p < 1 || p > 65535 )); then
    echo "Invalid port: '$p'" >&2; exit 2
  fi
done
for a in "${ALLOW_LIST[@]}"; do
  [[ "$a" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}(/[0-9]{1,2})?$ ]] \
    || { echo "Invalid IPv4 address/CIDR: '$a'" >&2; exit 2; }
done
if [[ "$MODE" == "apply" ]]; then
  [[ ${#ALLOW_LIST[@]} -gt 0 && ${#PORT_LIST[@]} -gt 0 ]] \
    || { echo "Set WINGMAN_FW_ALLOW in .env (or pass --allow) to the address of your reverse proxy" >&2; exit 2; }
fi

# ── Helpers ──────────────────────────────────────────────────────────────────
run() {
  if [[ $DRY_RUN -eq 1 ]]; then
    echo "$IPT $*"
  else
    "$IPT" "$@"
  fi
}

require_root() {
  [[ $DRY_RUN -eq 1 ]] && return 0
  [[ $EUID -eq 0 ]] || { echo "Run as root (or use --dry-run)." >&2; exit 1; }
  command -v "$IPT" >/dev/null || { echo "$IPT not found" >&2; exit 1; }
  "$IPT" -n -L DOCKER-USER >/dev/null 2>&1 || {
    echo "No DOCKER-USER chain: is Docker running with its iptables backend?" >&2
    exit 1
  }
}

# Delete every DOCKER-USER rule that jumps to our chain (any port).
remove_jumps() {
  if [[ $DRY_RUN -eq 1 ]]; then
    echo "# delete every DOCKER-USER rule with '-j $CHAIN', e.g.:"
    for p in "${PORT_LIST[@]}"; do
      echo "$IPT -D DOCKER-USER -p tcp -m conntrack --ctstate NEW --ctorigdstport $p -m comment --comment $TAG -j $CHAIN"
    done
    return 0
  fi
  local rule
  while rule="$(grep -m1 -- "-j $CHAIN\$" <<<"$("$IPT" -S DOCKER-USER)" || true)"; [[ -n "$rule" ]]; do
    # "-A DOCKER-USER <spec>" → "-D DOCKER-USER <spec>"; the comment has no
    # spaces, so word-splitting the spec is safe.
    # shellcheck disable=SC2086
    "$IPT" -D ${rule#-A }
  done
}

chain_exists() { "$IPT" -n -L "$CHAIN" >/dev/null 2>&1; }

# ── Modes ────────────────────────────────────────────────────────────────────
do_status() {
  echo "== DOCKER-USER"; "$IPT" -n -v --line-numbers -L DOCKER-USER
  echo; echo "== $CHAIN"
  if chain_exists; then "$IPT" -n -v --line-numbers -L "$CHAIN"; else echo "(not present)"; fi
}

do_remove() {
  remove_jumps
  if [[ $DRY_RUN -eq 1 ]]; then
    run -F "$CHAIN"; run -X "$CHAIN"
  elif chain_exists; then
    run -F "$CHAIN"; run -X "$CHAIN"
  fi
  [[ $DRY_RUN -eq 1 ]] || echo "Wingman firewall rules removed."
}

do_apply() {
  # 1. (Re)build the allow-list chain.
  if [[ $DRY_RUN -eq 1 ]] || ! chain_exists; then run -N "$CHAIN"; fi
  run -F "$CHAIN"
  for a in "${ALLOW_LIST[@]}"; do
    run -A "$CHAIN" -s "$a" -m comment --comment "$TAG" -j RETURN
  done
  run -A "$CHAIN" -m comment --comment "$TAG" -j DROP

  # 2. Replace the jumps from DOCKER-USER (drops jumps for ports no longer
  #    listed). Only NEW connections are checked: established/related traffic
  #    never enters the chain.
  remove_jumps
  for p in "${PORT_LIST[@]}"; do
    run -I DOCKER-USER 1 -p tcp -m conntrack --ctstate NEW --ctorigdstport "$p" \
        -m comment --comment "$TAG" -j "$CHAIN"
  done

  if [[ $DRY_RUN -eq 0 ]]; then
    echo "Wingman ports ${PORTS} now accept new connections only from: ${ALLOW}"
    echo "Persist with 'netfilter-persistent save' or the systemd unit (see header)."
  fi
}

require_root
case "$MODE" in
  apply)  do_apply ;;
  remove) do_remove ;;
  status)
    [[ $DRY_RUN -eq 1 ]] && { echo "--status cannot be combined with --dry-run" >&2; exit 2; }
    do_status ;;
esac
