# ⚠️ THIS IS A PUBLIC REPOSITORY ⚠️

**Everything committed here is visible to the whole internet, forever.** That includes every
commit in history, branch names, commit messages, PR text, issue comments, GitHub Actions logs
and release notes. Deleting a file later does NOT remove it from history, and we never force push.

Before every commit and push, be extra careful:

- **No secrets, ever.** No API keys, tokens, passwords, certificates, signing keys (`.pfx`,
  `.pem`, `.key`), `.env` files or credentials of any kind. CI secrets go in GitHub Actions
  secrets and are referenced as `${{ secrets.NAME }}`, never pasted into files.
- **No personal information.** No real names, personal email addresses, home or user folder
  paths (`C:\Users\<name>\...`), machine names, or anything about the people working on this.
  Use made up paths in tests (like `C:\Users\me\part.stl`).
- **No private files.** Local scratch notes live in `temp/` (excluded from git). Do not
  commit logs, dumps, screenshots or test files that came from someone's machine.
- **Check the diff before committing:** `git diff --cached` and read it. When in doubt, ask.
- If something sensitive does get pushed: stop, tell the maintainer right away, and rotate
  the secret. Rewriting history is not enough once it has been public.

## Project notes

- Stack: Tauri 2 + TypeScript + Preact + three.js, Open CASCADE (WASM) via replicad,
  FreeCAD's planegcs solver (WASM). See README.md for dev and release flow.
- Verify with `npm run typecheck` and `npm test`. Rust only builds in CI.
- `next-steps.md` is the shared "where are we" digest.
