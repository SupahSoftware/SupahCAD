// Reading and writing .supahcad files (pretty JSON).
import { FORMAT_VERSION, type CadDocument, type Feature } from "./model";

export const FILE_EXTENSION = "supahcad";

export function serializeDocument(doc: CadDocument): string {
  return JSON.stringify(doc, null, 2) + "\n";
}

export class FileFormatError extends Error {}

const FEATURE_TYPES = new Set(["sketch", "extrude", "chamfer", "fillet", "hole"]);

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function checkFeature(f: unknown, i: number): Feature {
  if (!isObject(f)) throw new FileFormatError(`Feature ${i + 1} is not an object`);
  if (typeof f.id !== "string" || typeof f.name !== "string")
    throw new FileFormatError(`Feature ${i + 1} is missing its id or name`);
  if (typeof f.type !== "string" || !FEATURE_TYPES.has(f.type))
    throw new FileFormatError(`Feature "${f.name}" has an unknown type "${String(f.type)}"`);
  if (f.type === "sketch") {
    if (!Array.isArray(f.points) || !Array.isArray(f.entities) || !Array.isArray(f.constraints))
      throw new FileFormatError(`Sketch "${f.name}" is damaged`);
  }
  return f as unknown as Feature;
}

/** Parses and sanity checks a document. Throws FileFormatError with a readable message. */
export function parseDocument(text: string): CadDocument {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new FileFormatError("This file is not a SupahCAD part (it is not valid JSON)");
  }
  if (!isObject(raw) || raw.format !== "supahcad")
    throw new FileFormatError("This file is not a SupahCAD part");
  if (typeof raw.version !== "number" || raw.version > FORMAT_VERSION)
    throw new FileFormatError("This part was made by a newer SupahCAD. Please update to open it.");
  if (typeof raw.id !== "string" || !Array.isArray(raw.features))
    throw new FileFormatError("This part file is damaged");
  const features = raw.features.map(checkFeature);
  const now = new Date().toISOString();
  return {
    format: "supahcad",
    version: FORMAT_VERSION,
    id: raw.id,
    name: typeof raw.name === "string" ? raw.name : "Untitled part",
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : now,
    modifiedAt: typeof raw.modifiedAt === "string" ? raw.modifiedAt : now,
    features,
    camera: isObject(raw.camera) ? (raw.camera as unknown as CadDocument["camera"]) : undefined,
    thumbnail: typeof raw.thumbnail === "string" ? raw.thumbnail : undefined,
  };
}

/** Light header read for the lobby: name, id, thumbnail, without trusting the rest. */
export function peekDocument(text: string): Pick<CadDocument, "id" | "name" | "modifiedAt" | "thumbnail"> | null {
  try {
    const d = parseDocument(text);
    return { id: d.id, name: d.name, modifiedAt: d.modifiedAt, thumbnail: d.thumbnail };
  } catch {
    return null;
  }
}

/** "C:\parts\bracket.supahcad" to "bracket". */
export function nameFromPath(path: string): string {
  const base = path.split(/[\\/]/).pop() ?? path;
  return base.replace(new RegExp(`\\.${FILE_EXTENSION}$`, "i"), "");
}

export function withExtension(path: string, ext: string): string {
  return path.toLowerCase().endsWith(`.${ext}`) ? path : `${path}.${ext}`;
}
