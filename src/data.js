// Build "runs" from manifest + binary tables. getBuffer(file) -> Promise<ArrayBuffer>
export async function loadRuns(manifest, getBuffer) {
  const runs = {};
  for (const run of manifest.runs) {
    const buf = await getBuffer(run.file);
    const all = new Float32Array(buf);
    let o = 0;
    const rings = run.rings.map(r => { const d = all.subarray(o, o + r.stored * 5); o += r.stored * 5; return { r: r.r, seen: r.seen, data: d }; });
    (runs[run.scale.toFixed(1)] ??= {})[run.nm] = { photons: run.photons, rings, meta: run };
  }
  return runs; // runs['1.0'][660].rings[1]
}
