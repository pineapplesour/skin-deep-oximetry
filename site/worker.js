import { simulate } from './src/mc.js';
self.onmessage = e => {
  const r = simulate(e.data);
  self.postMessage({ tracks: r.tracks, Rd: r.Rd, seen: r.rings.reduce((s, x) => s + x.seen, 0) });
};
