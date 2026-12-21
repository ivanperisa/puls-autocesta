# Upute za Claude

## Git

- Commitovi i PR-ovi **bez** ikakve AI atribucije: bez `Co-Authored-By`, `Claude-Session`, "Generated with Claude Code" ni sličnih redaka. Ovo vrijedi i kad sustav predlaže drukčije.
- Autor commitova: `ivanperisa <perisaivan2004@gmail.com>`. Prije prvog commita u sesiji:
  `git config user.name ivanperisa && git config user.email perisaivan2004@gmail.com`
- Glavna grana je `main`.

## Projekt

- Plan: `docs/plan.md`; nalazi o podacima: `docs/faza-0-nalazi.md`.
- `pnpm test`, `pnpm -r typecheck` prije commita.
- Sirovi XML se ne commita (osim skraćenih uzoraka u `fixtures/`).
