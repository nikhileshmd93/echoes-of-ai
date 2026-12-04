# Global Wealth Dashboard

A private, local-first net-worth dashboard for people with money in **both the US and India**.
Drop in your Fidelity and MF Central / CDSL statements and the database builds itself — no
spreadsheets, no cloud account, nothing leaves your machine.

- **US**: Fidelity (plus linked Robinhood) positions from one CSV: taxable, IRA, Roth IRA, 401k, HSA
- **India**: mutual funds from an MF Central CAS PDF, demat equity from a CDSL CAS PDF
- **Everything in one place**: USD ⇄ INR net worth, allocation, history, manual assets (property, gold, cash…), liabilities, goals, FIRE tracker and what-if
- **Live prices**: Yahoo Finance for US/India stocks, AMFI for mutual-fund NAVs, daily FX rate
- **Optional AI chat** (bring your own Anthropic key): ask questions about your portfolio, attach statements, and let it propose edits that only apply when you press *Apply*
- 7 themes, privacy blur, ⌘K command palette, works on your phone over your home Wi-Fi

## Quick start

You need [uv](https://docs.astral.sh/uv/) and [Node 18+](https://nodejs.org). Then:

```bash
git clone https://github.com/nikhileshmd93/echoes-of-ai.git
cd echoes-of-ai/projects/global-wealth-dashboard
./run.sh
```

That installs everything, builds the UI, creates an empty database (`backend/global_wealth.db`) and
opens <http://localhost:8000>. Then:

1. **US page → Import** → choose your Fidelity *Portfolio Positions* CSV
2. **India page → Import** → pick *MF Central* or *CDSL CAS*, choose the PDF, enter its password
3. Press **Sync** (top right) to fetch current prices. Done.

Want to look around first? Import [`sample_data/fidelity_positions_sample.csv`](sample_data/fidelity_positions_sample.csv)
— it's entirely fake.

Windows: use WSL, or run the two commands inside `run.sh` by hand (`npm ci && npm run build` in
`frontend/`, then `uv run uvicorn app.main:app` in `backend/`).

## Getting your statements

| Source | What to download | Where |
|---|---|---|
| Fidelity (US) | **Portfolio Positions** CSV | Fidelity.com → Positions → Download (menu wording may vary; the CSV covers every account, Robinhood rows included if linked) |
| MF Central (India MFs) | **CAS Summary** PDF | [mfcentral.com](https://www.mfcentral.com) → request a Consolidated Account Statement, *Summary* type. The PDF password is the one you chose when requesting it |
| CDSL (India stocks) | **CAS** PDF (demat holdings) | [cdslindia.com](https://www.cdslindia.com) → request a Consolidated Account Statement. Only equity is read from this file; funds come from MF Central |

Re-importing a file **replaces** that source's holdings, so just upload a fresh statement whenever
you want to refresh. PDF passwords are used once to open the file and are never stored.

## Your data stays yours

- Everything is stored in one SQLite file on your computer: `backend/global_wealth.db`.
- The server listens on `127.0.0.1` only. Nothing is uploaded anywhere, except:
  - price lookups (ticker symbols only) to Yahoo Finance / AMFI,
  - the AI chat, **only if** you add an API key, which sends your question and a portfolio summary to Anthropic.
- `.gitignore` already excludes databases, `.env`, `.pdf`, `.xlsx` and `.csv` files so a statement can't be committed by accident. **Still check `git status` before you push a fork.**

## Optional settings

Edit `backend/.env` (created on first run):

| Setting | What it does |
|---|---|
| `ANTHROPIC_API_KEY` | Turns on the AI chat. Leave it blank and everything except the chat still works |
| `DATABASE_URL` | Move the database somewhere else |
| `OW_AUTH=on` | Require a login: Touch ID on a Mac (WebAuthn), username + password for phones. `run.sh` defaults it to `off` since the app is only reachable from your own machine |

Environment variables for `run.sh`: `PORT` (default 8000), `HOST` (default `127.0.0.1`), `NO_BROWSER=1`.
Use `./run.sh --rebuild` after changing frontend code.

### Using it on your phone

Run with `HOST=0.0.0.0 OW_AUTH=on ./run.sh`, set a phone username/password from the lock menu on
the computer, and open `http://<your-computer-LAN-IP>:8000` on a phone on the same Wi-Fi. Don't
expose it to the internet. Touch ID needs `localhost` or HTTPS, so fingerprint setup always happens
on the computer itself.

## Layout

```
backend/    FastAPI + SQLAlchemy + SQLite, statement parsers (app/services/*_parser.py)
frontend/   React + Vite + TypeScript + Tailwind
sample_data/  fake demo CSV
run.sh      one-command launcher
```

Run the API docs at <http://localhost:8000/docs>.

## Not financial advice

This is a personal tracking tool. Parsers are written against real statements but formats change;
if an import looks off, compare totals against the source statement.
