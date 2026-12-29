# One physical building, separate occupants and views

This deterministic recipe shows how an owning application can retain a building
and parcel once, then open lightweight business views against those same exact
revisions. It is an example-specific shape, not a proposed Studio Core or
Contracts schema, a source connector, a renderer or an operating hosted service.
Every identity, source, coordinate and geometry here is fictional. The small
rectangles near the geographic origin represent no real property or business.

`index.json` connects two fictional occupants of the same building and parcel.
Each keeps its own address association, visiting status, scene frame and separate
visitor coordinate. The contact-only occupant has no visitor coordinate. A
rendering origin identifies a coordinate frame; it cannot create a visitor pin,
entrance, ownership claim or permission to enter. Occupants sharing a physical
building do not automatically share its whole facade or every shop entrance.

The immutable fixture bytes retain stable source IDs and WGS84 (`EPSG:4326`)
geometry. The index binds each asset to its SHA-256 digest. Each occupancy names
its own rendering origin and explicit axes in projected `EPSG:3857` meters:
positive X east and positive Z south. The projection has latitude-dependent
scale; an application requiring measured local dimensions should use a suitable
local metric CRS and record its transform. Do not rewrite the canonical physical
asset with tenant-relative coordinates. Both views must keep the same physical
asset revision even if their origins differ.

Evidence is retained separately for horizontal geometry, height, roof form,
facade and freshness. The building fixture has a source outline but unknown
height, roof form and current exterior. Its display height and flat roof are
explicit display parameters shared by both occupants. A footprint does not
measure a roof height; bare-earth elevation is not a roof surface. Source dates
and measurements should stay separate from later facade refinements rather
than becoming one invented confidence score.

`matchExactBuildingAddress` expects already-standardized full street numbers,
street names and towns. `48A` cannot match `48`, and two distinct matching
building-point coordinates stay unresolved. Equal-coordinate records retain
their separate source point IDs. The application must separately establish
that this exact point belongs to one containing source building and parcel;
this small recipe deliberately supplies no nearest-building fallback.

The dependency-free Node example can be used with an application-owned file
reader. Creating a loader reads nothing; opening two views reads each physical
asset once, validates its digest and identity, and returns frozen shared assets.
A website can ship a small index initially and load assets only when a user
opens a model. A browser adapter can implement the same byte/digest check with
Web Crypto. Keep source masters and private data in the owning application's
storage; publish only reviewed derivatives and bounded evidence references.

```js
import {readFile} from "node:fs/promises";
import {createSceneLoader} from "./scene-package.mjs";

const root = new URL("./", import.meta.url);
const index = JSON.parse(await readFile(new URL("index.json", root), "utf8"));
const loadView = createSceneLoader(index, {
  readAsset: (path) => readFile(new URL(path, root))
});
const cafe = await loadView("synthetic:occupancy:cafe");
```

Run this recipe's checks without installing dependencies or accessing a network:

```sh
node --test test/scene-package.test.js
node scripts/check-public-tree.mjs
```

The tests reject suffix loss, ambiguous points, broken physical references,
non-public visitor coordinates, path traversal, digest drift, mismatched asset
identity and mismatched CRS. They also prove lazy loading and reuse of identical
physical objects across occupants with different view origins. This recipe does
not change the released six-file browser demo or its provenance chain.
