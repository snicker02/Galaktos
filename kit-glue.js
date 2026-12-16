/* Galaktos on snicker-kit, the shared snicker02 desktop controls (loaded from the site root). Every panel page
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
  const kit = window.SnickerKit.create({
    app: 'Galaktos', version: '3.0.1',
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
  const btn = (t, title, fn) => { const b = document.createElement('button'); b.textContent = t; b.title = title; b.onclick = fn; return kit.addTop(b); };
  btn('◀', 'Previous preset (P)', () => A.lib.step(-1));
  btn('▶', 'Next preset (N)', () => A.lib.step(1));
  btn('Mutate', 'Nudge the current preset (M)', () => A.mutate(0.4));
  $('panel').style.display = 'none';
  $('app').style.display = 'none';
  requestAnimationFrame(() => A.resize());
}
(function wait(n) { if ((window.galaktos && window.galaktos.panels) || n > 400) start(); else setTimeout(() => wait(n + 1), 25); })(0);
