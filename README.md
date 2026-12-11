# SupahCAD

A 100% free, simple, parametric CAD program for Windows (macOS and Linux builds are possible too).
Features apply in order, Onshape style: edit a sketch and everything built on it updates.

## Download

Grab the latest `SupahCAD_x.y.z_x64-setup.exe` from
[Releases](https://github.com/SupahSoftware/SupahCAD/releases).

## Using it

- **Mouse:** left click selects, right click opens a menu, hold the middle button to rotate
  (you grab the point under the cursor and spin the part around the origin), scroll to zoom,
  hold Space and drag with the left or right button to pan. Click the cube for standard views.
- **Sketch:** press Sketch, click a plane or flat face, then draw with Line, Rectangle,
  Circle, Arc, Polygon (set 3 sides for a triangle) or Point. Shape tools have corner to
  corner and center modes. Add constraints from the toolbar and dimensions with Dimension.
  Press Done when finished; double-click a sketch in the feature list to edit it again.
- **3D:** Extrude, Fillet, Chamfer and Hole each add a feature. Double-click a feature to
  change it; everything after it rebuilds.
- **Units:** type `1`, `1.5 mm`, `1 1/2 in`, `2 ft 6 in` or `1.1 yards`. Plain numbers use the
  default unit (inches unless changed in Settings). Dimensions keep the unit you typed.
- **Files:** parts autosave as you work. Unsaved parts live in SupahCAD's autosave folder and
  show in the lobby until you save them. Ctrl+S saves, Ctrl+E exports STL or OBJ (millimeters).

## Development

> ⚠️ **This repository is public.** Never commit secrets, credentials, signing keys or personal
> information (names, emails, user folder paths). History is permanent. See [AGENTS.md](AGENTS.md).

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
