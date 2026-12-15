#!/usr/bin/env bash
#
# Interactive launcher for the Parivar app.
#
#   .dev/scripts/run.cmd          Windows: double-click, or run from any shell
#   bash .dev/scripts/run.sh      Git Bash / Linux / macOS
#
# It asks WHAT to run and on which PORT, frees the port if you say so, and runs
# the app in this window. Ctrl+C stops everything it started.
#
# Every question has a default (press Enter), and every answer can be given up
# front, which skips the question:
#
#   run.sh --mode dev --port 3000 --kill    # free the port without asking
#   run.sh --mode stop --port 3000          # only free the port
#   run.sh --yes                            # take every default
#
#   -m, --mode dev      next dev, hot reload, database from .env (default)
#              prod     production build, then next start, database from .env
#              demo     next dev on a throwaway local MySQL with sample data
#                       (MySQL is downloaded the first time; data is lost on exit)
#              stop     stop whatever is using the port, start nothing
#   -p, --port N        default: PORT from the environment or .env, else 3000
#   -k, --kill          if the port is busy, kill whatever holds it
#   --no-build          prod: reuse the existing .next build
#   -y, --yes           never ask; use defaults (a busy port then moves to the
#                       next free one unless --kill is given)
#   -h, --help          show this
#
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
cd "$APP_DIR" || { echo "cannot enter $APP_DIR"; exit 1; }

# ---------------------------------------------------------------- output ----

if [ -t 1 ]; then
    B=$'\033[1m'; DIM=$'\033[2m'; RED=$'\033[31m'; GRN=$'\033[32m'; YLW=$'\033[33m'; CYN=$'\033[36m'; R=$'\033[0m'
else
    B=''; DIM=''; RED=''; GRN=''; YLW=''; CYN=''; R=''
fi
say()  { printf '%s\n' "$*"; }
info() { printf '%s\n' "${CYN}>${R} $*"; }
ok()   { printf '%s\n' "${GRN}ok${R} $*"; }
warn() { printf '%s\n' "${YLW}!${R} $*"; }
die()  { printf '%s\n' "${RED}x${R} $*" >&2; exit 1; }

# ------------------------------------------------------------- arguments ----

MODE=''; PORT_ARG=''; KILL=0; YES=0; BUILD=1
need() { [ $# -ge 2 ] && [ -n "$2" ] || die "$1 needs a value (try --help)"; }
while [ $# -gt 0 ]; do
    case "$1" in
        -m|--mode)  need "$@"; MODE="$2"; shift 2 ;;
        -p|--port)  need "$@"; PORT_ARG="$2"; shift 2 ;;
        -k|--kill)  KILL=1; shift ;;
        --no-build) BUILD=0; shift ;;
        -y|--yes)   YES=1; shift ;;
        -h|--help)  sed -n '2,29p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
        *)          die "unknown option: $1 (try --help)" ;;
    esac
done

# With no terminal on stdin there is nobody to answer, so behave as --yes
# rather than hanging on a read that can never complete.
[ -t 0 ] || YES=1

# ask VAR "Question" default — Enter (or --yes) takes the default.
ask() {
    local __var="$1" __q="$2" __def="$3" __ans=''
    if [ "$YES" = 1 ]; then
        printf '%s %s\n' "$__q" "${DIM}[$__def] (auto)${R}"
    else
        read -r -p "$__q ${DIM}[$__def]${R} " __ans || __ans=''
    fi
    printf -v "$__var" '%s' "${__ans:-$__def}"
}

# ------------------------------------------------------------ environment ---

case "$(uname -s 2>/dev/null)" in
    MINGW*|MSYS*|CYGWIN*) OS=windows ;;
    Linux*)               OS=linux ;;
    Darwin*)              OS=mac ;;
    *)                    OS=unknown ;;
esac

# One setting, as the app sees it: the shell's own value, else .env.local, else
# .env. The files are read, never sourced: they are not shell scripts.
env_value() {
    if [ -n "${!1+x}" ]; then printf '%s' "${!1}"; return 0; fi
    local f
    for f in .env.local .env; do
        [ -f "$f" ] && grep -qE "^[[:space:]]*$1[[:space:]]*=" "$f" || continue
        grep -E "^[[:space:]]*$1[[:space:]]*=" "$f" | tail -n 1 | tr -d '\r' \
            | sed -e 's/^[^=]*=[[:space:]]*//' \
                  -e '/^"/{s/^"\([^"]*\)".*$/\1/;b' -e '}' \
                  -e "/^'/{s/^'\([^']*\)'.*$/\1/;b" -e '}' \
                  -e 's/[[:space:]]*#.*$//' -e 's/[[:space:]]*$//'
        return 0
    done
}

command -v node >/dev/null 2>&1 || die "node is not on PATH — install Node.js 22+ first"

say ""
say "${B}Parivar — launcher${R}"
say "  app   $APP_DIR"
say "  git   $(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo '-') @ $(git rev-parse --short HEAD 2>/dev/null || echo '-')"
say "  node  $(node -v)"
say ""

# --------------------------------------------------------------- 1. mode ----

if [ -z "$MODE" ]; then
    say "${B}What do you want to run?${R}"
    say "  1) dev   — hot reload, database from .env"
    say "  2) prod  — production build, then start, database from .env"
    say "  3) demo  — hot reload on a throwaway local database with sample data"
    say "  4) stop  — only free the port, start nothing"
    ask MODE "Choose 1-4" 1
    say ""
fi
case "$MODE" in
    1|dev)  MODE=dev ;;
    2|prod) MODE=prod ;;
    3|demo) MODE=demo ;;
    4|stop) MODE=stop ;;
    *)      die "not a choice: $MODE (dev, prod, demo or stop)" ;;
esac

# A local run on the .env database is not a sandbox: saves are real, and the
# app's own reminder timer (src/instrumentation.js) runs here too.
if [ "$MODE" = dev ] || [ "$MODE" = prod ]; then
    DB_HOST_V="$(env_value DB_HOST)"
    case "$DB_HOST_V" in
        '')
            warn "DB_HOST is not set (.env missing?) — the app will try a MySQL on this computer" ;;
        localhost|127.0.0.1|::1) ;;
        *)
            warn "Database: ${B}$(env_value DB_NAME) @ $DB_HOST_V${R} — not on this computer."
            warn "What you save is saved there, and due meeting reminders are really sent."
            warn "To try things safely, choose ${B}demo${R}." ;;
    esac
    say ""
fi

# --------------------------------------------------------------- 2. port ----

# PID(s) listening on a TCP port, one per line; empty when the port is free.
port_pids() {
    local port="$1"
    case "$OS" in
        windows)
            netstat -ano 2>/dev/null | tr -d '\r' \
                | awk -v p=":$port" '$1 == "TCP" && $4 == "LISTENING" && substr($2, length($2) - length(p) + 1) == p { print $5 }' \
                | sort -u
            ;;
        *)
            if command -v lsof >/dev/null 2>&1; then
                lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null | sort -u
            elif command -v ss >/dev/null 2>&1; then
                ss -ltnpH "sport = :$port" 2>/dev/null | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u
            elif command -v fuser >/dev/null 2>&1; then
                fuser "$port"/tcp 2>/dev/null | tr -s ' ' '\n' | grep -E '^[0-9]+$' | sort -u
            fi
            ;;
    esac
}

pid_name() {
    case "$OS" in
        windows) tasklist //FI "PID eq $1" //FO CSV //NH 2>/dev/null | tr -d '\r' | head -n 1 | cut -d, -f1 | tr -d '"' ;;
        *)       ps -p "$1" -o comm= 2>/dev/null ;;
    esac
}

# Is this process a Next server of THIS project (an earlier run left behind)?
is_ours() {
    local cmd dir
    case "$OS" in
        windows)
            dir="$(cygpath -m "$APP_DIR")"
            cmd="$(powershell.exe -NoProfile -Command "(Get-CimInstance Win32_Process -Filter 'ProcessId=$1').CommandLine" 2>/dev/null </dev/null | tr -d '\r' | tr '\\' '/')"
            ;;
        *)
            dir="$APP_DIR"
            cmd="$(ps -p "$1" -o args= 2>/dev/null)"
            ;;
    esac
    cmd="$(printf '%s' "$cmd" | tr '[:upper:]' '[:lower:]')"; dir="$(printf '%s' "$dir" | tr '[:upper:]' '[:lower:]')"
    case "$cmd" in *"$dir/node_modules/next/"*) return 0 ;; *) return 1 ;; esac
}

kill_pid() {
    case "$OS" in
        # /T takes the children too — `next dev` is a parent with workers.
        windows) taskkill //F //T //PID "$1" >/dev/null 2>&1 ;;
        *)       kill "$1" 2>/dev/null; sleep 1; kill -0 "$1" 2>/dev/null && kill -9 "$1" 2>/dev/null; true ;;
    esac
}

# Kill everything on a port and wait for the socket to be released.
free_port() {
    local port="$1" pid
    for pid in $(port_pids "$port"); do info "stopping pid $pid ($(pid_name "$pid"))"; kill_pid "$pid"; done
    for _ in 1 2 3 4 5 6 7 8 9 10; do [ -z "$(port_pids "$port")" ] && return 0; sleep 0.5; done
    return 1
}

next_free_port() {
    local p="$1"
    while [ -n "$(port_pids "$p")" ]; do p=$((p + 1)); done
    echo "$p"
}

valid_port() { case "$1" in ''|*[!0-9]*|??????*) return 1 ;; esac; [ "$1" -ge 1 ] && [ "$1" -le 65535 ]; }

if [ -n "$PORT_ARG" ]; then
    PORT_N="$PORT_ARG"
else
    DEF_PORT="$(env_value PORT)"
    ask PORT_N "${B}Which port?${R}" "${DEF_PORT:-3000}"
fi
valid_port "$PORT_N" || die "not a port: $PORT_N"

while :; do
    PIDS="$(port_pids "$PORT_N")"
    if [ -z "$PIDS" ]; then
        [ "$MODE" = stop ] && { ok "nothing is running on port $PORT_N"; exit 0; }
        break
    fi

    say ""
    warn "Port ${B}$PORT_N${R} is in use:"
    ALL_OURS=1
    for pid in $PIDS; do
        if is_ours "$pid"; then NOTE='this project'; else NOTE='another program'; ALL_OURS=0; fi
        say "    pid $pid  $(pid_name "$pid")  ${DIM}($NOTE)${R}"
    done

    if [ "$MODE" = stop ]; then
        # Asking to stop this project is already the answer; anything else is confirmed.
        if [ "$KILL" = 0 ] && [ "$ALL_OURS" = 0 ]; then
            [ "$YES" = 1 ] && die "that is not this project — add --kill to stop it anyway"
            ask CONFIRM "Stop it anyway? (y/N)" N
            case "$CONFIRM" in y|Y|yes|YES) ;; *) say "cancelled."; exit 0 ;; esac
        fi
        free_port "$PORT_N" || die "port $PORT_N is still held — try from an administrator window"
        ok "port $PORT_N is free"
        exit 0
    fi

    FREE="$(next_free_port $((PORT_N + 1)))"
    if [ "$KILL" = 1 ]; then CHOICE=1
    elif [ "$YES" = 1 ]; then CHOICE=2
    else
        say "  1) Kill it and use port $PORT_N"
        say "  2) Use another port (next free: $FREE)"
        say "  3) Cancel"
        # An old run of this project is safe to replace; somebody else's program is not.
        [ "$ALL_OURS" = 1 ] && DEF=1 || DEF=2
        ask CHOICE "Choose 1-3" "$DEF"
    fi
    case "$CHOICE" in
        1)
            if free_port "$PORT_N"; then ok "port $PORT_N is free"; break; fi
            [ "$YES" = 1 ] && die "port $PORT_N is still held — try from an administrator window"
            warn "port $PORT_N is still held — try from an administrator window, or use another port"
            KILL=0
            ;;
        2)
            if [ "$YES" = 1 ]; then PORT_N="$FREE"; info "using port $PORT_N instead"
            else
                ask PORT_N "Port" "$FREE"
                valid_port "$PORT_N" || die "not a port: $PORT_N"
            fi
            ;;
        3) say "cancelled."; exit 0 ;;
        *) warn "not a choice: $CHOICE" ;;
    esac
done
say ""

# ------------------------------------------------------------------ run -----

NEXT_BIN="node_modules/next/dist/bin/next"
if [ ! -f "$NEXT_BIN" ]; then
    info "node_modules is missing — running npm install"
    npm install || die "npm install failed"
fi

CHILDREN=''; WEB_STARTED=0; DB_PORT_N=''; DB_LOG=''
cleanup() {
    local status="${1:-0}" pid wpid
    trap - INT TERM HUP EXIT
    [ -n "$CHILDREN" ] && { say ""; info "stopping…"; }
    for pid in $CHILDREN; do
        if [ "$OS" = windows ]; then
            wpid="$(cat "/proc/$pid/winpid" 2>/dev/null || true)"
            [ -n "$wpid" ] && taskkill //F //T //PID "$wpid" >/dev/null 2>&1
        fi
        kill "$pid" 2>/dev/null
    done
    # `next dev` serves from a worker that can outlive its parent and keep the
    # port. Both ports were free before we started, so what is on them is ours.
    [ "$WEB_STARTED" = 1 ] && for pid in $(port_pids "$PORT_N"); do kill_pid "$pid"; done
    [ -n "$DB_PORT_N" ] && for pid in $(port_pids "$DB_PORT_N"); do kill_pid "$pid"; done
    [ -n "$DB_LOG" ] && rm -f "$DB_LOG"
    wait 2>/dev/null
    exit "$status"
}
trap 'cleanup 0' INT TERM HUP
trap 'cleanup $?' EXIT

if [ "$MODE" = demo ]; then
    DB_PORT_N="$(next_free_port "${DEV_DB_PORT:-3307}")"
    # Shell values win over .env in both Next and the db scripts, so nothing
    # below can reach the database in .env.
    export DEV_DB_PORT="$DB_PORT_N" DB_HOST=127.0.0.1 DB_PORT="$DB_PORT_N" DB_USER=root DB_PASSWORD='' DB_NAME=parivar
    export SEED_ADMIN_PHONE=9999999999 SEED_ADMIN_PASSWORD=parivar123 SEED_ADMIN_NAME='Demo Admin'
    DB_LOG="$(mktemp)"
    info "starting a throwaway MySQL on port $DB_PORT_N (the first time it is downloaded: several minutes)"
    node scripts/dev-db.mjs >"$DB_LOG" 2>&1 &
    DB_PID=$!
    CHILDREN="$DB_PID"
    until grep -q 'MySQL ready' "$DB_LOG"; do
        kill -0 "$DB_PID" 2>/dev/null || { cat "$DB_LOG"; die "the throwaway MySQL did not start"; }
        sleep 1
    done
    ok "MySQL is ready"
    npm run --silent db:schema || die "could not create the tables"
    npm run --silent db:seed -- --demo || die "could not add the sample data"
    say ""
fi

if [ "$MODE" = prod ]; then
    if [ "$BUILD" = 1 ]; then
        info "building…"
        npm run build || die "build failed — nothing was started"
        ok "build finished"
        say ""
    fi
    [ -f .next/BUILD_ID ] || die "no production build in .next — run without --no-build"
fi

say "${B}${GRN}Starting${R} ${B}$MODE${R} on ${B}http://localhost:$PORT_N${R}   ${DIM}(Ctrl+C to stop)${R}"
[ "$MODE" = demo ] && say "  sign in with ${B}9999999999${R} / ${B}parivar123${R}"
say ""
WEB_STARTED=1
if [ "$MODE" = prod ]; then
    node "$NEXT_BIN" start -p "$PORT_N" &
else
    node "$NEXT_BIN" dev -p "$PORT_N" &
fi
WEB_PID=$!
CHILDREN="$CHILDREN $WEB_PID"
wait "$WEB_PID"
STATUS=$?
[ "$STATUS" = 0 ] || warn "the app stopped with status $STATUS"
cleanup "$STATUS"
