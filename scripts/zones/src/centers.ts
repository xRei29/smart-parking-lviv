// Prints the demo clusters found in the OSM data (names, OSM ids, coordinates).
// Nothing is generated here.
//
//   pnpm zones:centers
import { nameOf, resolveClusters } from "./clusters.js";
import {
  centroid,
  distanceM,
  polylineLengthM,
  readFeatures,
  vertices,
  type Position,
} from "./osm.js";

function fmt(p: Position): string {
  return `${p[1].toFixed(5)}, ${p[0].toFixed(5)}`;
}

const clusters = resolveClusters(await readFeatures());

for (const cluster of clusters) {
  console.log(`\n=== ${cluster.title} (${cluster.id}) ===`);
  if (cluster.dropped.length > 0) {
    console.log(
      `  ignored ${cluster.dropped.length} same-named object(s) far from the main group:`,
    );
    for (const f of cluster.dropped) {
      console.log(`    ${f.id} "${nameOf(f)}" at ${fmt(centroid(f.geometry))}`);
    }
  }
  const byName = new Map<string, typeof cluster.objects>();
  for (const f of cluster.objects) byName.set(nameOf(f), [...(byName.get(nameOf(f)) ?? []), f]);
  for (const [name, group] of byName) {
    const length = group.reduce((s, f) => s + polylineLengthM(vertices(f.geometry)), 0);
    console.log(
      `  - "${name}": ${group.length} OSM object(s), total length ${Math.round(length)} m, e.g. ${group[0]!.id}`,
    );
  }
  console.log(`  cluster center (lat, lon): ${fmt(cluster.center)}`);
  console.log(`  farthest object from the center: ${Math.round(cluster.farthestM)} m`);
}

console.log("\n=== Distances between cluster centers ===");
for (let i = 0; i < clusters.length; i++) {
  for (let j = i + 1; j < clusters.length; j++) {
    const d = distanceM(clusters[i]!.center, clusters[j]!.center);
    console.log(`  ${clusters[i]!.id} <-> ${clusters[j]!.id}: ${Math.round(d)} m`);
  }
}
