# Echoes of AI

[![Global Wealth Dashboard CI](https://github.com/nikhileshmd93/echoes-of-ai/actions/workflows/global-wealth-dashboard.yml/badge.svg)](https://github.com/nikhileshmd93/echoes-of-ai/actions/workflows/global-wealth-dashboard.yml)

Practical experiments at the intersection of Python and AI: small tools, automations and full apps
that I build, run, and keep when they turn out useful. Each project lives in its own folder under
[`projects/`](projects) and has its own setup steps.

## Projects

| Project | What it is | Stack |
|---|---|---|
| [**Global Wealth Dashboard**](projects/global-wealth-dashboard) | Private, local-first net-worth tracker for people with money in both the US and India. Upload a Fidelity CSV and MF Central / CDSL statements and the database builds itself. Includes USD ⇄ INR views, FIRE tracker, goals and an optional AI chat that proposes edits you approve | FastAPI, SQLite, React, TypeScript, Claude API |
| [**Daily Quote Videos**](projects/daily-quote-videos) | Generates a 9:16 motivational short (quote + music + background) from a CSV of quotes, using music and a background image you provide | Python, MoviePy, Pillow |

## Getting started

Clone once, then follow the README inside the project you want:

```bash
git clone https://github.com/nikhileshmd93/echoes-of-ai.git
cd echoes-of-ai/projects/<project>
```

The fastest one to try is the Global Wealth Dashboard: `./run.sh`, then open
<http://localhost:8000> (details in its [README](projects/global-wealth-dashboard/README.md)).

## Repository notes

- Media (music, images, video) is not bundled. The quote-video project asks you to bring your own
  royalty-free files.
- No credentials live in the code. Projects that need tokens read them from environment variables
  (see each project's README), and databases, `.env` files and virtual environments are git-ignored.
- These are personal projects, shared as-is. Issues and suggestions are welcome.

## Author

[Nikhilesh Dharmadhikari](https://github.com/nikhileshmd93)
