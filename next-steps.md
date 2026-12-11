# Next steps

> ⚠️ PUBLIC REPO: no secrets or personal info in commits. Read AGENTS.md first.

Status: v1 feature set is built and unit tested (106 tests, incl. real OCCT and solver runs).
The UI has not been clicked through by a human yet. Start there.

- [ ] Hands-on pass: `npm run dev` (browser) or `npm run tauri dev` (needs Rust + VS Build Tools)
- [ ] Cut the first release: push branch `release/0.1.0` and check the installer on Windows
- [ ] Fix whatever the hands-on pass turns up (picking feel, default sizes, dimension label layout)
- [ ] Sketch regions: split curves where they cross (v1 only joins at shared endpoints)
- [ ] Face sketches keep a snapshot of the face plane; consider following upstream edits
- [ ] Code signing for the installer (removes the SmartScreen warning)

Pointers: README.md (dev + release flow), src/kernel/build.ts (feature rebuild),
src/sketch/ (solver, regions, tools), src/viewport/ (camera, picking, nav cube).
