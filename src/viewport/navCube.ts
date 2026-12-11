// The view cube in the top right corner. Click a face, edge or corner to look from there.
import {
  AmbientLight,
  BoxGeometry,
  CanvasTexture,
  DirectionalLight,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  OrthographicCamera,
  Quaternion,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  type WebGLRenderer,
} from "three";

export const CUBE_SIZE = 116;
export const CUBE_MARGIN = 12;

function label(text: string, bg: string, fg: string): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = bg;
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = fg;
  g.font = "600 26px Segoe UI, Roboto, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 64, 66);
  const t = new CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

export class NavCube {
  readonly scene = new Scene();
  readonly camera = new OrthographicCamera(-1.9, 1.9, 1.9, -1.9, 0.1, 20);
  private cube: Mesh;
  private highlight: Mesh | null = null;
  private hoverDir: Vector3 | null = null;
  private raycaster = new Raycaster();
  private root = new Group();

  constructor(colors: { face: string; text: string; edge: string; highlight: string }) {
    // Built Y-up then turned so "Top" faces +Z (SupahCAD is Z-up).
    const names = ["Right", "Left", "Top", "Bottom", "Front", "Back"];
    const mats = names.map((n) => new MeshLambertMaterial({ map: label(n, colors.face, colors.text) }));
    this.cube = new Mesh(new BoxGeometry(2, 2, 2), mats);
    const edges = new LineSegments(new EdgesGeometry(this.cube.geometry), new LineBasicMaterial({ color: colors.edge }));
    this.root.add(this.cube, edges);
    this.root.rotation.x = Math.PI / 2;
    this.scene.add(this.root);
    this.scene.add(new AmbientLight(0xffffff, 1.6));
    const sun = new DirectionalLight(0xffffff, 1.2);
    sun.position.set(2, -3, 4);
    this.scene.add(sun);
    this.highlightColor = colors.highlight;
  }

  private highlightColor: string;

  sync(quaternion: Quaternion) {
    this.camera.quaternion.copy(quaternion);
    this.camera.position.set(0, 0, 6).applyQuaternion(quaternion);
    this.camera.updateMatrixWorld();
  }

  /** Viewport rectangle (CSS px from top-left) where the cube is drawn. */
  rect(width: number) {
    return { x: width - CUBE_SIZE - CUBE_MARGIN, y: CUBE_MARGIN, w: CUBE_SIZE, h: CUBE_SIZE };
  }

  contains(px: number, py: number, width: number): boolean {
    const r = this.rect(width);
    return px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
  }

  /** The view direction (from target toward the eye, world Z-up) for the region under the cursor. */
  pick(px: number, py: number, width: number): Vector3 | null {
    const r = this.rect(width);
    const ndc = new Vector2(((px - r.x) / r.w) * 2 - 1, -((py - r.y) / r.h) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = this.raycaster.intersectObject(this.cube)[0];
    if (!hit) return null;
    const local = this.cube.worldToLocal(hit.point.clone());
    const d = new Vector3(
      Math.abs(local.x) > 0.6 ? Math.sign(local.x) : 0,
      Math.abs(local.y) > 0.6 ? Math.sign(local.y) : 0,
      Math.abs(local.z) > 0.6 ? Math.sign(local.z) : 0,
    );
    // Back to world: the cube root is rotated +90° about X.
    return d.applyAxisAngle(new Vector3(1, 0, 0), Math.PI / 2).round();
  }

  /** Shows which face, edge or corner a click would pick. Returns true if it changed. */
  hover(dir: Vector3 | null): boolean {
    if (dir && this.hoverDir && dir.equals(this.hoverDir)) return false;
    if (!dir && !this.hoverDir) return false;
    this.hoverDir = dir?.clone() ?? null;
    if (this.highlight) {
      this.scene.remove(this.highlight);
      this.highlight.geometry.dispose();
      this.highlight = null;
    }
    if (dir) {
      const size = [dir.x, dir.y, dir.z].map((c) => (c !== 0 ? 0.42 : 1.22));
      const geo = new BoxGeometry(size[0] + 0.02, size[1] + 0.02, size[2] + 0.02);
      this.highlight = new Mesh(geo, new MeshBasicMaterial({ color: this.highlightColor, transparent: true, opacity: 0.55, depthTest: true }));
      this.highlight.position.set(dir.x * 0.8, dir.y * 0.8, dir.z * 0.8);
      this.scene.add(this.highlight);
    }
    return true;
  }

  render(renderer: WebGLRenderer, width: number, height: number) {
    const r = this.rect(width);
    renderer.setScissorTest(true);
    renderer.setViewport(r.x, height - r.y - r.h, r.w, r.h);
    renderer.setScissor(r.x, height - r.y - r.h, r.w, r.h);
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, width, height);
  }
}

/** Camera orientation looking from `dir` toward the target, keeping world Z up where possible. */
export function viewQuaternion(dir: Vector3): Quaternion {
  const back = dir.clone().normalize(); // camera local +Z
  let up = new Vector3(0, 0, 1);
  if (Math.abs(back.dot(up)) > 0.999) up = back.z > 0 ? new Vector3(0, 1, 0) : new Vector3(0, -1, 0);
  const right = new Vector3().crossVectors(up, back).normalize();
  const trueUp = new Vector3().crossVectors(back, right).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right, trueUp, back));
}
