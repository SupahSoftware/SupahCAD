# SupahCAD

A 100% free, simple, parametric CAD program for Windows (macOS and Linux builds are possible too).
Features apply in order, Onshape style: edit a sketch and everything built on it updates.

## Download

Grab the latest `SupahCAD_x.y.z_x64-setup.exe` from
[Releases](https://github.com/SupahSoftware/SupahCAD/releases).

## Development

Requirements: Node.js 24+ (and Rust + Visual Studio Build Tools to run the desktop shell).

```
npm install
npm test            # unit tests (geometry kernel and solver run for real in Node)
npm run dev         # frontend only, in a browser
npm run tauri dev   # full desktop app
```

## Releases

- Pushes to `master` run typecheck, unit tests and build checks.
- Pushing a branch named `release/X.Y.Z` builds the Windows installer and publishes GitHub
  release `vX.Y.Z`. Pushing to that branch again replaces the release.

## License

SupahCAD is licensed under the [GNU GPL v3.0](LICENSE). It uses Open CASCADE Technology and
FreeCAD's planegcs solver (both LGPL, shipped as replaceable WebAssembly files), three.js,
replicad, Preact and Tauri. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
