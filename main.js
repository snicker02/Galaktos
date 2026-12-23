// Galaktos — audio-reactive feedback visualizer with editable, modulatable presets.
// Entry point: render loop, preset state, input, save/import/capture.
import { Renderer } from './engine/renderer.js';
import { AudioEngine } from './engine/audio.js';
import { Modulator, normalizePreset, clonePreset, compactPreset, mixValues } from './engine/modulation.js';
import { randomPreset, mutatePreset } from './engine/generate.js';
import { PARAM, DERIVED } from './engine/schema.js';
import { Library } from './ui/library.js';
import { buildPanels } from './ui/panels.js';
import { download } from './ui/widgets.js';
import { initLayout } from './ui/layout.js';
import { Recorder } from './engine/recorder.js';
import { h, buildBar, setBtn, Gallery, MutationGrid, look } from './ui/simple.js';

const VERSION = '3.1.0';
const LS_SETTINGS = 'galaktos.settings';
const DEFAULT_OUT = Object.freeze({
  speed: 1, fpsCap: 0, resScale: 1, simScale: 1, blend: 2.5, cycle: 0, cycleRandom: true, showTitle: true,
  recFormat: 'mp4', recMbps: 16, recFps: 60,
});

const $ = (id) => document.getElementById(id);
const readSettings = () => { try { return JSON.parse(localStorage.getItem(LS_SETTINGS)) || {}; } catch { return {}; } };

function newPhases() { return Object.fromEntries(DERIVED.map((k) => [k, 0])); }

const app = {
  VERSION,
  out: { ...DEFAULT_OUT },
  paused: false, stepOnce: false, recording: false,
  preset: null, baseline: null, currentId: null, edited: false,
  values: null, prevPreset: null, blendT: 0, blendDur: 0,
  phases: newPhases(), prevPhases: null,
  time: 0,
};
window.galaktos = app;

function fatal(msg) { const f = $('fatal'); f.style.display = 'flex'; f.textContent = msg; }

function boot() {
  const saved = readSettings();
  Object.assign(app.out, saved.out || {});
  try {
    app.renderer = new Renderer($('out'));
  } catch (e) { fatal('Could not start WebGL: ' + e.message); console.error(e); return; }
  // GPU context loss (phones reclaim it when the tab is backgrounded): pause, then rebuild the renderer on restore.
  $('out').addEventListener('webglcontextlost', (e) => { e.preventDefault(); app.glLost = true; });
  $('out').addEventListener('webglcontextrestored', () => {
    try { app.renderer = new Renderer($('out')); app.glLost = false; app.resize(); }
    catch (e) { fatal('Could not restore WebGL: ' + e.message); console.error(e); }
  });
  app.audio = new AudioEngine();
  app.audio.set(saved.audio || {});
  app.mod = new Modulator();
  app.lib = new Library(app);

  const first = saved.lastId && app.lib.get(saved.lastId) ? saved.lastId : app.lib.factoryIds[0];
  setPreset(app.lib.get(first).preset, first, 0);

  app.panels = buildPanels(app);
  app.lib.setCurrent(first);
  buildSimple();
  record();
  initLayout(app);

  new ResizeObserver(() => app.resize()).observe($('stage'));
  app.resize();
  wireKeys();
  wireDrop();
  wirePointer();
  // Browsers keep audio suspended until a user gesture; resume on the next tap/click/key.
  const wake = () => { const c = app.audio.ctx; if (c && c.state === 'suspended') c.resume(); };
  window.addEventListener('pointerdown', wake, true);
  window.addEventListener('keydown', wake, true);
  $('warnClose').onclick = () => { document.body.classList.add('warnhidden'); app.resize(); }; // hidden for this visit only
  $('showPanel').onclick = () => app.togglePanel();
  $('fsBtn').onclick = () => {
    const d = document;
    if (d.fullscreenElement) d.exitFullscreen(); else (d.documentElement.requestFullscreen || (() => {})).call(d.documentElement);
  };
  showTitle(app.preset.name);
  requestAnimationFrame(loop);
}

// ---------------- presets ----------------
function setPreset(pr, id, blend) {
  const next = normalizePreset(pr);
  if (app.preset && blend > 0) {
    app.prevPreset = clonePreset(app.preset);
    app.prevPhases = app.phases;
    app.blendT = 0; app.blendDur = blend;
  } else { app.prevPreset = null; app.prevPhases = null; }
  app.phases = newPhases(); // every preset starts from its authored angles
  app.preset = next;
  app.baseline = clonePreset(next);
  app.currentId = id;
  app.edited = false;
}

app.loadById = function (id, blend) {
  const e = app.lib.get(id);
  if (!e) return;
  setPreset(e.preset, id, blend == null ? app.out.blend : blend);
  app.lib.setCurrent(id);
  app.panels.onPresetLoaded();
  showTitle(e.name);
  app.saveSettings();
  record();
};

function loadUnsaved(pr, msg, blend = app.out.blend) {
  setPreset(pr, null, blend);
  app.edited = true;
  app.lib.setCurrent(null);
  app.panels.onPresetLoaded();
  showTitle(app.preset.name);
  if (msg) app.toast(msg);
  record();
}

app.newRandom = () => loadUnsaved(randomPreset(), 'New random preset — Save it if you like it');
app.mutate = (amt = 0.4) => {
  const keepBase = app.baseline;
  loadUnsaved(mutatePreset(app.preset, amt));
  app.baseline = keepBase; // double-tap reset still goes back to the original
  record();
};
app.revert = () => {
  app.preset = clonePreset(app.baseline);
  app.edited = false;
  app.panels.onPresetLoaded();
  app.toast('Reverted');
  record();
};
let editT = 0;
app.markEdited = () => { app.edited = true; clearTimeout(editT); editT = setTimeout(record, 500); };

// ---------------- undo / redo: whole presets ----------------
const hist = []; let hpos = -1;
function record() {
  clearTimeout(editT);
  const now = JSON.stringify(app.preset), top = hist[hpos];
  if (!top || top.look !== now) { hist.splice(hpos + 1); hist.push({ look: now }); if (hist.length > 80) hist.shift(); hpos = hist.length - 1; }
  Object.assign(hist[hpos], { id: app.currentId, base: JSON.stringify(app.baseline), edited: app.edited });
  if (window.__kit) window.__kit.syncHistory();
}
function goTo(i) {
  if (i < 0 || i >= hist.length) return;
  hpos = i; const s = hist[i];
  setPreset(JSON.parse(s.look), s.id, 0.5);
  app.baseline = JSON.parse(s.base); app.edited = s.edited;
  app.lib.setCurrent(s.id); app.panels.onPresetLoaded(); showTitle(app.preset.name); app.saveSettings();
  if (app.paused) app.togglePause();
}
app.history = { undo: () => { record(); goTo(hpos - 1); }, redo: () => goTo(hpos + 1), state: () => ({ undo: hpos > 0, redo: hpos < hist.length - 1 }) };

// ---------------- small simulations beside the main picture ----------------
// A preset runs in feedback buffers of its own on the main renderer. The mutation grid, the checks behind Evolve and
// Surprise me, and tools/thumbs.py use these.
app.makeSim = (pr, w, hh) => ({ pr: normalizePreset(pr), w, h: hh, targets: [app.renderer._target(w, hh), app.renderer._target(w, hh)], ph: newPhases(), v: null });
app.freeSim = (s) => { const gl = app.renderer.gl; for (const t of s.targets) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); } s.targets = []; };
app.stepSim = (s, dt) => {
  const R = app.renderer, main = R.targets;
  s.v = advancePhases(app.mod.evaluate(s.pr, {}), s.ph, dt);
  R.targets = s.targets; R.setAudio(smoothWave(app.audio.wave, s.v.waveSmooth), app.audio.spec); R.step(s.v, app.time); s.targets = R.targets; R.targets = main;
};
app.drawSim = (s, cv) => {
  const R = app.renderer, out = R.canvas, main = R.targets;
  if (out.width !== s.w || out.height !== s.h) { out.width = s.w; out.height = s.h; }
  R.targets = s.targets; R.setIris(s.pr.iris && s.pr.iris.lut); R.present(s.v, app.time); R.targets = main;
  if (cv.width !== s.w || cv.height !== s.h) { cv.width = s.w; cv.height = s.h; }
  cv.getContext('2d').drawImage(out, 0, 0);
};
// not empty, not washed out
const worth = (l) => l.mean > 0.012 && l.mean < 0.8 && l.hot < 0.4 && (l.off > 0.03 || l.mean > 0.1);
const probe = h('canvas');
function tryOut(pr) {
  const s = app.makeSim(pr, 128, 80); let ok = true;
  for (let i = 1; i <= 90 && ok; i++) { app.time += 1 / 60; app.audio.update(1 / 60); app.mod.update(1 / 60, app.audio.levels, s.pr.params); app.stepSim(s, 1 / 60); if (i === 60 || i === 90) { app.drawSim(s, probe); ok = worth(look(probe)); } }
  app.freeSim(s); return ok;
}
function pickGood(make) {
  if (app.glLost || !app.renderer.targets.length) return make();
  let pr; for (let i = 0; i < 7; i++) { pr = make(); if (tryOut(pr)) break; }
  app.resize(); return pr;
}
app.surprise = () => { if (app.paused) app.togglePause(); loadUnsaved(pickGood(randomPreset)); };
app.evolve = () => {
  if (app.paused) app.togglePause();
  const keep = app.baseline, pr = pickGood(() => mutatePreset(app.preset, 0.4)); pr.name = app.preset.name;
  loadUnsaved(pr); app.baseline = keep; record();
};

// ---------------- the controls on the picture (ui/simple.js); kit-glue.js decides which show ----------------
function buildSimple() {
  const stage = $('stage'), top = () => stage.style.setProperty('--sb-top', $('warn').offsetHeight + 'px');
  new ResizeObserver(top).observe($('warn'));   // the flashing-lights warning stays in sight above the gallery and the grid
  const fileOf = (n) => n.toLowerCase().replace(/[^a-z0-9]+/g, '-'), entry = (id) => { const e = app.lib.get(id); return { key: id, name: e.name, file: e.kind === 'factory' ? fileOf(e.name) : null }; };
  app.fileOf = fileOf;
  app.gallery = new Gallery({ host: stage, title: 'Presets', version: VERSION, current: () => app.currentId, onPick: (id) => { if (app.paused) app.togglePause(); app.loadById(id); },
    groups: () => [['Your favorites', app.lib.ids('fav').map(entry)], ['Saved by you', app.lib.ids('mine').map(entry)], ['Imported', app.lib.ids('imported').map(entry)], ['Presets', app.lib.ids('factory').map(entry)]] });
  let per = 9, last = 0, turn = 0;
  const free = (tiles) => { for (const t of tiles) if (t.sim) { app.freeSim(t.sim); t.sim = null; } }; let mine = [];
  app.grid = new MutationGrid({ host: stage, aspect: () => stage.clientWidth / Math.max(1, stage.clientHeight), parent: () => clonePreset(app.preset),
    breed: (p, s) => { const m = mutatePreset(p, s * 0.9); m.name = p.name; return m; },
    apply: (p) => { const keep = app.baseline; loadUnsaved(p, '', 0); app.baseline = keep; record(); },
    begin: (tiles) => { free(mine); mine = tiles; last = 0; }, end: () => { free(mine); mine = []; app.resize(); },
    frame: (tiles, me) => {
      if (app.glLost) { me.close(); return; }
      const now = performance.now(), raw = last ? now - last : 16, dt = Math.min(0.05, raw / 1000); last = now;
      if (raw > 45) per = Math.max(2, per - 1); else if (raw < 24) per = Math.min(16, per + 1);   // a slow device moves fewer tiles a frame
      app.time += dt; app.audio.update(dt); app.mod.update(dt, app.audio.levels, app.preset.params);
      for (let k = 0; k < Math.min(per, tiles.length); k++) {
        const t = tiles[turn++ % tiles.length]; if (!t.look) continue;
        if (t.sim && t.simOf !== t.look) { app.freeSim(t.sim); t.sim = null; }
        if (!t.sim) { t.sim = app.makeSim(t.look, me.tw, me.th); t.simOf = t.look; }
        for (let i = t.ready ? 1 : 6; i > 0; i--) { app.stepSim(t.sim, t.ready ? dt * Math.max(1, tiles.length / per) : 1 / 60); t.n++; }
        if (!t.ready && t.n < 48) continue;                       // a look needs a moment to grow before it is shown
        app.drawSim(t.sim, t.cv);
        if (!t.ready) { if (!t.mine && t.tries < 4 && !worth(look(t.cv))) me.again(t); else me.ready(t); }
      }
    } });
  const src = { synth: () => app.useSynth(), mic: () => app.useMic(), file: () => file.click() };
  const file = h('input', { type: 'file', accept: 'audio/*', hidden: true, onchange: () => { if (file.files[0]) app.useFile(file.files[0]); file.value = ''; } });
  const strip = h('div', { class: 'sb-strip', role: 'group', 'aria-label': 'Sound', hidden: true }, [['synth', 'Built-in beat'], ['mic', 'Microphone'], ['file', 'Your song…']].map(([k, t]) => h('button', { type: 'button', 'data-src': k, text: t, onclick: src[k] })));
  const { bar, btn } = buildBar(stage, [
    ['presets', 'pictures', 'Presets', 'Pick a preset by its picture', () => app.gallery.open()],
    ['more', 'more', 'More like this', 'See eight variations of this and pick the one you like', () => { if (app.paused) app.togglePause(); app.grid.open(true); }],
    ['evolve', 'evolve', 'Evolve', 'Change this a little', app.evolve],
    ['surprise', 'surprise', 'Surprise me', 'A brand-new random look', app.surprise],
    ['sound', 'sound', 'Sound', 'What it moves to: a built-in beat, the microphone or a song', () => { strip.hidden = !strip.hidden; app.syncSimple(); }],
    ['pause', 'pause', 'Pause', 'Stop or start the motion', () => app.togglePause()]
  ]);
  stage.append(strip, file);
  app.simple = { bar, btn, strip };
  app.syncSimple = () => {
    setBtn(btn.pause, app.paused ? 'play' : 'pause', app.paused ? 'Play' : 'Pause'); btn.pause.classList.toggle('on', app.paused);
    btn.sound.classList.toggle('on', !strip.hidden); btn.sound.setAttribute('aria-expanded', String(!strip.hidden));
    for (const b of strip.children) { const on = b.dataset.src === app.audio.mode; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
  };
  app.syncSimple();
}

// ---------------- render loop ----------------
let last = performance.now(), acc = 0, cycleT = 0;
const waveBuf = new Float32Array(512);

function smoothWave(src, s) {
  if (s <= 0) return src;
  const a = Math.min(0.95, s);
  let y = src[0];
  for (let i = 0; i < 512; i++) { y = y * a + src[i] * (1 - a); waveBuf[i] = y; }
  for (let i = 510; i >= 0; i--) waveBuf[i] = waveBuf[i] * a + waveBuf[i + 1] * (1 - a);
  return waveBuf;
}

// Integrate spins/speeds into phases (per preset, so a preset never inherits another's angles).
function advancePhases(v, ph, sdt) {
  ph.wavePhase += v.waveSpin * sdt;
  ph.shapePhase += v.shapeSpin * sdt;
  ph.orbitPhase += v.shapeOrbitSpin * sdt;
  ph.sparkPhase += v.sparkSpeed * sdt;
  ph.foldPhase += v.foldSpin * sdt;
  ph.palAcc = (ph.palAcc + v.palSpeed * sdt) % 1000;
  ph.kalAcc += v.outKaleidoSpin * sdt;
  ph.curvePhase += v.curveSpin * sdt;
  ph.curveRotPhase += v.curveRot * sdt;
  ph.spiralPhase += v.spiralSpin * sdt;
  ph.rayPhase += v.raySpin * sdt;
  ph.ringPhase += v.ringSpeed * sdt;
  ph.gridPhase += v.gridSpin * sdt;
  ph.blobPhase += v.blobSpeed * sdt;
  ph.plasmaPhase += v.plasmaSpeed * sdt;
  ph.fracPhase += v.fracSpin * sdt;
  ph.kifsPhase += v.kifsSpin * sdt;
  ph.kifsTwistPhase += v.kifsTwistSpin * sdt;
  return Object.assign(v, ph);
}

function computeValues(dt, sdt) {
  const v = advancePhases(app.mod.evaluate(app.preset, {}), app.phases, sdt);
  if (app.prevPreset) {
    app.blendT += dt;
    const k = Math.min(1, app.blendT / app.blendDur);
    const e = k * k * (3 - 2 * k);
    const pv = advancePhases(app.mod.evaluate(app.prevPreset, {}), app.prevPhases, sdt);
    mixValues(pv, v, e, v);
    for (const key of DERIVED) v[key] = pv[key] + (app.phases[key] - pv[key]) * e;
    if (k >= 1) { app.prevPreset = null; app.prevPhases = null; }
  }
  return v;
}

function loop(now) {
  requestAnimationFrame(loop);
  if (app.glLost || !app.renderer.targets.length) { last = now; return; }   // lost context, or no size yet (first frames on phones)
  let dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  if (app.grid && app.grid.isOpen) return;   // the grid is using the renderer
  const o = app.out;

  if (app.paused && !app.stepOnce) {
    if (app.values) { app.renderer.setIris(app.preset.iris && app.preset.iris.lut); app.renderer.present(app.values, app.time); }
    app.panels.tick(dt);
    return;
  }
  if (app.stepOnce) { dt = 1 / 60; app.stepOnce = false; }
  else if (o.fpsCap > 0) {
    acc += dt;
    if (acc < 1 / o.fpsCap) { app.panels.tick(dt); return; }
    dt = Math.min(0.1, acc); acc = 0;
  }

  const sdt = dt * o.speed;
  app.time += sdt;
  app.audio.update(dt);
  app.mod.update(sdt, app.audio.levels, app.preset.params);
  const v = computeValues(dt, sdt);
  app.values = v;

  app.renderer.setAudio(smoothWave(app.audio.wave, v.waveSmooth), app.audio.spec);
  app.renderer.step(v, app.time);
  app.renderer.setIris(app.preset.iris && app.preset.iris.lut);
  app.renderer.present(v, app.time);
  if (recorder && recorder.active) recorder.captureFrame();
  app.panels.tick(dt);

  if (o.cycle > 0) {
    cycleT += dt;
    if (cycleT >= o.cycle) { cycleT = 0; if (o.cycleRandom) app.lib.random(); else app.lib.step(1); }
  } else cycleT = 0;
}

// ---------------- sizing / ui state ----------------
app.resize = function () {
  if (app.grid && app.grid.isOpen) return;   // it resizes when it closes
  const r = $('stage').getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2) * app.out.resScale;
  app.renderer.resize(Math.round(r.width * dpr), Math.round(r.height * dpr), app.out.simScale);
};

app.togglePanel = function () {
  document.body.classList.toggle('nopanel');
  requestAnimationFrame(() => app.resize());
};
app.togglePause = function () { app.paused = !app.paused; app.panels.refreshPause(); app.syncSimple(); app.toast(app.paused ? 'Paused' : 'Running'); };
app.step = function () { app.paused = true; app.stepOnce = true; app.panels.refreshPause(); app.syncSimple(); };

let titleTimer = 0;
function showTitle(name) {
  const t = $('title');
  if (!app.out.showTitle) { t.classList.add('hide'); return; }
  t.textContent = name;
  t.classList.remove('hide');
  clearTimeout(titleTimer);
  titleTimer = setTimeout(() => t.classList.add('hide'), 3000);
}

let toastTimer = 0;
app.toast = function (msg, err) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.toggle('err', !!err);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), err ? 5000 : 1800);
};

let saveTimer = 0;
app.saveSettings = function () {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(LS_SETTINGS, JSON.stringify({
        out: app.out, audio: app.audio.p,
        lastId: app.currentId && !app.currentId.startsWith('i::') ? app.currentId : null,
      }));
    } catch { /* */ }
  }, 250);
};

app.resetSettings = function () {
  app.out = { ...DEFAULT_OUT };
  app.audio.set({});
  app.resize();
  app.panels.rebuildOutput(); app.panels.rebuildAudio();
  app.saveSettings();
  app.toast('Settings reset');
};

// ---------------- audio sources ----------------
app.useSynth = function () { app.audio.useSynth(); app.panels.rebuildAudio(); app.syncSimple(); app.toast('Synth pulse'); };
app.useMic = async function () {
  try { await app.audio.useMic(); app.panels.rebuildAudio(); app.syncSimple(); app.toast('Listening to the microphone'); }
  catch (e) { app.toast('Microphone unavailable: ' + (e.message || e.name), true); }
};
app.useFile = function (file) {
  try { app.audio.useFile(file); app.panels.rebuildAudio(); app.syncSimple(); app.toast('Playing ' + file.name); }
  catch (e) { app.toast('Could not play file: ' + e.message, true); }
};

// ---------------- save / export / import ----------------
const safeName = (s) => (s || 'preset').replace(/[\\/:*?"<>|]+/g, '_').trim().slice(0, 100) || 'preset';

app.saveMine = function (name) {
  name = (name || '').trim() || app.preset.name || 'Untitled';
  try {
    app.preset.name = name;
    const id = app.lib.saveMine(name, compactPreset(app.preset));
    app.currentId = id;
    app.baseline = clonePreset(app.preset);
    app.edited = false;
    app.lib.setCurrent(id);
    app.saveSettings();
    app.toast(`Saved "${name}"`);
  } catch (e) { app.toast(e.message, true); }
};

app.deleteMine = function () {
  const e = app.currentId && app.lib.get(app.currentId);
  if (!e || e.kind !== 'mine') { app.toast('Load one of your saved presets first', true); return; }
  app.lib.deleteMine(e.name);
  app.currentId = null;
  app.toast(`Deleted "${e.name}"`);
};

app.exportPreset = function (name) {
  name = (name || '').trim() || app.preset.name;
  const out = { galaktos: 2, version: VERSION, ...compactPreset({ ...app.preset, name }) };
  download(`${safeName(name)}.galaktos.json`, JSON.stringify(out, null, 1));
};

app.importFiles = async function (files) {
  let firstId = null, ok = 0, bad = 0;
  for (const f of files) {
    try {
      const data = JSON.parse(await f.text());
      const list = Array.isArray(data) ? data : [data];
      for (const d of list) {
        if (!d || typeof d !== 'object' || !d.params || typeof d.params !== 'object') { bad++; continue; }
        const pr = normalizePreset({ ...d, name: d.name || f.name.replace(/(\.galaktos)?\.json$/i, '') });
        const id = app.lib.addImported(pr);
        firstId = firstId || id; ok++;
      }
    } catch { bad++; }
  }
  if (ok) { app.lib.showImported(); app.loadById(firstId); app.panels.show('presets'); }
  app.toast(`Imported ${ok} preset${ok === 1 ? '' : 's'}${bad ? `, skipped ${bad}` : ''}`, ok === 0);
};

// ---------------- capture ----------------
app.snapshot = function () {
  $('out').toBlob((b) => { if (b) download(`${safeName(app.preset.name)}.png`, b); }, 'image/png');
};

// Shared image shelf (snicker02.github.io/shared/bridge.js). The button lives in the Capture panel.
app.shelf = window.SnickerShelf ? window.SnickerShelf.mount({
  app: 'Galaktos',
  button: null,
  getImage: () => new Promise((res, rej) => $('out').toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), 'image/png')),
  getMeta: () => ({ name: `${safeName(app.preset ? app.preset.name : 'galaktos')}.png` }),
}) : null;

let recorder = null;
app.toggleRecord = async function () {
  if (app.recording) {
    const r = recorder;
    app.recording = false;
    app.panels.refreshRecord();
    app.toast('Finishing video…');
    try {
      const res = await r.stop();
      if (res) {
        download(`${safeName(app.preset.name)}.${res.ext}`, res.blob);
        const mb = (res.blob.size / 1048576).toFixed(1);
        app.toast(`Saved ${res.ext.toUpperCase()} (${mb} MB)${res.dropped ? ` — ${res.dropped} frames dropped` : ''}`);
      }
    } catch (e) { app.toast('Recording failed: ' + (e.message || e), true); console.error(e); }
    recorder = null;
    return;
  }
  recorder = new Recorder($('out'), app.audio, { format: app.out.recFormat, mbps: app.out.recMbps, fps: app.out.recFps });
  try {
    const info = await recorder.start();
    app.recording = true;
    app.panels.refreshRecord();
    app.toast('Recording ' + info);
  } catch (e) {
    recorder = null;
    app.toast(e.message || String(e), true);
  }
};

// ---------------- input ----------------
function wireKeys() {
  window.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    switch (e.key.toLowerCase()) {
      case 'h': app.togglePanel(); break;
      case 'n': app.lib.step(1); break;
      case 'p': app.lib.step(-1); break;
      case 'r': app.lib.random(); break;
      case 'g': app.newRandom(); break;
      case 'm': app.mutate(0.4); break;
      case 'f': app.lib.toggleFav(); break;
      case 's': app.snapshot(); break;
      case 'c': app.renderer.clear(); break;
      case ' ': e.preventDefault(); app.audio.kick(); break;
      case '.': app.togglePause(); break;
      case ',': app.step(); break;
      default: return;
    }
  });
}

function wireDrop() {
  let depth = 0;
  window.addEventListener('dragenter', (e) => { e.preventDefault(); depth++; document.body.classList.add('dragging'); });
  window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging'); });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault(); depth = 0; document.body.classList.remove('dragging');
    const files = [...((e.dataTransfer && e.dataTransfer.files) || [])];
    const audio = files.find((f) => f.type.startsWith('audio/') || /\.(mp3|wav|ogg|flac|m4a|aac|opus)$/i.test(f.name));
    const json = files.filter((f) => /\.json$/i.test(f.name));
    if (audio) { app.useFile(audio); app.panels.show('audio'); }
    if (json.length) app.importFiles(json);
  });
}

// Canvas gestures: drag = move warp centre, pinch / wheel = zoom, two-finger drag = drift, double-tap = next preset.
function wirePointer() {
  const cv = $('out');
  const pts = new Map();
  let g = null;
  let lastTap = 0, lastTapX = 0, lastTapY = 0, moved = false;
  const setP = (k, v) => {
    const d = PARAM[k];
    v = Math.max(d.min, Math.min(d.max, v));
    app.preset.params[k] = v;
    app.panels.refreshParam(k);
    app.markEdited();
  };
  const uvOf = (x, y) => { const r = cv.getBoundingClientRect(); return [(x - r.left) / r.width, 1 - (y - r.top) / r.height]; };
  const gesture = () => {
    const a = [...pts.values()];
    if (a.length === 1) return { n: 1 };
    const [p, q] = a;
    return { n: 2, d: Math.hypot(p.x - q.x, p.y - q.y), mx: (p.x + q.x) / 2, my: (p.y + q.y) / 2, zoom: app.preset.params.zoom, dx: app.preset.params.dx, dy: app.preset.params.dy };
  };
  cv.addEventListener('pointerdown', (e) => {
    cv.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) { moved = false; const [u, v] = uvOf(e.clientX, e.clientY); g = { n: 1, sx: e.clientX, sy: e.clientY, u, v }; }
    else if (pts.size === 2) g = gesture();
  });
  cv.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!g) return;
    if (pts.size === 1 && g.n === 1) {
      if (Math.hypot(e.clientX - g.sx, e.clientY - g.sy) > 6) moved = true;
      if (moved) { const [u, v] = uvOf(e.clientX, e.clientY); setP('cx', u); setP('cy', v); }
    } else if (pts.size >= 2 && g.n === 2) {
      moved = true;
      const c = gesture();
      setP('zoom', g.zoom + (c.d / Math.max(g.d, 1) - 1) * 0.04);
      const r = cv.getBoundingClientRect();
      setP('dx', g.dx + (c.mx - g.mx) / r.width * 0.02);
      setP('dy', g.dy - (c.my - g.my) / r.height * 0.02);
    }
  });
  const end = (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (e.type === 'pointerup' && pts.size === 0 && !moved) {
      const now = performance.now();
      if (now - lastTap < 320 && Math.hypot(e.clientX - lastTapX, e.clientY - lastTapY) < 30) { lastTap = 0; app.lib.step(1); }
      else { lastTap = now; lastTapX = e.clientX; lastTapY = e.clientY; }
    }
    if (pts.size < 2) g = null; // after a pinch, ignore the remaining finger until all are lifted
  };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    setP('zoom', app.preset.params.zoom - Math.sign(e.deltaY) * 0.001);
  }, { passive: false });
}

boot();
