/* BumuStudios PDF size tool, the page part. The chosen file goes to a worker on this device and nowhere else:
   the page's security policy allows requests to this site only, and those fetch the program files. */
(function () {
'use strict';
var $ = function (id) { return document.getElementById(id); }, T = JSON.parse($('tool-text').textContent);
var here = new URL('.', document.currentScript.src).href, ver = document.currentScript.src.split('?')[1] || '';
var LANG = document.documentElement.lang, file = null, run = 0, worker = null, waiting = {}, ids = 0, urls = [], js = null, lib = null;
var WORKER = !!(window.Worker && window.OffscreenCanvas && window.createImageBitmap);

function say(k, v) { return T[k].replace(/\{(\w+)\}/g, function (_, n) { return v[n]; }); }
function size(b) {
  var f = function (n, d) { return n.toLocaleString(LANG, { maximumFractionDigits: d }); };
  return b >= 999500 ? f(Math.ceil(b / 1e5) / 10, 1) + ' MB' : f(Math.ceil(b / 1000), 0) + ' KB';
}
function bad(code, why) { var e = new Error(code); e.code = code; if (why) e.why = why; return e; }
function el(tag, text, cls) { var x = document.createElement(tag); if (text) x.textContent = text; if (cls) x.className = cls; return x; }

/* ------------------------------------------------ the engine: a worker, or the same code in the page */
function script(src) {
  return new Promise(function (ok, no) {
    var s = document.createElement('script');
    s.src = src; s.onload = ok; s.onerror = function () { s.remove(); no(bad('load')); };
    document.head.appendChild(s);
  });
}
function engine() {
  if (WORKER) {
    if (worker) return Promise.resolve();
    worker = new Worker(here + 'pdf-core.js?' + ver);
    worker.onmessage = function (e) {
      var m = e.data, w = waiting[m.id];
      if (!w) return;
      if (m.part !== undefined) return w.part(m.part);
      delete waiting[m.id];
      if (m.ok) w.ok(m.ok); else w.no(bad(m.bad, m.why));
    };
    worker.onerror = function (e) { e.preventDefault(); stopWorker('load'); };
    return Promise.resolve();
  }
  if (!window.createImageBitmap || !window.Response) return Promise.reject(bad('old'));
  if (!lib) lib = script(here + 'pdf-lib-1.17.1.min.js').then(function () { return script(here + 'pdf-core.js?' + ver); });
  return lib.catch(function (e) { lib = null; throw e; });
}
function stopWorker(code) {
  if (worker) worker.terminate();
  worker = null;
  var w = waiting; waiting = {};
  Object.keys(w).forEach(function (k) { w[k].no(bad(code)); });
}
function ask(job, a, b, part, move) {
  return engine().then(function () {
    if (!WORKER) return window.BumuPdf[job](a, b, part).catch(function (e) { throw bad(e.code || (/memory|alloc/i.test(e.message) ? 'memory' : 'damaged'), e.stack); });
    return new Promise(function (ok, no) {
      var id = ++ids;
      waiting[id] = { ok: ok, no: no, part: part || function () {} };
      worker.postMessage({ id: id, job: job, a: a, b: b }, move || []);
    });
  });
}

/* ------------------------------------------------ pdf.js: a second pair of eyes, the preview, and page pictures */
function viewer() {
  if (!js) js = import(here + 'pdfjs-4.10.38/pdf.min.mjs').then(function (m) {
    m.GlobalWorkerOptions.workerSrc = here + 'pdfjs-4.10.38/pdf.worker.min.mjs';
    return m;
  }).catch(function () { js = null; throw bad('load'); });
  return js;
}
async function openWith(bytes) {
  var m = await viewer(), base = here + 'pdfjs-4.10.38/';
  return m.getDocument({ data: bytes, cMapUrl: base + 'cmaps/', cMapPacked: true, standardFontDataUrl: base + 'standard_fonts/', isEvalSupported: false, enableXfa: false, verbosity: 0 }).promise;
}
async function words(page) { return (await page.getTextContent()).items.map(function (i) { return i.str || ''; }).join(' '); }
/* Same number of pages, same page sizes, same text. Returns the open result and whether it has text. */
async function compare(oldBytes, newBytes, textKept) {
  var m = await viewer().catch(function () { return null; });
  if (!m) return null;
  var a = null, b, i, hasText = false;
  try { a = await openWith(oldBytes); } catch (e) { a = null; }
  if (!a) return null;
  try { b = await openWith(newBytes); } catch (e) { throw bad('check', String(e)); }
  if (a.numPages !== b.numPages) throw bad('check', 'pages');
  var every = Math.max(1, Math.ceil(a.numPages / 40));
  for (i = 1; i <= a.numPages; i++) {
    var p = await a.getPage(i), q = await b.getPage(i), u = p.getViewport({ scale: 1 }), v = q.getViewport({ scale: 1 });
    if (Math.abs(u.width - v.width) > .5 || Math.abs(u.height - v.height) > .5) throw bad('check', 'size of page ' + i);
    if (textKept && (i - 1) % every === 0) {
      var s = await words(p);
      if (s.trim()) hasText = true;
      if (s !== await words(q)) throw bad('check', 'text of page ' + i);
    }
    p.cleanup(); if (i > 1) q.cleanup();
  }
  a.destroy();
  return { doc: b, hasText: hasText };
}
async function drawPage(page, px, cv) {
  var v = page.getViewport({ scale: 1 }), z = px / v.width;
  v = page.getViewport({ scale: z });
  cv.width = Math.max(1, Math.round(v.width)); cv.height = Math.max(1, Math.round(v.height));
  var x = cv.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height);
  /* Browsers stop animation frames in a hidden tab; the work should go on there. */
  var raf = window.requestAnimationFrame;
  window.requestAnimationFrame = function (f) { return document.hidden ? setTimeout(f, 0) : raf.call(window, f); };
  try { await page.render({ canvasContext: x, viewport: v, background: '#fff' }).promise; } finally { window.requestAnimationFrame = raf; }
}

/* Every page as a picture: resolution (dpi), JPEG quality, grey. The app has the same kind of list. */
var DPI = [[220, .72], [180, .66], [150, .6], [130, .55], [115, .5], [100, .45], [85, .38], [72, .32], [72, .26, 1], [60, .22, 1], [50, .18, 1]];
async function flatten(bytes, limit, part, me) {
  await engine();
  if (WORKER && !window.BumuPdf) { await script(here + 'pdf-core.js?' + ver); }
  var doc = await openWith(bytes), n = doc.numPages, last = DPI.length - 1, live = DPI.map(function () { return true; });
  var sum = DPI.map(function () { return 900 + n * 330; }), out = [], i, s, k, cv = document.createElement('canvas');
  for (i = 0; i < n; i++) {
    if (me !== run) throw bad('stop');
    part(i / n, say('drawing', { i: i + 1, n: n }));
    var page = await doc.getPage(i + 1), v = page.getViewport({ scale: 1 }), top = live.indexOf(true), one = [];
    var full = Math.min(v.width * DPI[top][0] / 72, v.width * 3000 / Math.max(v.width, v.height));
    await drawPage(page, full, cv);
    for (s = last; s >= top; s--) {
      if (!live[s]) continue;
      var z = Math.min(1, DPI[s][0] / 72 * v.width / cv.width), w = Math.max(1, Math.round(cv.width * z)), h = Math.max(1, Math.round(cv.height * z));
      var c = window.BumuPdf.draw(cv, w, h, DPI[s][2]);
      one[s] = await window.BumuPdf.toJpeg(c, DPI[s][1]);
      window.BumuPdf.free(c);
      sum[s] += one[s].length;
      if (s !== last && sum[s] > limit) { live[s] = false; one[s] = null; for (k = 0; k < i; k++) out[k].j[s] = null; }
    }
    out.push({ w: v.width, h: v.height, j: one });
    page.cleanup();
  }
  cv.width = cv.height = 0;
  doc.destroy();
  for (s = live.indexOf(true); ; s++) {
    if (s < last && !live[s]) continue;
    var r = await ask('build', out.map(function (p) { return { w: p.w, h: p.h, jpeg: p.j[s] }; }));
    if (r.bytes.length <= limit || s >= last) return { bytes: r.bytes, gray: !!DPI[s][2], rough: DPI[s][0] < 100 };
  }
}

/* ------------------------------------------------ the form */
var form = $('form'), go = $('go'), out = $('out'), status = $('status'), bar = $('bar'), own = $('own'), stop = $('stop');
function limitKb() {
  var r = form.querySelector('input[name=kb]:checked').value;
  if (r !== 'own') return +r;
  var v = parseFloat(own.value.replace(',', '.').replace(/[^\d.]/g, ''));
  return v >= 20 && v <= 100000 ? v : 0;
}
function clear() {
  urls.forEach(function (u) { URL.revokeObjectURL(u); }); urls = [];
  out.textContent = ''; out.hidden = true; status.textContent = ''; status.className = '';
}
function busy(on) { go.disabled = on || !file; stop.hidden = bar.parentNode.hidden = !on; $('files').disabled = on; }
function part(f, text) { bar.value = f; if (text) $('bartext').textContent = text; }
function fail(e) {
  if (e.code === 'stop') { status.textContent = T.stopped; return; }
  if (e.why && /check|memory|damaged/.test(e.code)) console.warn('pdf tool:', e.code, e.why);
  status.className = 'bad';
  status.textContent = T['e_' + e.code] || T.e_damaged;
}
function choose(f) {
  clear();
  file = f || null;
  $('chosen').textContent = file ? file.name + ' · ' + size(file.size) : '';
  go.disabled = !file;
  if (file) engine().catch(function () {});
}
$('files').addEventListener('change', function () { choose(this.files[0]); });
['dragover', 'dragleave', 'drop'].forEach(function (t) { $('zone').addEventListener(t, function () { this.classList.toggle('over', t === 'dragover'); }); });
own.addEventListener('focus', function () { $('kb-own').checked = true; });
own.addEventListener('input', function () { $('kb-own').checked = true; own.removeAttribute('aria-invalid'); });
stop.addEventListener('click', function () { run++; stopWorker('stop'); busy(false); if (out.firstChild) back(); else go.focus(); status.textContent = T.stopped; });

(function () {
  var q = parseFloat(new URLSearchParams(location.search).get('kb')), r;
  if (!(q >= 20 && q <= 100000)) return;
  r = form.querySelector('input[name=kb][value="' + q + '"]');
  if (r) r.checked = true; else { own.value = q; $('kb-own').checked = true; }
})();

form.addEventListener('submit', function (ev) {
  ev.preventDefault();
  clear();
  var kb = limitKb();
  if (!file) { status.textContent = T.nofile; return; }
  if (!kb) { own.setAttribute('aria-invalid', 'true'); own.focus(); status.className = 'bad'; status.textContent = T.badkb; return; }
  if (file.size > 3e8) return fail(bad('toobig'));
  start(file, Math.floor(kb * 1000), ++run);
});

async function start(f, limit, me) {
  busy(true); part(0, T.working); status.textContent = T.working;
  try {
    var bytes = new Uint8Array(await new Response(f).arrayBuffer().catch(function () { throw bad('read'); }));
    if (f.size <= limit) {
      if (String.fromCharCode.apply(null, bytes.subarray(0, 1024)).indexOf('%PDF-') < 0) throw bad('notpdf');
      busy(false); status.textContent = say('already', { size: size(f.size), limit: size(limit) });
      return;
    }
    var copy = bytes.slice();
    var r = await ask('images', copy, limit, function (p) { if (me === run) part(p * .9); }, [copy.buffer]);
    if (me !== run) return;
    if (r.bytes.length >= f.size || (r.bytes.length > limit && r.bytes.length > f.size * .99)) { r.bytes = bytes; r.info.step = -1; r.info.touched = 0; r.info.same = true; }
    part(.92, T.checking);
    var c = await compare(bytes.slice(), r.bytes.slice(), true);
    if (me !== run) return;
    busy(false);
    show(f, limit, r, c, false);
  } catch (e) { if (me === run) { busy(false); fail(e); } }
}

function back() { out.hidden = !out.firstChild; if ($('flat')) $('flat').focus(); }
async function pictures(f, limit, was) {
  var me = ++run;
  /* The version with real text stays until the new one is ready, and comes back if there is none. */
  out.hidden = true; status.className = ''; busy(true); part(0, T.working); status.textContent = T.working; stop.focus();
  try {
    var bytes = new Uint8Array(await new Response(f).arrayBuffer().catch(function () { throw bad('read'); }));
    var r = await flatten(bytes.slice(), limit, function (p, t) { if (me === run) part(p * .9, t); }, me);
    if (me !== run) return;
    part(.95, T.checking);
    var c = await compare(bytes, r.bytes.slice(), false);
    if (me !== run) return;
    busy(false);
    if (r.bytes.length >= was) { back(); status.textContent = say('notless', { size: size(r.bytes.length), was: size(was) }); return; }
    clear();
    show(f, limit, { bytes: r.bytes, info: { raster: true, gray: r.gray, rough: r.rough } }, c, true);
  } catch (e) { if (me === run) { busy(false); back(); fail(e); } }
}

/* ------------------------------------------------ the result */
function show(f, limit, r, c, raster) {
  var n = r.bytes.length, fits = n <= limit, I = r.info, notes = [], v = { limit: size(limit), size: size(n) };
  var head = el('h2', say('result', { before: size(f.size), after: size(n) })), verdict = el('p', say(fits ? 'under' : 'over', v), 'verdict');
  head.tabIndex = -1;
  out.className = fits ? '' : 'bad';
  if (raster) notes.push(T.n_raster);
  else {
    if (!fits) notes.push(I.rest > limit ? say('w_rest', { size: size(I.rest) }) : I.leftSize > limit - I.rest ? say('w_left', { size: size(I.leftSize) }) : I.touched ? T.w_images : T.w_none);
    if (I.same) notes.push(T.w_same);
    if (I.touched) notes.push(say(I.touched === 1 ? 'n_one' : 'n_images', { n: I.touched }));
    else if (fits) notes.push(T.n_clean);
    if (c && c.hasText) notes.push(T.n_text);
    if (I.left) notes.push(say(I.left === 1 ? 'n_left1' : 'n_left', { n: I.left }));
  }
  if (I.gray) notes.push(T.n_gray);
  if (I.rough) notes.push(T.n_rough);
  if (I.signed || (raster && f.signed)) notes.push(T.n_signed);
  f.signed = I.signed || f.signed;
  if (c) notes.push(say(c.doc.numPages === 1 ? 'n_page' : 'n_pages', { n: c.doc.numPages }));
  var ul = el('ul', '', 'plain'); notes.forEach(function (t) { ul.appendChild(el('li', t)); });
  var row = el('p', '', 'row');
  out.append(head, verdict, ul);
  if (!I.same) {
    var u = URL.createObjectURL(new Blob([r.bytes], { type: 'application/pdf' })), a = el('a', fits ? T.save : say('saveover', v), 'btn main'), o = el('a', T.open, 'btn');
    urls.push(u);
    a.id = 'save'; a.href = o.href = u; a.download = f.name.replace(/\.pdf$/i, '') + '_' + Math.max(1, Math.ceil(n / 1000)) + 'KB.pdf';
    o.target = '_blank'; o.rel = 'noopener';
    row.append(a, o); out.append(row);
  }
  if (!fits && !raster) {
    var box = el('div', '', 'offer'), b = el('button', T.o_go);
    b.type = 'button'; b.id = 'flat';
    b.addEventListener('click', function () { pictures(f, limit, n); });
    box.append(el('h3', T.o_head), el('p', T.o_text), b);
    out.append(box);
  }
  out.hidden = false;
  status.textContent = '';
  if (c && !I.same) {
    var fig = el('figure'), cv = el('canvas');
    cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', T.preview);
    fig.append(cv, el('figcaption', T.preview)); fig.hidden = true;
    row.after(fig);
    c.doc.getPage(1).then(function (p) { return drawPage(p, 1000, cv); }).then(function () { fig.hidden = false; }).catch(function () {}).then(function () { c.doc.destroy(); });
  } else if (c) c.doc.destroy();
  head.focus({ preventScroll: true });
  out.scrollIntoView({ block: 'nearest' });
}
})();
