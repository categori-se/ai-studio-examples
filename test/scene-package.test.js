import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {createSceneLoader, matchExactBuildingAddress, validateSceneIndex} from "../scene-package/scene-package.mjs";

const root = new URL("../scene-package/", import.meta.url);
const index = JSON.parse(await readFile(new URL("index.json", root), "utf8"));
const bytesFor = (path) => readFile(new URL(path, root));
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const point = (id, fullNumber, coord) => ({id, fullNumber, streetName:"Example Street", town:"Example", kind:"building-center", coord});

test("exact source matching preserves suffixes and rejects distinct ambiguous points", () => {
  const address = {fullNumber:"48A",streetName:"Example Street",town:"Example"};
  assert.equal(matchExactBuildingAddress(address,[point("wrong","48",[0,0])]),null);
  assert.deepEqual(matchExactBuildingAddress(address,[point("a","48A",[0,0]),point("b","48A",[0,0])]),{coord:[0,0],pointIds:["a","b"]});
  assert.equal(matchExactBuildingAddress(address,[point("a","48A",[0,0]),point("b","48A",[0.1,0])]),null);
  assert.equal(matchExactBuildingAddress(address,[{...point("parcel","48A",[0,0]),kind:"parcel-center"}]),null);
});

test("views lazily share frozen physical assets across separate occupancy frames", async () => {
  const reads = [];
  const loadView = createSceneLoader(index,{readAsset:async (path) => {reads.push(path); return bytesFor(path);}});
  assert.equal(reads.length,0);
  const [cafe, workshop] = await Promise.all([loadView("synthetic:occupancy:cafe"),loadView("synthetic:occupancy:workshop")]);
  assert.equal(reads.length,2);
  assert.strictEqual(cafe.building,workshop.building);
  assert.strictEqual(cafe.parcel,workshop.parcel);
  assert.notDeepEqual(cafe.occupancy.frame.originWgs84,workshop.occupancy.frame.originWgs84);
  assert.equal(workshop.occupancy.visitorCoord,null);
  assert.equal(cafe.building.evidence.height.metres,null);
  assert.equal(Object.isFrozen(cafe.building.geometry.coordinates[0]),true);
  assert.throws(() => {cafe.building.geometry.coordinates[0][0][0] = 3;},TypeError);
  await loadView("synthetic:occupancy:cafe");
  assert.equal(reads.length,2);
});

test("source revisions bind exact fixture bytes", async () => {
  for (const ref of Object.values(index.assets)) assert.equal(digest(await bytesFor(ref.path)),ref.sha256);
  const loadView = createSceneLoader(index,{readAsset:async (path) => Buffer.concat([await bytesFor(path),Buffer.from(" ")])});
  await assert.rejects(loadView("synthetic:occupancy:cafe"),/digest mismatch/);
});

test("index rejects unsafe paths, missing physical references and non-public visitor pins", () => {
  for (const mutate of [
    (copy) => {copy.assets["synthetic:structure:block-a"].path = "../private.json";},
    (copy) => {copy.occupancies["synthetic:occupancy:cafe"].buildingRef = "missing";},
    (copy) => {copy.occupancies["synthetic:occupancy:cafe"].buildingRef = "synthetic:parcel:lot-a";},
    (copy) => {copy.occupancies["synthetic:occupancy:workshop"].visitorCoord = [0,0];},
    (copy) => {copy.occupancies["synthetic:occupancy:cafe"].frame.z = "north";},
    (copy) => {copy.occupancies["synthetic:occupancy:cafe"].frame.originWgs84 = [0, Infinity];}
  ]) {
    const copy = structuredClone(index); mutate(copy);
    assert.throws(() => validateSceneIndex(copy));
  }
});

test("asset identity and CRS are verified after byte integrity", async () => {
  for (const field of ["id","kind","crs"]) {
    const copy = structuredClone(index);
    const ref = copy.assets["synthetic:structure:block-a"];
    const changed = JSON.parse(await bytesFor(ref.path));
    changed[field] = "wrong";
    const bytes = Buffer.from(JSON.stringify(changed));
    ref.sha256 = digest(bytes);
    const loadView = createSceneLoader(copy,{readAsset:(path) => path === ref.path ? bytes : bytesFor(path)});
    await assert.rejects(loadView("synthetic:occupancy:cafe"),/identity or CRS mismatch/);
  }
});
