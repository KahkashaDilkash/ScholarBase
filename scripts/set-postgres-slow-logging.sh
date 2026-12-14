#!/usr/bin/env bash
set -euo pipefail

# Changes only PostgreSQL's diagnostic statement-duration logging on the
# explicitly selected self-hosted Supabase database. It does not restart
# containers, cancel queries, or modify application data.

SSH_HOST="${SCHOLARBASE_SSH_HOST:-ubuntu@100.114.43.64}"
SSH_KEY="${SCHOLARBASE_SSH_KEY:-$HOME/.ssh/scholarbase_oracle}"
DB_CONTAINER=""
DB_ROLE="${SCHOLARBASE_DB_ROLE:-supabase_admin}"
THRESHOLD_MS="5000"
ACTION="enable"

usage() {
  cat <<'EOF'
Usage:
  scripts/set-postgres-slow-logging.sh --container supabase-db-<suffix>
  scripts/set-postgres-slow-logging.sh --container supabase-db-<suffix> --reset

Options:
  --container NAME       Exact production Supabase PostgreSQL container.
  --threshold-ms MS      Log completed statements at or above MS (default: 5000).
  --role ROLE            PostgreSQL role (default: supabase_admin).
  --reset                Remove the diagnostic override instead of enabling it.
  --host SSH_HOST        Override the SSH target.
  --key SSH_KEY          Override the SSH private-key path.
  -h, --help             Show this help.

The container is required because the host may contain more than one Supabase
stack. Check scripts/diagnosis.md to identify which database the production
app actually uses.
EOF
}

while (($# > 0)); do
  case "$1" in
    --container)
      [[ $# -ge 2 ]] || { echo "Missing value for --container" >&2; exit 2; }
      DB_CONTAINER="$2"
      shift 2
      ;;
    --threshold-ms)
      [[ $# -ge 2 ]] || { echo "Missing value for --threshold-ms" >&2; exit 2; }
      THRESHOLD_MS="$2"
      shift 2
      ;;
    --role)
      [[ $# -ge 2 ]] || { echo "Missing value for --role" >&2; exit 2; }
      DB_ROLE="$2"
      shift 2
      ;;
    --reset)
      ACTION="reset"
      shift
      ;;
    --host)
      [[ $# -ge 2 ]] || { echo "Missing value for --host" >&2; exit 2; }
      SSH_HOST="$2"
      shift 2
      ;;
    --key)
      [[ $# -ge 2 ]] || { echo "Missing value for --key" >&2; exit 2; }
      SSH_KEY="$2"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

if [[ ! "$DB_CONTAINER" =~ ^supabase-db-[a-z0-9]+$ ]]; then
  echo "A valid --container supabase-db-<suffix> is required." >&2
  exit 2
fi

if [[ ! "$THRESHOLD_MS" =~ ^[1-9][0-9]*$ ]]; then
  echo "--threshold-ms must be a positive integer." >&2
  exit 2
fi

if [[ ! "$DB_ROLE" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]]; then
  echo "--role must be a simple PostgreSQL role name." >&2
  exit 2
fi

if [[ ! -r "$SSH_KEY" ]]; then
  echo "SSH key is not readable: $SSH_KEY" >&2
  exit 2
fi

ssh_args=(
  -i "$SSH_KEY"
  -o BatchMode=yes
  -o StrictHostKeyChecking=accept-new
)

if [[ "$ACTION" == "reset" ]]; then
  alter_sql='ALTER SYSTEM RESET log_min_duration_statement'
  echo "Resetting PostgreSQL slow-statement logging on $DB_CONTAINER via $SSH_HOST"
else
  alter_sql="ALTER SYSTEM SET log_min_duration_statement = $THRESHOLD_MS"
  echo "Setting PostgreSQL slow-statement logging to ${THRESHOLD_MS}ms on $DB_CONTAINER via $SSH_HOST"
fi

run_psql() {
  local sql="$1"
  ssh "${ssh_args[@]}" "$SSH_HOST" \
    "sudo docker exec '$DB_CONTAINER' psql -X -v ON_ERROR_STOP=1 -U '$DB_ROLE' -d postgres -c \"$sql\""
}

# Each psql invocation is a separate autocommit session. ALTER SYSTEM cannot
# run inside the transaction wrapper used by some browser SQL editors.
run_psql "$alter_sql"
run_psql 'SELECT pg_reload_conf()'
run_psql 'SHOW log_min_duration_statement'

echo "Done. This changes logging only; inspect the database logs during the next incident."
