#!/usr/bin/env python3
"""Pictures for the preset gallery: python3 tools/thumbs.py [--all] [file ...]

Opens Galaktos in headless Chrome, runs every factory preset for a few seconds with the built-in beat and saves
thumbs/<preset>.jpg (240 x 150). Makes only the missing ones; --all redoes them. Needs: pip install playwright pillow,
and Google Chrome (set CHROME to its path). Run it after adding a preset.
"""
import base64, functools, http.server, io, os, sys, threading, time
from playwright.sync_api import sync_playwright
from PIL import Image
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); out = os.path.join(root, 'thumbs'); os.makedirs(out, exist_ok=True)
only = [a for a in sys.argv[1:] if a != '--all']
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=root)); threading.Thread(target=srv.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{srv.server_port}/'
SHOT = """async (id) => { const { look } = await import('/ui/simple.js'), a = galaktos, s = a.makeSim(a.lib.get(id).preset, 480, 300), c = document.createElement('canvas'); let best = null;
  for (let i = 1; i <= 400; i++) { a.time += 1 / 60; a.audio.update(1 / 60); a.mod.update(1 / 60, a.audio.levels, s.pr.params); a.stepSim(s, 1 / 60);
    if (i < 200 || i % 13) continue;                                     // the fullest of the last few seconds
    a.drawSim(s, c); const l = look(c), v = Math.min(l.off, 0.5) + Math.min(l.mean, 0.35) - l.hot; if (!best || v > best.v) best = { v, u: c.toDataURL('image/png') }; }
  a.freeSim(s); return best.u.split(',')[1]; }"""
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    g = b.new_page(viewport={'width': 320, 'height': 240}); g.set_default_timeout(300000)
    g.route('**/*', lambda r: r.continue_() if r.request.url.startswith((url, 'blob:', 'data:')) else r.abort())
    g.add_init_script("window.requestAnimationFrame = (f) => f.name === 'loop' ? 0 : setTimeout(() => f(performance.now()), 16)")   # no live drawing meanwhile
    g.goto(url); g.wait_for_function('window.galaktos && galaktos.grid')
    for id, file in g.evaluate('galaktos.lib.factoryIds.map((i) => [i, galaktos.fileOf(galaktos.lib.get(i).name)])'):
        to = f'{out}/{file}.jpg'
        if (only and file not in only) or (os.path.exists(to) and not only and '--all' not in sys.argv): continue
        t = time.time(); im = Image.open(io.BytesIO(base64.b64decode(g.evaluate(SHOT, id)))).convert('RGB').resize((240, 150), Image.LANCZOS)
        im.save(to, quality=82, optimize=True, progressive=True); print(file, f'{time.time() - t:.1f}s', flush=True)
    b.close()
