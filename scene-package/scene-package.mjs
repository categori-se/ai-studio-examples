import {createHash} from "node:crypto";

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const normalized = (value) => typeof value === "string" ? value.trim().toUpperCase().replace(/\s+/g, " ") : "";
const coordinate = (value) => Array.isArray(value) && value.length === 2 && value.every(Number.isFinite) && Math.abs(value[0]) <= 180 && Math.abs(value[1]) <= 90;

/** Match already-standardized full addresses without discarding number suffixes. */
export function matchExactBuildingAddress(address, points) {
  const fields = ["fullNumber", "streetName", "town"];
  if (fields.some((key) => !normalized(address[key]))) return null;
  const matches = points.filter((point) =>
    ["building-center", "building-matched"].includes(point.kind) &&
    fields.every((key) => normalized(point[key]) === normalized(address[key])) &&
    coordinate(point.coord));
  const coordinates = new Set(matches.map((point) => JSON.stringify(point.coord)));
  if (coordinates.size !== 1) return null;
  return {coord: [...matches[0].coord], pointIds: [...new Set(matches.map((point) => point.id))]};
}

export function validateSceneIndex(index) {
  if (index?.schemaVersion !== 1 || !index.assets || !index.occupancies) throw new Error("Invalid example scene index");
  for (const [id, asset] of Object.entries(index.assets)) {
    if (!["building", "parcel"].includes(asset.kind) || !/^fixtures\/[a-z0-9-]+\.json$/.test(asset.path) || !/^[a-f0-9]{64}$/.test(asset.sha256)) {
      throw new Error(`Unsafe asset path or missing digest: ${id}`);
    }
  }
  for (const [id, occupancy] of Object.entries(index.occupancies)) {
    if (occupancy.id !== id || index.assets[occupancy.buildingRef]?.kind !== "building" || index.assets[occupancy.parcelRef]?.kind !== "parcel") {
      throw new Error(`Unresolved physical reference: ${id}`);
    }
    if (occupancy.frame?.horizontalCrs !== "EPSG:3857" || occupancy.frame?.x !== "east" || occupancy.frame?.z !== "south" || !coordinate(occupancy.frame?.originWgs84)) {
      throw new Error(`Missing explicit scene frame: ${id}`);
    }
    if (occupancy.visitingStatus !== "public" && occupancy.visitorCoord !== null) {
      throw new Error(`Non-public occupancy cannot create a visitor coordinate: ${id}`);
    }
    if (occupancy.visitorCoord !== null && !coordinate(occupancy.visitorCoord)) throw new Error(`Invalid visitor coordinate: ${id}`);
  }
  return index;
}

function freeze(value) {
  if (value && typeof value === "object") {
    for (const item of Object.values(value)) freeze(item);
    Object.freeze(value);
  }
  return value;
}

/**
 * readAsset(path) is supplied by the owning app and must return exact bytes.
 * No source is read until a caller opens a view. Shared assets are read once.
 */
export function createSceneLoader(index, {readAsset}) {
  const snapshot = freeze(structuredClone(validateSceneIndex(index)));
  const pending = new Map();
  async function loadAsset(id) {
    const ref = snapshot.assets[id];
    const key = `${id}:${ref.sha256}`;
    if (!pending.has(key)) pending.set(key, (async () => {
      const bytes = await readAsset(ref.path);
      if (digest(bytes) !== ref.sha256) throw new Error(`Asset digest mismatch: ${id}`);
      const asset = JSON.parse(Buffer.from(bytes).toString("utf8"));
      if (asset.id !== id || asset.kind !== ref.kind || asset.crs !== "EPSG:4326") throw new Error(`Asset identity or CRS mismatch: ${id}`);
      return freeze(asset);
    })());
    try {
      return await pending.get(key);
    } catch (error) {
      pending.delete(key);
      throw error;
    }
  }
  return async function loadView(id) {
    const occupancy = snapshot.occupancies[id];
    if (!occupancy) throw new Error(`Unknown occupancy: ${id}`);
    const [building, parcel] = await Promise.all([loadAsset(occupancy.buildingRef), loadAsset(occupancy.parcelRef)]);
    return {occupancy, building, parcel};
  };
}
