// The 3D view: an orthographic, Z-up camera with SupahCAD's mouse scheme.
//   Left button: select. Right button: context menu. Middle button held: rotate (arcball
//   around the world origin). Wheel: zoom at the cursor. Space + left or right drag: pan.
import { effect, signal, untracked } from "@preact/signals";
import {
  AmbientLight,
  Box3,
  BufferGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  DoubleSide,
  Line,
  LineBasicMaterial,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  Scene,
  Vector3,
  WebGLRenderer,
  type Object3D,
} from "three";
import type { Shape3D } from "replicad";
import type { CameraState, PlaneFrame, SketchFeature, StdPlane, Vec2, Vec3 } from "../core/model";
import type { PartMesh } from "../kernel/mesh";
import { planeFrameOf, stdPlaneFrame } from "../core/model";
import type { ActionId } from "../core/hotkeys";
import { toLocal } from "../kernel/frames";
import { regionContains, type Region } from "../sketch/profiles";
import { pointMap, tessellate } from "../sketch/geometry";
import * as store from "../app/store";
import { arcballRotation, grabPoint, rotateCamera, type Ray } from "./arcball";
import { NavCube, viewQuaternion } from "./navCube";
import {
  cssColor,
  disposeTree,
  edgeHighlight,
  faceHighlight,
  fatLines,
  frameMatrix,
  partObjects,
  pointsObject,
  polylineSegments,
  regionMesh,
  resolution,
  triangleFaces,
} from "./scene";
import { SketchInteraction } from "./sketchInteraction";
import { CURSORS } from "./cursors";

/** Bumps whenever the camera moves, so HTML overlays can re-project. */
export const cameraTick = signal(0);

export type Hover =
  | { kind: "face"; faceId: number; point: Vec3; distance: number }
  | { kind: "edge"; edgeId: number; point: Vec3 }
  | { kind: "region"; sketchId: string; sample: Vec2; region: Region; distance: number }
  | { kind: "plane"; name: StdPlane; point: Vec3; distance: number }
  | { kind: "sketch"; sketchId: string }
  | { kind: "sketchPoint"; point: Vec3; normal: Vec3 | null }
  | null;

const DEFAULT_VIEW_MM = 160;
const ISO_DIR = new Vector3(1, -1, 1);
const PICK_PX = 7;

export class Viewport {
  readonly renderer: WebGLRenderer;
  readonly camera = new OrthographicCamera(-1, 1, 1, -1, -1000, 1000);
  readonly scene = new Scene();
  private nav: NavCube;
  private width = 1;
  private height = 1;

  // Camera state: position on the view's center ray, orientation, and mm per pixel.
  private pos = new Vector3();
  private quat = new Quaternion();
  private scale = 1;

  private partGroup = new Group();
  private sketchGroup = new Group();
  private highlightGroup = new Group();
  private originGroup = new Group();
  private planeMeshes = new Map<StdPlane, Mesh>();
  private axes: Line[] = [];
  private solid: Mesh | null = null;
  private triFaces: Int32Array | null = null;
  private raycaster = new Raycaster();

  private hover: Hover = null;
  private navHover = false;
  private needsRender = true;
  private frame = 0;
  private disposers: (() => void)[] = [];
  private anim: { from: Quaternion; to: Quaternion; fromPos: Vector3; toPos: Vector3; fromScale: number; toScale: number; t0: number } | null = null;

  // Drag state.
  private drag:
    | { kind: "rotate"; g0: Vector3; pos0: Vector3; quat0: Quaternion; x0: number; y0: number }
    | { kind: "pan"; x: number; y: number }
    | { kind: "press"; button: number; x: number; y: number; moved: boolean }
    | null = null;
  private spaceHeld = false;

  readonly sketch: SketchInteraction;

  constructor(private readonly container: HTMLElement) {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(window.devicePixelRatio);
    this.renderer.autoClear = false;
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.style.outline = "none";
    this.renderer.domElement.tabIndex = 0;

    this.scene.add(this.camera);
    this.scene.add(new HemisphereLight(0xffffff, 0x445066, 1.4));
    this.scene.add(new AmbientLight(0xffffff, 0.35));
    const head = new DirectionalLight(0xffffff, 1.6);
    head.position.set(0.4, 0.6, 1);
    this.camera.add(head);
    this.scene.add(this.originGroup, this.partGroup, this.sketchGroup, this.highlightGroup);
    this.camera.up.set(0, 0, 1);

    this.nav = new NavCube(this.navColors());
    this.sketch = new SketchInteraction(this);
    this.buildOrigin();
    this.bindInput();
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(container);
    this.disposers.push(() => ro.disconnect());
    this.resize();
    this.home(false);
    this.disposers.push(() => this.sketch.dispose());

    // Rebuild scene content when app state changes.
    // Each effect tracks only the signals it names; the work itself runs untracked.
    this.disposers.push(
      effect(() => {
        const mesh = store.partMesh.value;
        untracked(() => this.setPart(mesh));
      }),
    );
    this.disposers.push(
      effect(() => {
        void store.results.value;
        void store.viewFeatures.value;
        void store.mode.value;
        void store.selection.value;
        void store.settings.value;
        void store.sketchDof.value;
        untracked(() => this.refreshOverlays());
      }),
    );
    let theme = store.settings.peek().theme;
    this.disposers.push(
      effect(() => {
        const t = store.settings.value.theme;
        if (t === theme) return;
        theme = t;
        untracked(() => this.applyTheme());
      }),
    );

    store.viewportHooks.getCamera = () => this.getCameraState();
    store.viewportHooks.setCamera = (c) => (c ? this.setCameraState(c) : this.home(false));
    store.viewportHooks.thumbnail = () => this.thumbnail();
    store.viewportHooks.viewAction = (a) => this.viewAction(a);
    store.viewportHooks.lookAtSketch = (s) => this.lookAtFrame(this.frameOfSketch(s));

    const loop = () => {
      this.frame = requestAnimationFrame(loop);
      this.tick();
    };
    loop();
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.disposers.forEach((d) => d());
    disposeTree(this.scene);
    this.renderer.dispose();
    this.renderer.domElement.remove();
    for (const k of Object.keys(store.viewportHooks)) delete (store.viewportHooks as Record<string, unknown>)[k];
  }

  // ---------- Camera ----------

  get mmPerPixel() {
    return this.scale;
  }

  get canvas() {
    return this.renderer.domElement;
  }

  private applyCamera() {
    const w = this.width;
    const h = this.height;
    const s = this.scale;
    const reach = Math.max(2000, this.pos.length() * 4, this.sceneRadius() * 20);
    this.camera.left = (-w / 2) * s;
    this.camera.right = (w / 2) * s;
    this.camera.top = (h / 2) * s;
    this.camera.bottom = (-h / 2) * s;
    this.camera.near = -reach;
    this.camera.far = reach;
    this.camera.position.copy(this.pos);
    this.camera.quaternion.copy(this.quat);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    this.nav.sync(this.quat);
    // Origin axes keep a constant size on screen.
    const axisLen = 36 * s;
    for (const a of this.axes) a.scale.setScalar(axisLen);
    this.needsRender = true;
    cameraTick.value++;
  }

  private sceneRadius(): number {
    const g = this.solid?.geometry;
    if (!g?.boundingSphere) return 0;
    return g.boundingSphere.center.length() + g.boundingSphere.radius;
  }

  getCameraState(): CameraState {
    return {
      position: this.pos.toArray() as Vec3,
      quaternion: this.quat.toArray() as [number, number, number, number],
      scale: this.scale,
    };
  }

  setCameraState(c: CameraState) {
    this.anim = null;
    this.pos.fromArray(c.position);
    this.quat.fromArray(c.quaternion).normalize();
    this.scale = c.scale > 0 ? c.scale : this.scale;
    this.applyCamera();
  }

  /** Isometric, origin centered, preset zoom. */
  home(animate = true) {
    const fit = DEFAULT_VIEW_MM / Math.max(200, Math.min(this.width, this.height));
    this.animateTo(viewQuaternion(ISO_DIR), new Vector3(), fit, animate);
  }

  private animateTo(q: Quaternion, pos: Vector3, scale: number, animate = true) {
    if (!animate) {
      this.quat.copy(q);
      this.pos.copy(pos);
      this.scale = scale;
      this.anim = null;
      this.applyCamera();
      return;
    }
    this.anim = { from: this.quat.clone(), to: q.clone(), fromPos: this.pos.clone(), toPos: pos.clone(), fromScale: this.scale, toScale: scale, t0: performance.now() };
  }

  /** Looks from a direction (toward the current center). */
  viewFrom(dir: Vector3) {
    this.animateTo(viewQuaternion(dir), this.pos.clone(), this.scale);
  }

  lookAtFrame(f: PlaneFrame) {
    const x = new Vector3(...f.xDir);
    const z = new Vector3(...f.normal);
    const y = new Vector3().crossVectors(z, x);
    const q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
    // Keep the same point centered, moved onto the plane.
    const o = new Vector3(...f.origin);
    const center = this.pos.clone().sub(z.clone().multiplyScalar(this.pos.clone().sub(o).dot(z)));
    this.animateTo(q, center, this.scale);
  }

  frameOfSketch(s: SketchFeature): PlaneFrame {
    return store.resultFor(s.id)?.frame ?? planeFrameOf(s.plane);
  }

  /** Zooms to show the whole part (or the active sketch, or the origin area). */
  fit() {
    const box = new Box3();
    if (this.solid) box.expandByObject(this.solid);
    box.expandByObject(this.sketchGroup);
    if (box.isEmpty()) return this.home();
    const corners = [
      [box.min.x, box.min.y, box.min.z], [box.max.x, box.max.y, box.max.z],
      [box.min.x, box.max.y, box.min.z], [box.max.x, box.min.y, box.max.z],
      [box.min.x, box.min.y, box.max.z], [box.max.x, box.max.y, box.min.z],
      [box.min.x, box.max.y, box.max.z], [box.max.x, box.min.y, box.min.z],
    ].map((c) => new Vector3(...c));
    const right = new Vector3(1, 0, 0).applyQuaternion(this.quat);
    const up = new Vector3(0, 1, 0).applyQuaternion(this.quat);
    const xs = corners.map((c) => c.dot(right));
    const ys = corners.map((c) => c.dot(up));
    const w = Math.max(...xs) - Math.min(...xs);
    const h = Math.max(...ys) - Math.min(...ys);
    const scale = Math.max(w / this.width, h / this.height, 1e-3) * 1.35;
    const center = box.getCenter(new Vector3());
    this.animateTo(this.quat.clone(), center, scale);
  }

  viewAction(a: ActionId) {
    const dirs: Partial<Record<ActionId, [number, number, number]>> = {
      "view.top": [0, 0, 1],
      "view.bottom": [0, 0, -1],
      "view.front": [0, -1, 0],
      "view.back": [0, 1, 0],
      "view.right": [1, 0, 0],
      "view.left": [-1, 0, 0],
    };
    if (a === "view.iso") return this.home();
    if (a === "view.fit") return this.fit();
    if (a === "view.normal") {
      const s = store.activeSketch.value;
      if (s) this.lookAtFrame(this.frameOfSketch(s));
      return;
    }
    const d = dirs[a];
    if (d) this.viewFrom(new Vector3(...d));
  }

  private tick() {
    if (this.anim) {
      const t = Math.min(1, (performance.now() - this.anim.t0) / 280);
      const e = 1 - Math.pow(1 - t, 3);
      this.quat.slerpQuaternions(this.anim.from, this.anim.to, e);
      this.pos.lerpVectors(this.anim.fromPos, this.anim.toPos, e);
      this.scale = this.anim.fromScale + (this.anim.toScale - this.anim.fromScale) * e;
      if (t >= 1) this.anim = null;
      this.applyCamera();
    }
    if (!this.needsRender) return;
    this.needsRender = false;
    this.renderer.setClearColor(cssColor("--vp-background"));
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.nav.render(this.renderer, this.width, this.height);
  }

  requestRender() {
    this.needsRender = true;
  }

  private resize() {
    const r = this.container.getBoundingClientRect();
    const oldMin = Math.min(this.width, this.height);
    this.width = Math.max(1, Math.floor(r.width));
    this.height = Math.max(1, Math.floor(r.height));
    this.renderer.setSize(this.width, this.height, false);
    this.renderer.domElement.style.width = `${this.width}px`;
    this.renderer.domElement.style.height = `${this.height}px`;
    resolution.set(this.width, this.height);
    // Keep the same amount of model visible across the shorter side.
    if (oldMin > 1) this.scale *= oldMin / Math.min(this.width, this.height);
    this.applyCamera();
  }

  // ---------- Coordinates ----------

  /** CSS pixel position of a world point. */
  project(p: Vec3 | Vector3): [number, number] {
    const v = (p instanceof Vector3 ? p.clone() : new Vector3(...p)).project(this.camera);
    return [((v.x + 1) / 2) * this.width, ((1 - v.y) / 2) * this.height];
  }

  rayAt(px: number, py: number): Ray {
    const right = new Vector3(1, 0, 0).applyQuaternion(this.quat);
    const up = new Vector3(0, 1, 0).applyQuaternion(this.quat);
    const fwd = new Vector3(0, 0, -1).applyQuaternion(this.quat);
    const origin = this.pos
      .clone()
      .addScaledVector(right, (px - this.width / 2) * this.scale)
      .addScaledVector(up, (this.height / 2 - py) * this.scale)
      .addScaledVector(fwd, this.camera.near);
    return { origin, dir: fwd };
  }

  /** Where the cursor ray meets a plane frame, in that frame's 2D coordinates. */
  planePoint(f: PlaneFrame, px: number, py: number): { local: Vec2; world: Vector3; distance: number } | null {
    const ray = this.rayAt(px, py);
    const n = new Vector3(...f.normal);
    const denom = ray.dir.dot(n);
    if (Math.abs(denom) < 1e-9) return null;
    const t = new Vector3(...f.origin).sub(ray.origin).dot(n) / denom;
    const world = ray.origin.clone().addScaledVector(ray.dir, t);
    return { local: toLocal(f, world.toArray() as Vec3), world, distance: t };
  }

  // ---------- Scene content ----------

  private buildOrigin() {
    const cols = [0xe5484d, 0x30a46c, 0x3e63dd];
    const dirs = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
    dirs.forEach((d, i) => {
      const g = new BufferGeometry().setFromPoints([new Vector3(), d]);
      const l = new Line(g, new LineBasicMaterial({ color: cols[i], depthTest: false }));
      l.renderOrder = 8;
      this.axes.push(l);
      this.originGroup.add(l);
    });
    for (const name of ["XY", "YZ", "ZX"] as StdPlane[]) {
      const m = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ transparent: true, opacity: 0.08, depthWrite: false, side: DoubleSide }));
      m.applyMatrix4(frameMatrix(stdPlaneFrame(name)));
      m.userData.plane = name;
      m.renderOrder = 1;
      this.planeMeshes.set(name, m);
      this.originGroup.add(m);
    }
    this.layoutPlanes();
  }

  private planeSize(): number {
    return Math.max(100, this.sceneRadius() * 1.4);
  }

  /** Half the plane size: where plane name labels go. */
  planeLabelOffset(): number {
    return this.planeSize() / 2;
  }

  private layoutPlanes() {
    const size = this.planeSize();
    for (const [name, m] of this.planeMeshes) {
      m.matrix.identity();
      m.position.set(0, 0, 0);
      m.quaternion.identity();
      m.scale.set(1, 1, 1);
      m.applyMatrix4(frameMatrix(stdPlaneFrame(name)));
      m.scale.set(size, size, 1);
      const border = m.children[0];
      if (border) {
        m.remove(border);
        disposeTree(border);
      }
      const h = 0.5;
      const edge = fatLines([-h, -h, 0, h, -h, 0, h, -h, 0, h, h, 0, h, h, 0, -h, h, 0, -h, h, 0, -h, -h, 0], cssColor("--vp-plane"), 1, { opacity: 0.6 });
      m.add(edge);
    }
  }

  private navColors() {
    return {
      face: cssColor("--surface-container-highest"),
      text: cssColor("--on-surface"),
      edge: cssColor("--outline"),
      highlight: cssColor("--primary"),
    };
  }

  private applyTheme() {
    disposeTree(this.nav.scene);
    this.nav = new NavCube(this.navColors());
    this.nav.sync(this.quat);
    this.setPart(store.partMesh.value);
    this.layoutPlanes();
    this.refreshOverlays();
  }

  private setPart(mesh: ReturnType<typeof store.partMesh.peek>) {
    for (const c of [...this.partGroup.children]) {
      this.partGroup.remove(c);
      disposeTree(c);
    }
    this.solid = null;
    this.triFaces = null;
    if (mesh) {
      const { solid, edges } = partObjects(mesh, { part: cssColor("--vp-part"), edge: cssColor("--vp-edge") });
      this.solid = solid;
      this.triFaces = triangleFaces(mesh);
      this.partGroup.add(solid, edges);
    }
    this.layoutPlanes();
    this.refreshOverlays();
    this.needsRender = true;
  }

  /** Sketches, regions, highlights and previews. Rebuilt whenever state changes. */
  refreshOverlays() {
    for (const g of [this.sketchGroup, this.highlightGroup]) {
      for (const c of [...g.children]) {
        g.remove(c);
        disposeTree(c);
      }
    }
    const m = store.mode.value;
    const settings = store.settings.value;
    this.originGroup.visible = true;
    for (const [name, mesh] of this.planeMeshes) {
      const hovered = this.hover?.kind === "plane" && this.hover.name === name;
      const selected = store.selection.value.some((s) => s.kind === "plane" && s.name === name);
      mesh.visible = settings.showPlanes || m.kind === "placeSketch" || hovered || selected;
      const mat = mesh.material as MeshBasicMaterial;
      mat.color.set(cssColor(selected ? "--vp-selected" : hovered ? "--vp-highlight" : "--vp-plane"));
      mat.opacity = selected || hovered ? 0.3 : m.kind === "placeSketch" ? 0.14 : 0.07;
    }
    for (const a of this.axes) a.visible = settings.showOrigin;

    this.drawSketches();
    this.drawPartHighlights();
    this.needsRender = true;
  }

  private drawSketches() {
    const m = store.mode.value;
    const sel = store.selection.value;
    const features = store.viewFeatures.value;
    const results = store.results.value;
    const sketchColor = cssColor("--vp-sketch");
    const definedColor = cssColor("--vp-sketch-defined");
    const constructionColor = cssColor("--vp-construction");
    const highlight = cssColor("--vp-highlight");
    const selected = cssColor("--vp-selected");
    const regionColor = cssColor("--vp-region");
    const activeId = m.kind === "sketch" ? m.sketchId : null;
    const pickingRegions = m.kind === "feature" && m.draft.type === "extrude";

    for (const f of features) {
      if (f.type !== "sketch" || f.suppressed) continue;
      const res = results.find((r) => r.featureId === f.id);
      const frame = res?.frame ?? planeFrameOf(f.plane);
      const mat = frameMatrix(frame);
      const pts = pointMap(f);
      const active = f.id === activeId;
      const isSelected = sel.some((s) => s.kind === "feature" && s.id === f.id);
      const hovered = this.hover?.kind === "sketch" && this.hover.sketchId === f.id;

      // Regions: faint fill in the active sketch, pickable fills while extruding.
      const regions = res?.regions ?? [];
      for (const r of regions) {
        let opacity = 0;
        const draft = m.kind === "feature" && m.draft.type === "extrude" ? m.draft : null;
        const picked = draft && draft.sketchId === f.id && (draft.regions.length ? draft.regions.some((s) => regionContains(r, s)) : !regions.some((o) => o !== r && o.holes.includes(r.outer)));
        const hov = this.hover?.kind === "region" && this.hover.sketchId === f.id && this.hover.region === r;
        const selRegion = sel.some((s) => s.kind === "region" && s.sketchId === f.id && regionContains(r, s.sample));
        if (active) opacity = 0.07;
        if (pickingRegions) opacity = 0.1;
        if (picked || selRegion) opacity = 0.38;
        if (hov) opacity = Math.max(opacity, 0.26);
        if (opacity > 0) this.sketchGroup.add(regionMesh(r, frame, picked || selRegion ? selected : regionColor, opacity));
      }

      // Curves, grouped by color.
      const groups = new Map<string, { pos: number[]; dashed: boolean; width: number }>();
      const add = (key: string, color: string, dashed: boolean, width: number, poly: Vec2[]) => {
        const g = groups.get(key) ?? { pos: [], dashed, width };
        polylineSegments(poly, mat, g.pos);
        groups.set(key, g);
        (g as { color?: string }).color = color;
      };
      const dof = store.sketchDof.value;
      for (const e of f.entities) {
        const poly = tessellate(e, pts);
        let color = active ? (dof === 0 ? definedColor : sketchColor) : sketchColor;
        let width = active ? 2.2 : 1.5;
        if (e.construction) color = constructionColor;
        if (!active && (isSelected || hovered)) color = isSelected ? selected : highlight;
        if (active) {
          if (sel.some((s) => s.kind === "sk" && s.id === e.id)) color = selected;
          else if (this.sketch?.hoverId === e.id) color = highlight;
          if (color === selected || color === highlight) width = 3;
        }
        add(`${color}|${e.construction ? 1 : 0}|${width}`, color, !!e.construction, width, poly);
      }
      for (const g of groups.values()) {
        const line = fatLines(g.pos, (g as { color?: string }).color!, g.width, { dashed: g.dashed, dashSize: 2.5 * this.scale, depthTest: !active });
        line.renderOrder = active ? 7 : 4;
        this.sketchGroup.add(line);
      }

      if (active) {
        const normal: number[] = [];
        const hot: number[] = [];
        const hov: number[] = [];
        const v = new Vector3();
        for (const p of f.points) {
          v.set(p.x, p.y, 0).applyMatrix4(mat);
          const bucket = sel.some((s) => s.kind === "sk" && s.id === p.id) ? hot : this.sketch?.hoverId === p.id ? hov : normal;
          bucket.push(v.x, v.y, v.z);
        }
        if (normal.length) this.sketchGroup.add(pointsObject(normal, dof === 0 ? definedColor : sketchColor, 6));
        if (hov.length) this.sketchGroup.add(pointsObject(hov, highlight, 9));
        if (hot.length) this.sketchGroup.add(pointsObject(hot, selected, 9));
        this.drawSketchPreview(f, frame);
      }
    }
  }

  private drawSketchPreview(f: SketchFeature, frame: PlaneFrame) {
    const mat = frameMatrix(frame);
    const color = cssColor("--vp-sketch");
    const preview = this.sketch?.preview;
    if (preview) {
      const pts = pointMap(preview.sketch);
      const pos: number[] = [];
      const cpos: number[] = [];
      for (const e of preview.sketch.entities) {
        if (!preview.ids.has(e.id)) continue;
        polylineSegments(tessellate(e, pts), mat, e.construction ? cpos : pos);
      }
      if (pos.length) this.sketchGroup.add(Object.assign(fatLines(pos, color, 2, { depthTest: false }), { renderOrder: 7 }));
      if (cpos.length) this.sketchGroup.add(Object.assign(fatLines(cpos, cssColor("--vp-construction"), 1.5, { dashed: true, dashSize: 2.5 * this.scale, depthTest: false }), { renderOrder: 7 }));
    }
    const snapAt = this.sketch?.snapMarker;
    if (snapAt) {
      const v = new Vector3(snapAt[0], snapAt[1], 0).applyMatrix4(mat);
      this.sketchGroup.add(pointsObject([v.x, v.y, v.z], cssColor("--vp-highlight"), 11));
    }
    void f;
  }

  private drawPartHighlights() {
    const mesh = this.pickTarget()?.mesh ?? null;
    const m = store.mode.value;
    const sel = store.selection.value;
    const highlight = cssColor("--vp-highlight");
    const selected = cssColor("--vp-selected");
    const add = (o: Object3D | null) => o && this.highlightGroup.add(o);
    if (mesh) {
      for (const s of sel) {
        if (s.kind === "face") add(faceHighlight(mesh, s.faceId, selected, 0.45));
        if (s.kind === "edge") add(edgeHighlight(mesh, s.edgeId, selected));
      }
      if (this.hover?.kind === "face") add(faceHighlight(mesh, this.hover.faceId, highlight, 0.35));
      if (this.hover?.kind === "edge") add(edgeHighlight(mesh, this.hover.edgeId, highlight));
    }
    // Edges picked in a fillet/chamfer dialog.
    if (m.kind === "feature" && (m.draft.type === "fillet" || m.draft.type === "chamfer")) {
      const pos: number[] = [];
      for (const e of m.draft.edges) pos.push(...e.start, ...e.mid, ...e.mid, ...e.end);
      if (pos.length) add(Object.assign(fatLines(pos, selected, 4, { depthTest: false }), { renderOrder: 9 }));
    }
    if (m.kind === "feature" && m.draft.type === "hole" && m.draft.placements.length) {
      add(pointsObject(m.draft.placements.flatMap((p) => p.point), selected, 11));
    }
    if (this.hover?.kind === "sketchPoint") add(pointsObject([...this.hover.point], highlight, 12));
  }

  // ---------- Picking ----------

  private baseCache: { mesh: PartMesh; solid: Mesh; triFaces: Int32Array } | null = null;

  /** The mesh, three.js object and B-rep shape that picking works on right now. */
  private pickTarget(): { mesh: PartMesh; solid: Mesh; triFaces: Int32Array; shape: Shape3D } | null {
    const base = store.pickBase.value;
    if (base) {
      if (this.baseCache?.mesh !== base.mesh) {
        if (this.baseCache) disposeTree(this.baseCache.solid);
        const { solid } = partObjects(base.mesh, { part: "#000", edge: "#000" });
        solid.updateMatrixWorld();
        this.baseCache = { mesh: base.mesh, solid, triFaces: triangleFaces(base.mesh) };
      }
      return { ...this.baseCache, shape: base.shape };
    }
    const mesh = store.partMesh.value;
    const shape = store.getShape();
    if (!mesh || !shape || !this.solid || !this.triFaces) return null;
    return { mesh, solid: this.solid, triFaces: this.triFaces, shape };
  }

  private pickPart(ray: Ray): { faceId: number; point: Vec3; distance: number } | null {
    const t = this.pickTarget();
    if (!t) return null;
    this.raycaster.set(ray.origin, ray.dir);
    const hit = this.raycaster.intersectObject(t.solid, false)[0];
    if (!hit || hit.faceIndex == null) return null;
    return { faceId: t.triFaces[hit.faceIndex], point: hit.point.toArray() as Vec3, distance: hit.distance };
  }

  private pickEdge(px: number, py: number, ray: Ray, faceDistance: number | null): { edgeId: number; point: Vec3 } | null {
    const mesh = this.pickTarget()?.mesh;
    if (!mesh) return null;
    const p = mesh.edgePositions;
    let best: { edgeId: number; point: Vec3; d: number } | null = null;
    const a = new Vector3();
    const b = new Vector3();
    for (const g of mesh.edgeGroups) {
      for (let i = g.start; i < g.start + g.count; i += 2) {
        a.fromArray(p, i * 3);
        b.fromArray(p, i * 3 + 3);
        const [ax, ay] = this.project(a);
        const [bx, by] = this.project(b);
        const dx = bx - ax;
        const dy = by - ay;
        const l2 = dx * dx + dy * dy;
        const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
        const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
        if (d > PICK_PX || (best && d >= best.d)) continue;
        const w = a.clone().lerp(b, t);
        const depth = w.clone().sub(ray.origin).dot(ray.dir);
        if (faceDistance !== null && depth > faceDistance + this.scale * 3) continue; // hidden behind the part
        best = { edgeId: g.edgeId, point: w.toArray() as Vec3, d };
      }
    }
    return best && { edgeId: best.edgeId, point: best.point };
  }

  private visibleSketches(): { f: SketchFeature; frame: PlaneFrame; regions: Region[] }[] {
    const out: { f: SketchFeature; frame: PlaneFrame; regions: Region[] }[] = [];
    for (const f of store.viewFeatures.value) {
      if (f.type !== "sketch" || f.suppressed) continue;
      const r = store.resultFor(f.id);
      out.push({ f, frame: r?.frame ?? planeFrameOf(f.plane), regions: r?.regions ?? [] });
    }
    return out;
  }

  private pickRegion(px: number, py: number): Extract<Hover, { kind: "region" }> | null {
    let best: Extract<Hover, { kind: "region" }> | null = null;
    for (const s of this.visibleSketches()) {
      const hit = this.planePoint(s.frame, px, py);
      if (!hit) continue;
      // Smallest region under the cursor wins (a hole's disk over the plate around it).
      const found = s.regions.filter((r) => regionContains(r, hit.local)).sort((a, b) => a.area - b.area)[0];
      if (found && (!best || hit.distance < best.distance - 1e-6))
        best = { kind: "region", sketchId: s.f.id, sample: hit.local, region: found, distance: hit.distance };
    }
    return best;
  }

  private pickSketchCurve(px: number, py: number): string | null {
    for (const s of this.visibleSketches()) {
      const mat = frameMatrix(s.frame);
      const pts = pointMap(s.f);
      const v = new Vector3();
      for (const e of s.f.entities) {
        const poly = tessellate(e, pts, 48).map(([x, y]) => this.project(v.set(x, y, 0).applyMatrix4(mat)));
        for (let i = 0; i + 1 < poly.length; i++) {
          const [ax, ay] = poly[i];
          const [bx, by] = poly[i + 1];
          const dx = bx - ax;
          const dy = by - ay;
          const l2 = dx * dx + dy * dy;
          const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
          if (Math.hypot(px - (ax + t * dx), py - (ay + t * dy)) <= PICK_PX) return s.f.id;
        }
      }
    }
    return null;
  }

  /** Sketch points of finished sketches near the cursor (for placing holes precisely). */
  private pickSketchPoint(px: number, py: number): Vec3 | null {
    let best: { p: Vec3; d: number } | null = null;
    for (const s of this.visibleSketches()) {
      const mat = frameMatrix(s.frame);
      for (const p of s.f.points) {
        const w = new Vector3(p.x, p.y, 0).applyMatrix4(mat);
        const [x, y] = this.project(w);
        const d = Math.hypot(px - x, py - y);
        if (d <= 10 && (!best || d < best.d)) best = { p: w.toArray() as Vec3, d };
      }
    }
    return best?.p ?? null;
  }

  private pickPlane(px: number, py: number): Extract<Hover, { kind: "plane" }> | null {
    const half = this.planeSize() / 2;
    let best: Extract<Hover, { kind: "plane" }> | null = null;
    for (const [name, mesh] of this.planeMeshes) {
      if (!mesh.visible) continue;
      const hit = this.planePoint(stdPlaneFrame(name), px, py);
      if (!hit || Math.abs(hit.local[0]) > half || Math.abs(hit.local[1]) > half) continue;
      if (!best || hit.distance < best.distance) best = { kind: "plane", name, point: hit.world.toArray() as Vec3, distance: hit.distance };
    }
    return best;
  }

  /** What the cursor is over, given the current mode. */
  pick(px: number, py: number): Hover {
    const m = store.mode.value;
    const ray = this.rayAt(px, py);
    const face = this.pickPart(ray);
    if (m.kind === "feature") {
      const t = m.draft.type;
      if (t === "extrude") return this.pickRegion(px, py);
      if (t === "fillet" || t === "chamfer") {
        const edge = this.pickEdge(px, py, ray, face?.distance ?? null);
        return edge && { kind: "edge", ...edge };
      }
      if (t === "hole") {
        const sp = this.pickSketchPoint(px, py);
        if (sp) {
          const under = this.pickPart(this.rayAt(...this.project(sp)));
          return { kind: "sketchPoint", point: sp, normal: under ? this.faceNormal(under.faceId, under.point) : null };
        }
        return face && { kind: "face", ...face };
      }
    }
    if (m.kind === "placeSketch") {
      const plane = this.pickPlane(px, py);
      if (face && (!plane || face.distance <= plane.distance)) return { kind: "face", ...face };
      return plane;
    }
    const edge = this.pickEdge(px, py, ray, face?.distance ?? null);
    if (edge) return { kind: "edge", ...edge };
    const curve = this.pickSketchCurve(px, py);
    if (curve) return { kind: "sketch", sketchId: curve };
    const region = this.pickRegion(px, py);
    if (region && (!face || region.distance <= face.distance + this.scale * 2)) return region;
    if (face) return { kind: "face", ...face };
    return this.pickPlane(px, py);
  }

  private faceNormal(faceId: number, at: Vec3): Vec3 | null {
    const shape = this.pickTarget()?.shape;
    if (!shape) return null;
    const face = shape.faces[faceId];
    if (!face) return null;
    const n = face.normalAt(at);
    return [n.x, n.y, n.z];
  }

  faceDetails(faceId: number, at: Vec3): { planar: boolean; normal: Vec3 } | null {
    const shape = this.pickTarget()?.shape;
    const face = shape?.faces[faceId];
    if (!face) return null;
    const n = face.normalAt(at);
    return { planar: face.geomType === "PLANE", normal: [n.x, n.y, n.z] };
  }

  private setHover(h: Hover) {
    const same = JSON.stringify(h, (k, v) => (k === "region" ? undefined : v)) === JSON.stringify(this.hover, (k, v) => (k === "region" ? undefined : v));
    this.hover = h;
    if (!same) this.refreshOverlays();
  }

  // ---------- Input ----------

  private bindInput() {
    const el = this.renderer.domElement;
    const on = <K extends keyof HTMLElementEventMap>(t: EventTarget, type: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      t.addEventListener(type, fn as EventListener, opts);
      this.disposers.push(() => t.removeEventListener(type, fn as EventListener, opts));
    };
    on(el, "pointerdown", (e) => this.onDown(e));
    on(el, "pointermove", (e) => this.onMove(e));
    on(el, "pointerup", (e) => this.onUp(e));
    on(el, "pointerleave", () => {
      if (!this.drag) this.setHover(null);
      this.sketch.leave();
    });
    on(el, "wheel", (e) => this.onWheel(e), { passive: false });
    on(el, "contextmenu", (e) => e.preventDefault());
    on(el, "dblclick", (e) => this.onDouble(e));
    on(el, "auxclick", (e) => e.preventDefault());
    on(window, "keydown", (e) => {
      if (e.code === "Space" && !isTyping(e)) {
        e.preventDefault();
        if (!this.spaceHeld) {
          this.spaceHeld = true;
          this.updateCursor();
        }
      }
    });
    on(window, "keyup", (e) => {
      if (e.code === "Space") {
        this.spaceHeld = false;
        this.updateCursor();
      }
    });
    on(window, "blur", () => {
      this.spaceHeld = false;
      this.updateCursor();
    });
  }

  private local(e: MouseEvent): [number, number] {
    const r = this.renderer.domElement.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  updateCursor() {
    const el = this.renderer.domElement;
    const m = store.mode.value;
    if (this.drag?.kind === "rotate") el.style.cursor = CURSORS.rotate;
    else if (this.drag?.kind === "pan") el.style.cursor = "grabbing";
    else if (this.spaceHeld) el.style.cursor = "grab";
    else if (this.navHover) el.style.cursor = "pointer";
    else if (m.kind === "placeSketch") el.style.cursor = CURSORS.placeSketch;
    else if (m.kind === "sketch" && m.tool !== "select") el.style.cursor = CURSORS.crosshair;
    else el.style.cursor = "default";
  }

  private onDown(e: PointerEvent) {
    const [px, py] = this.local(e);
    this.renderer.domElement.focus();
    store.contextMenu.value = null;
    if (e.button === 1) {
      e.preventDefault();
      const ray = this.rayAt(px, py);
      const hit = this.pickPart(ray);
      const g0 = grabPoint(ray, hit ? new Vector3(...hit.point) : null, 60 * this.scale);
      this.anim = null;
      this.drag = { kind: "rotate", g0, pos0: this.pos.clone(), quat0: this.quat.clone(), x0: px, y0: py };
    } else if ((e.button === 0 || e.button === 2) && this.spaceHeld) {
      this.anim = null;
      this.drag = { kind: "pan", x: px, y: py };
    } else if (e.button === 0 || e.button === 2) {
      this.drag = { kind: "press", button: e.button, x: px, y: py, moved: false };
      if (e.button === 0 && !this.nav.contains(px, py, this.width) && store.mode.value.kind === "sketch") {
        this.sketch.down(px, py, e);
      }
    }
    this.renderer.domElement.setPointerCapture(e.pointerId);
    this.updateCursor();
  }

  private onMove(e: PointerEvent) {
    const [px, py] = this.local(e);
    const d = this.drag;
    if (d?.kind === "rotate") {
      // Rays from the camera as it was when the drag started.
      const cur = { pos: this.pos.clone(), quat: this.quat.clone() };
      this.pos.copy(d.pos0);
      this.quat.copy(d.quat0);
      const ray = this.rayAt(px, py);
      this.pos.copy(cur.pos);
      this.quat.copy(cur.quat);
      const r = arcballRotation(d.g0, ray);
      const cam = rotateCamera(d.pos0, d.quat0, r);
      this.pos.copy(cam.position);
      this.quat.copy(cam.quaternion).normalize();
      this.applyCamera();
      return;
    }
    if (d?.kind === "pan") {
      const right = new Vector3(1, 0, 0).applyQuaternion(this.quat);
      const up = new Vector3(0, 1, 0).applyQuaternion(this.quat);
      this.pos.addScaledVector(right, -(px - d.x) * this.scale).addScaledVector(up, (py - d.y) * this.scale);
      d.x = px;
      d.y = py;
      this.applyCamera();
      return;
    }
    if (d?.kind === "press" && Math.hypot(px - d.x, py - d.y) > 3) d.moved = true;
    // Nav cube hover.
    const overNav = this.nav.contains(px, py, this.width);
    const changed = this.nav.hover(overNav ? this.nav.pick(px, py, this.width) : null);
    if (changed) this.needsRender = true;
    if (overNav !== this.navHover) {
      this.navHover = overNav;
      this.updateCursor();
    }
    if (overNav) {
      this.setHover(null);
      return;
    }
    if (store.mode.value.kind === "sketch") {
      this.sketch.move(px, py, e);
      return;
    }
    if (!d) this.setHover(this.pick(px, py));
  }

  private onUp(e: PointerEvent) {
    const [px, py] = this.local(e);
    const d = this.drag;
    this.drag = null;
    try {
      this.renderer.domElement.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
    this.updateCursor();
    if (d?.kind !== "press") return;
    if (d.button === 0) {
      if (this.nav.contains(px, py, this.width) && !d.moved) {
        const dir = this.nav.pick(px, py, this.width);
        if (dir) this.viewFrom(dir);
        return;
      }
      if (store.mode.value.kind === "sketch") {
        this.sketch.up(px, py, e, d.moved);
        return;
      }
      if (!d.moved) this.click(px, py, e);
    } else if (d.button === 2 && !d.moved) {
      this.openContextMenu(e.clientX, e.clientY, px, py);
    }
  }

  private onWheel(e: WheelEvent) {
    e.preventDefault();
    const [px, py] = this.local(e);
    const factor = Math.pow(1.0015, e.deltaY * (e.deltaMode === 1 ? 33 : 1));
    const next = Math.min(1e3, Math.max(1e-5, this.scale * factor));
    // Keep the point under the cursor where it is.
    const right = new Vector3(1, 0, 0).applyQuaternion(this.quat);
    const up = new Vector3(0, 1, 0).applyQuaternion(this.quat);
    const dx = px - this.width / 2;
    const dy = this.height / 2 - py;
    this.pos.addScaledVector(right, dx * (this.scale - next)).addScaledVector(up, dy * (this.scale - next));
    this.scale = next;
    this.anim = null;
    this.applyCamera();
  }

  private onDouble(e: MouseEvent) {
    const [px, py] = this.local(e);
    const m = store.mode.value;
    if (m.kind === "sketch") return this.sketch.double(px, py);
    if (m.kind !== "idle") return;
    const h = this.pick(px, py);
    if (h?.kind === "sketch") store.enterSketch(h.sketchId);
    else if (h?.kind === "region") store.enterSketch(h.sketchId);
  }

  private click(px: number, py: number, e: MouseEvent) {
    const m = store.mode.value;
    const h = this.pick(px, py);
    const additive = e.ctrlKey || e.shiftKey || e.metaKey;
    if (m.kind === "placeSketch") {
      if (h?.kind === "plane") store.createSketchOn({ kind: "std", name: h.name });
      else if (h?.kind === "face") {
        const info = this.faceDetails(h.faceId, h.point);
        if (info?.planar) void store.createSketchOnFace(h.point, info.normal);
        else store.toast("Pick a flat face or a plane for the sketch", true);
      }
      return;
    }
    if (m.kind === "feature") return this.featureClick(h);
    const item = this.selectionItem(h);
    if (!item) {
      if (!additive) store.selection.value = [];
      return;
    }
    const key = JSON.stringify(item);
    const exists = store.selection.value.some((s) => JSON.stringify(s) === key);
    if (additive) store.selection.value = exists ? store.selection.value.filter((s) => JSON.stringify(s) !== key) : [...store.selection.value, item];
    else store.selection.value = [item];
  }

  private selectionItem(h: Hover): store.SelItem | null {
    if (!h) return null;
    switch (h.kind) {
      case "face": {
        const info = this.faceDetails(h.faceId, h.point);
        return { kind: "face", faceId: h.faceId, point: h.point, normal: info?.normal ?? [0, 0, 1], planar: !!info?.planar };
      }
      case "edge": {
        const shape = this.pickTarget()?.shape;
        const edge = shape?.edges[h.edgeId];
        if (!edge) return null;
        const v = (p: { x: number; y: number; z: number }): Vec3 => [p.x, p.y, p.z];
        return { kind: "edge", edgeId: h.edgeId, ref: { mid: v(edge.pointAt(0.5)), start: v(edge.startPoint), end: v(edge.endPoint) } };
      }
      case "region":
        return { kind: "region", sketchId: h.sketchId, sample: h.sample };
      case "plane":
        return { kind: "plane", name: h.name };
      case "sketch":
        return { kind: "feature", id: h.sketchId };
      default:
        return null;
    }
  }

  private featureClick(h: Hover) {
    const m = store.mode.value;
    if (m.kind !== "feature") return;
    const draft = structuredClone(m.draft);
    if (draft.type === "extrude" && h?.kind === "region") {
      if (draft.sketchId !== h.sketchId) {
        draft.sketchId = h.sketchId;
        draft.regions = [h.sample];
      } else {
        const results = store.resultFor(h.sketchId)?.regions ?? [];
        const effective = draft.regions.length ? draft.regions : results.filter((r) => !results.some((o) => o !== r && o.holes.includes(r.outer))).map((r) => r.sample);
        const has = effective.findIndex((s) => regionContains(h.region, s));
        draft.regions = has >= 0 ? effective.filter((_, i) => i !== has) : [...effective, h.sample];
        if (draft.regions.length === 0) draft.regions = [h.sample];
      }
    } else if ((draft.type === "fillet" || draft.type === "chamfer") && h?.kind === "edge") {
      const item = this.selectionItem(h);
      if (item?.kind !== "edge") return;
      const i = draft.edges.findIndex((e) => e.mid.every((v, k) => Math.abs(v - item.ref.mid[k]) < 1e-6));
      draft.edges = i >= 0 ? draft.edges.filter((_, k) => k !== i) : [...draft.edges, item.ref];
    } else if (draft.type === "hole" && (h?.kind === "face" || h?.kind === "sketchPoint")) {
      let point: Vec3;
      let normal: Vec3 | null;
      if (h.kind === "face") {
        const info = this.faceDetails(h.faceId, h.point);
        if (!info?.planar) return store.toast("Holes go on flat faces", true);
        point = h.point;
        normal = info.normal;
      } else {
        point = h.point;
        normal = h.normal;
        if (!normal) return store.toast("That sketch point is not on the part", true);
      }
      const near = draft.placements.findIndex((p) => Math.hypot(p.point[0] - point[0], p.point[1] - point[1], p.point[2] - point[2]) < 6 * this.scale);
      draft.placements = near >= 0 ? draft.placements.filter((_, i) => i !== near) : [...draft.placements, { point, normal }];
    } else {
      return;
    }
    store.updateDraft(draft);
  }

  private openContextMenu(cx: number, cy: number, px: number, py: number) {
    const m = store.mode.value;
    const items: store.MenuEntry[] = [];
    if (m.kind === "sketch") {
      items.push(...this.sketch.contextItems(px, py));
      items.push({ label: "Finish sketch", icon: "check", run: () => store.finishSketch() });
      items.push({ divider: true });
    } else if (m.kind === "idle") {
      const h = this.pick(px, py);
      if (h?.kind === "face") {
        const info = this.faceDetails(h.faceId, h.point);
        if (info?.planar) items.push({ label: "New sketch on this face", icon: "sketch", run: () => void store.createSketchOnFace(h.point, info.normal) });
      }
      if (h?.kind === "plane") items.push({ label: `New sketch on ${h.name}`, icon: "sketch", run: () => store.createSketchOn({ kind: "std", name: h.name }) });
      if (h?.kind === "sketch" || h?.kind === "region") {
        const id = h.sketchId;
        items.push({ label: "Edit sketch", icon: "edit", run: () => store.enterSketch(id) });
        items.push({ label: "Extrude", icon: "extrude", run: () => {
          store.selection.value = h.kind === "region" ? [{ kind: "region", sketchId: id, sample: h.sample }] : [{ kind: "feature", id }];
          store.startFeatureTool("extrude");
        } });
      }
      if (h?.kind === "edge") {
        const item = this.selectionItem(h);
        if (item) {
          items.push({ label: "Fillet edge", icon: "fillet", run: () => { store.selection.value = [item]; store.startFeatureTool("fillet"); } });
          items.push({ label: "Chamfer edge", icon: "chamfer", run: () => { store.selection.value = [item]; store.startFeatureTool("chamfer"); } });
        }
      }
      if (items.length) items.push({ divider: true });
    }
    items.push({ label: "Zoom to fit", icon: "fit", run: () => this.fit() });
    items.push({ label: "Isometric view", icon: "home", run: () => this.home() });
    store.contextMenu.value = { x: cx, y: cy, items };
  }

  // ---------- Thumbnail ----------

  thumbnail(): string | undefined {
    try {
      this.renderer.setClearColor(cssColor("--vp-background"));
      this.renderer.clear();
      this.renderer.render(this.scene, this.camera);
      const src = this.renderer.domElement;
      const c = document.createElement("canvas");
      c.width = 320;
      c.height = 200;
      const g = c.getContext("2d")!;
      const ratio = Math.max(c.width / src.width, c.height / src.height);
      const w = src.width * ratio;
      const h = src.height * ratio;
      g.drawImage(src, (c.width - w) / 2, (c.height - h) / 2, w, h);
      this.needsRender = true;
      return c.toDataURL("image/jpeg", 0.8);
    } catch {
      return undefined;
    }
  }
}

export function isTyping(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
}

export const viewportRef: { current: Viewport | null } = { current: null };
