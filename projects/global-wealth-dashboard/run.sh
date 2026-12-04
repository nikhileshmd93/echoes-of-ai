#!/usr/bin/env bash
# One-command launcher for Global Wealth Dashboard.
#   ./run.sh            install what's missing, build the UI if needed, start the app
#   ./run.sh --rebuild  force a fresh frontend build first
#
# Environment overrides: PORT (default 8000), HOST (default 127.0.0.1), NO_BROWSER=1
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
PORT="${PORT:-8000}"
HOST="${HOST:-127.0.0.1}"

need() {
  command -v "$1" >/dev/null 2>&1 || { echo "✗ '$1' is required. $2"; exit 1; }
}

# uv may be installed but not on PATH (its default install dir)
[ -x "$HOME/.local/bin/uv" ] && export PATH="$HOME/.local/bin:$PATH"
need uv   "Install it with:  curl -LsSf https://astral.sh/uv/install.sh | sh"
need node "Install Node 18+ from https://nodejs.org (or: brew install node)"
need npm  "It ships with Node."

# Local, single-user install: no login screen. Set OW_AUTH=on to enable Touch ID / phone login.
export OW_AUTH="${OW_AUTH:-off}"

# Config file for optional settings (API key for the AI chat). Created empty on first run.
if [ ! -f "$ROOT/backend/.env" ]; then
  cp "$ROOT/backend/.env.example" "$ROOT/backend/.env"
  echo "• Created backend/.env (add ANTHROPIC_API_KEY there if you want the AI chat)"
fi

# Frontend: install + build when needed
if [ ! -d "$ROOT/frontend/node_modules" ]; then
  echo "• Installing frontend packages (first run only)..."
  (cd "$ROOT/frontend" && npm ci --no-audit --no-fund)
fi
if [ ! -d "$ROOT/frontend/dist" ] || [ "${1:-}" = "--rebuild" ]; then
  echo "• Building the UI..."
  (cd "$ROOT/frontend" && npm run build >/dev/null)
fi

echo
echo "✓ Global Wealth Dashboard → http://localhost:$PORT"
echo "  Your data lives only in backend/global_wealth.db on this machine."
echo "  Open the app, then use the Import buttons on the US and India pages."
echo

# Open the browser once the server is up (best effort, never fails the script)
[ -z "${NO_BROWSER:-}" ] && ( sleep 3; { open "http://localhost:$PORT" || xdg-open "http://localhost:$PORT"; } >/dev/null 2>&1 || true ) & true

cd "$ROOT/backend"
exec uv run uvicorn app.main:app --host "$HOST" --port "$PORT"
