/* Galaktos on snicker-kit, the snicker02 desktop controls (kit/: Galaktos's own copy, with the Simple / My setup /
   Full setups). Every panel page
   (Presets, Motion, Feedback, … Output) becomes a kit section: a floating palette on desktop, a tab on phones. The
   kit turns sliders, toggles and lists into compact fields; ∿ (modulation) sits inside each field and opens the
   route row under it. MIT License, Copyright (c) 2026 Brad Stefanov (snicker02) */
const $ = (id) => document.getElementById(id);
// shared by the kit glue files: fit a rendered canvas to the size picked in the kit's Export panel and save it
function skFit(src, w, h, smooth) {
  if (src.width === w && src.height === h) return src;
  let cur = src, cw = src.width, ch = src.height;
  if (smooth !== false) {
    while (cw / 2 >= w && ch / 2 >= h) {
      const t = document.createElement('canvas'); t.width = Math.round(cw / 2); t.height = Math.round(ch / 2);
      const g = t.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cur, 0, 0, t.width, t.height);
      cur = t; cw = t.width; ch = t.height;
    }
  }
  const out = document.createElement('canvas'); out.width = w; out.height = h;
  const g = out.getContext('2d'); g.imageSmoothingEnabled = smooth !== false; g.imageSmoothingQuality = 'high';
  g.drawImage(cur, 0, 0, w, h);
  return out;
}
function skSave(canvas, o, base) {
  return new Promise((res, rej) => canvas.toBlob((b) => {
    if (!b) { rej(new Error('encode failed')); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = base + '.' + o.ext;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); res();
  }, o.mime, o.quality));
}

// Name what's on the pages for the setups: a parameter by its own key, other fields by page and label, each row of
// buttons, the preset list, the level meters and the routes as items; notes go with the item before them.
const CTRL = 'input[type=range], input[type=checkbox], select';
const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const words = (t) => t.replace(/[^\p{L}\p{N}\s.()/&-]/gu, '').replace(/\s+/g, ' ').trim();
function nameItems(page) {
  const P = page.dataset.page;
  page.querySelectorAll('.libbox').forEach((n) => { n.dataset.item = 'lib'; n.dataset.itemLabel = 'Preset list'; });
  page.querySelectorAll('#routes').forEach((n) => { n.dataset.item = 'routes'; n.dataset.itemLabel = 'Active routes'; });
  page.querySelectorAll('.sec').forEach((sec) => {
    const title = words(sec.querySelector('summary').textContent.replace(/ — off$/, '')); let last = '';
    for (const n of sec.querySelector('.sec-body').children) {
      if (n.closest('[data-item]') && !n.dataset.item) return;
      if (n.classList.contains('sk-cell')) { last = 'x'; continue; }
      if (n.dataset.item) { last = n.dataset.item; continue; }
      const c = n.matches('.prow, .row') && [...n.querySelectorAll(CTRL)].find((x) => !x.closest('.modrow'));
      if (c) { if (!c.dataset.lv) { c.dataset.lv = n.dataset.key ? 'p.' + n.dataset.key : P + '.' + slug(c.dataset.label || ''); c.dataset.tip = title; } last = c.dataset.lv; continue; }
      if (n.matches('.meters')) { n.dataset.item = P + '.meters'; n.dataset.itemLabel = 'Level meters'; last = n.dataset.item; continue; }
      const bs = n.matches('.bar') ? [...n.querySelectorAll('button')] : [];
      if (bs.length) { n.dataset.item = last = 'b.' + P + '.' + (n.matches('.irisrow') ? 'iris' : slug(bs[0].title || bs[0].textContent).slice(0, 24)); n.dataset.itemLabel = n.matches('.irisrow') ? 'Iris gradients' : bs.map((b) => words(b.textContent)).filter(Boolean).slice(0, 4).join(', '); n.dataset.tip = title; continue; }
      if (last && !n.dataset.with && !n.matches('.row, .prow')) n.dataset.with = last;
    }
  });
}

function start() {
  if (!window.SnickerKit) return;   // no kit: the original panel stays
  const A = window.galaktos;
  $('stage').append($('warn'));
  $('stageBtns').hidden = true;
  const ICONS = { presets: 'preset', motion: 'warp', feedback: 'layers', wave: 'curve', shape: 'shape', sparks: 'sparkle', geom: 'shape',
    fields: 'detail', fractal: 'sparkle', color: 'color', mod: 'anim', audio: 'anim', output: 'render' };
  const sections = [...document.querySelectorAll('#tabbar button')].map((b) => {
    const page = document.querySelector('#pages > .page[data-page="' + b.dataset.tab + '"]');
    page.classList.add('tabon');
    return { id: 'gk-' + b.dataset.tab, title: b.textContent, icon: ICONS[b.dataset.tab] || 'dot', el: page };
  });
  const outPage = sections[sections.length - 1].el; outPage.append($('credit'));
  // named now, and again whenever a preset rebuilds the pages (before the kit turns the new fields into its own)
  sections.forEach((s) => { nameItems(s.el); new MutationObserver(() => nameItems(s.el)).observe(s.el, { childList: true, subtree: true }); });
  const B = A.simple.btn, on = 'On the picture', tops = {};
  const btn = (id, t, title, fn) => { const b = document.createElement('button'); b.textContent = t; b.title = title; b.onclick = fn; tops[id] = b; };
  btn('prev', '◀', 'Previous preset (P)', () => A.lib.step(-1));
  btn('next', '▶', 'Next preset (N)', () => A.lib.step(1));
  btn('mutate', 'Mutate', 'Nudge the current preset (M)', () => A.mutate(0.4));
  const levels = {
    simple: ['top.undo', 'top.export', 'bar.presets', 'bar.more', 'bar.evolve', 'bar.surprise', 'bar.sound', 'bar.pause'],
    labels: { export: 'Save' },
    save: (kit) => { A.snapshot(); kit.toast('Saved ' + $('out').width + ' × ' + $('out').height); },
    items: [
      { id: 'bar.presets', label: 'Presets', group: on, tip: 'Every preset as a picture', els: [B.presets] },
      { id: 'bar.more', label: 'More like this', group: on, tip: 'Eight variations to pick from', els: [B.more] },
      { id: 'bar.evolve', label: 'Evolve', group: on, tip: 'Change it a little', els: [B.evolve] },
      { id: 'bar.surprise', label: 'Surprise me', group: on, tip: 'A brand-new random look', els: [B.surprise] },
      { id: 'bar.sound', label: 'Sound', group: on, tip: 'Built-in beat, microphone or a song', els: [B.sound, A.simple.strip] },
      { id: 'bar.pause', label: 'Pause', group: on, tip: 'Stop or start the motion', els: [B.pause] },
      { id: 'top.prev', label: 'Previous preset', group: 'Top bar', els: [tops.prev] },
      { id: 'top.next', label: 'Next preset', group: 'Top bar', els: [tops.next] },
      { id: 'top.mutate', label: 'Mutate', group: 'Top bar', tip: 'Nudge the current preset', els: [tops.mutate] }
    ],
    note: false,   // every preset sets dozens of values: "hidden in use" would always be on
    onChange: () => requestAnimationFrame(() => A.resize())
  };
  const kit = window.SnickerKit.create({
    app: 'Galaktos', version: '3.1.0', levels, history: { ...A.history },
    viewer: $('stage'),
    sections,
    presets: false,
    accessory: '.modbtn',
    actions: {
      random: () => A.lib.random(),
      reset: () => A.revert(),
      shelf: A.shelf ? () => A.shelf.toggle() : null
    },
    export: {
      formats: ['png', 'jpg', 'webp'], maxSize: 8192,
      source: () => ({ w: $('out').width, h: $('out').height }),
      run: async (o) => {
        try { await skSave(skFit($('out'), o.w, o.h, true), o, 'galaktos'); kit.toast('Saved ' + o.w + ' × ' + o.h); }
        catch (e) { kit.toast('Export failed: ' + e.message); }
      }
    },
    keys: [['N / P', 'Next / previous preset'], ['R', 'Random preset'], ['G', 'New random'], ['M', 'Mutate'], ['F', 'Favourite'], ['Space', 'Kick'],
      ['.', 'Pause'], [',', 'Step'], ['C', 'Clear'], ['S', 'Snapshot'], ['Drag', 'Move centre'], ['Wheel / pinch', 'Zoom'], ['Double-click', 'Next preset']],
    about: 'Audio-reactive feedback visualizer with its own presets. Random picks a library preset; Reset reverts edits to the loaded preset. ∿ in a field routes audio, beat or an LFO to it. Export saves the current frame (larger sizes are scaled up; set Resolution in Output for more detail). ⚠ Flashing lights. Created with help from Claude AI.'
  });
  window.__kit = kit;
  Object.values(tops).forEach((b) => kit.addTop(b));
  kit.syncHistory();
  $('panel').style.display = 'none';
  $('app').style.display = 'none';
  requestAnimationFrame(() => A.resize());
}
(function wait(n) { if ((window.galaktos && window.galaktos.panels) || n > 400) start(); else setTimeout(() => wait(n + 1), 25); })(0);
