# Security Policy

Khata Grid handles financial records. Security reports are taken seriously.

## Reporting a vulnerability
This repository is **private**. If you have access and find a vulnerability, **do not open a public issue or discuss it in a pull request.** Report it directly and privately to the project owner. A dedicated private reporting channel will be defined during Phase 0B (Step F) and documented here.

## Rules for contributors
- Never commit secrets, credentials, database dumps, customer data or `.env*` files (only `.env.example` with placeholders is allowed). See `.gitignore`.
- If you believe a secret was committed, **treat it as compromised**: tell the owner immediately so it can be rotated; removing it from history alone is not sufficient.
- Follow [docs/DEVELOPMENT_STANDARD.md](docs/DEVELOPMENT_STANDARD.md) §3 (Secure & Strengthen) for every change.

## Supported versions
No released versions yet (pre-production).
