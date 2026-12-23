// node tests/check.mjs   Presets, Surprise me and Evolve stay in range, and every preset in the gallery has its picture.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { FACTORY } from '../engine/presets.js';
import { PARAM, PARAMS } from '../engine/schema.js';
import { randomPreset, mutatePreset } from '../engine/generate.js';
import { normalizePreset } from '../engine/modulation.js';
const file = (p) => new URL('../' + p, import.meta.url), inside = (pr, what) => { for (const d of PARAMS) { const v = pr.params[d.key]; assert(Number.isFinite(v) && v >= d.min - 1e-9 && v <= d.max + 1e-9, `${what}: ${d.key} = ${v}`); } for (const [k, [, a]] of Object.entries(pr.mods)) assert(PARAM[k] && Math.abs(a) <= 1, what + ': route ' + k); };
for (const f of FACTORY) {
  inside(normalizePreset(f), f.name);
  assert(existsSync(file('thumbs/' + f.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.jpg')), 'no picture: ' + f.name);
  for (let i = 0; i < 10; i++) { const p = normalizePreset(f), before = JSON.stringify(p), m = mutatePreset(p, 0.1 + i / 10); inside(m, f.name + ' evolved'); assert.equal(JSON.stringify(p), before); assert.notEqual(JSON.stringify(m.params), JSON.stringify(p.params)); }
}
for (let i = 0; i < 500; i++) inside(randomPreset(), 'random');
const v = readFileSync(file('main.js'), 'utf8').match(/VERSION = '([^']+)'/)[1];   // one version everywhere
for (const f of ['index.html', 'kit-glue.js']) assert(!readFileSync(file(f), 'utf8').match(/v=3\.\d+\.\d+|version: '3\.\d+\.\d+/g).some((x) => !x.endsWith(v)), f + ' has another version');
assert(readFileSync(file('README.md'), 'utf8').includes(`- **${v}**`));
console.log('all checks passed');
