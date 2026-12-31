/* BumuStudios PDF size tool, the part that does the work. Runs in a worker; where a browser has no
   canvas in workers, the page loads the same file. It never asks the network for anything but pdf-lib. */
(function (G) {
'use strict';
var inWorker = !G.document;
if (inWorker) G.importScripts(new URL('pdf-lib-1.17.1.min.js', G.location.href).href);
var P = G.PDFLib, N = function (s) { return P.PDFName.of(s); };

/* Lightest first, like the app: longest side of a picture in pixels, JPEG quality, grey. */
var STEPS = [[2400, .82], [2100, .78], [1850, .74], [1650, .69], [1480, .64], [1320, .6], [1180, .56], [1060, .52], [950, .47], [850, .42],
  [770, .38], [700, .35], [640, .32], [640, .32, 1], [570, .29, 1], [500, .26, 1]];
var ROUGH = 8;

function err(code) { var e = new Error(code); e.code = code; return e; }
function u16(a, p) { return a[p] << 8 | a[p + 1]; }

/* ---------------------------------------------------------------- canvas */
function canvas(w, h) {
  if (!inWorker) { var c = G.document.createElement('canvas'); c.width = w; c.height = h; return c; }
  return new G.OffscreenCanvas(w, h);
}
function free(c) { if (!c) return; if (c.close) c.close(); else if (c.getContext) { c.width = 0; c.height = 0; } }
function draw(src, w, h, gray) {
  var c = canvas(w, h), x = c.getContext('2d', { willReadFrequently: !!gray });
  if (!x) throw err('memory');
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
  x.fillStyle = '#fff'; x.fillRect(0, 0, w, h);
  x.drawImage(src, 0, 0, w, h);
  if (gray) {
    var d = x.getImageData(0, 0, w, h), a = d.data;
    for (var i = 0; i < a.length; i += 4) a[i] = a[i + 1] = a[i + 2] = (a[i] * 77 + a[i + 1] * 150 + a[i + 2] * 29) >> 8;
    x.putImageData(d, 0, 0);
  }
  return c;
}
async function toJpeg(c, q) {
  var b = c.convertToBlob ? await c.convertToBlob({ type: 'image/jpeg', quality: q })
    : await new Promise(function (ok) { c.toBlob(ok, 'image/jpeg', q); });
  if (!b || b.type !== 'image/jpeg') throw err('memory');
  return bare(new Uint8Array(await b.arrayBuffer()));
}

/* JPEG header: size, number of colours, and a copy without the blocks a PDF viewer ignores but a browser obeys
   (EXIF turn, colour profile, comments). The Adobe marker stays: it says how the colours are coded. */
function jpegInfo(a) {
  if (a[0] !== 0xFF || a[1] !== 0xD8) return null;
  var p = 2, o = { adobe: -1 };
  while (p < a.length - 9) {
    if (a[p] !== 0xFF) return null;
    var m = a[p + 1];
    if (m === 0xFF) { p++; continue; }
    if (m === 0xDA) break;
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) { o.bits = a[p + 4]; o.h = u16(a, p + 5); o.w = u16(a, p + 7); o.n = a[p + 9]; }
    if (m === 0xEE && a[p + 4] === 0x41 && a[p + 5] === 0x64) o.adobe = a[p + 15];
    p += 2 + u16(a, p + 2);
  }
  return o.w && o.h ? o : null;
}
function bare(a) {
  var p = 2, out = [a.subarray(0, 2)], n = 2;
  while (p < a.length - 3) {
    if (a[p] !== 0xFF) return a;
    var m = a[p + 1];
    if (m === 0xFF) { p++; continue; }
    if (m === 0xDA) { out.push(a.subarray(p)); n += a.length - p; break; }
    var e = p + 2 + u16(a, p + 2);
    if (!((m >= 0xE1 && m <= 0xEF && m !== 0xEE) || m === 0xFE)) { out.push(a.subarray(p, e)); n += e - p; }
    p = e;
  }
  var r = new Uint8Array(n), q = 0;
  out.forEach(function (b) { r.set(b, q); q += b.length; });
  return r;
}

/* ---------------------------------------------------------------- reading streams */
async function inflate(a) {
  if (G.DecompressionStream) {
    try { return new Uint8Array(await new G.Response(new G.Blob([a]).stream().pipeThrough(new G.DecompressionStream('deflate'))).arrayBuffer()); } catch (e) { /* the forgiving decoder below */ }
  }
  return viaLib(a, 'FlateDecode', null);
}
function viaLib(a, filter, parms) {
  var d = P.PDFDict.withContext(P.PDFContext.create());
  d.set(N('Filter'), N(filter));
  if (parms) d.set(N('DecodeParms'), parms);
  return P.decodePDFRawStream(P.PDFRawStream.of(d, a)).decode();
}
function num(d, k, or) { var v = d && d.lookup(N(k)); return v instanceof P.PDFNumber ? v.asNumber() : or; }
function unpredict(a, d) {
  var pr = num(d, 'Predictor', 1);
  if (pr < 2) return a;
  var bpc = num(d, 'BitsPerComponent', 8), col = num(d, 'Colors', 1), w = num(d, 'Columns', 1);
  var bpp = Math.max(1, col * bpc >> 3), row = (w * col * bpc + 7) >> 3, x, y, i;
  if (pr === 2) {
    if (bpc !== 8) return null;
    a = a.slice();
    for (y = 0; y + row <= a.length; y += row) for (x = bpp; x < row; x++) a[y + x] += a[y + x - bpp];
    return a;
  }
  var h = Math.ceil(a.length / (row + 1)), out = new Uint8Array(h * row);
  for (y = 0; y < h; y++) {
    var s = y * (row + 1), t = a[s++], o = y * row, u = o - row, n = Math.min(row, a.length - s);
    for (x = 0; x < n; x++) {
      var L = x >= bpp ? out[o + x - bpp] : 0, U = y ? out[u + x] : 0, v = a[s + x];
      if (t === 1) v += L;
      else if (t === 2) v += U;
      else if (t === 3) v += (L + U) >> 1;
      else if (t === 4) {
        var C = y && x >= bpp ? out[u + x - bpp] : 0;
        i = L + U - C;
        var pa = Math.abs(i - L), pb = Math.abs(i - U), pc = Math.abs(i - C);
        v += pa <= pb && pa <= pc ? L : pb <= pc ? U : C;
      } else if (t) return null;
      out[o + x] = v;
    }
  }
  return out;
}
/* Takes the filters off. Ends with raw samples or, for a photo, with the JPEG itself. */
async function unpack(st) {
  var f = st.dict.lookup(N('Filter')), dp = st.dict.lookup(N('DecodeParms')), a = st.contents, i;
  var fs = !f ? [] : f instanceof P.PDFArray ? f.asArray().map(function (_, k) { return f.lookup(k); }) : [f];
  for (i = 0; i < fs.length; i++) {
    var name = fs[i].decodeText ? fs[i].decodeText() : String(fs[i]).slice(1);
    var d = dp instanceof P.PDFArray ? dp.lookup(i) : dp;
    if (!(d instanceof P.PDFDict)) d = null;
    if (name === 'DCTDecode') return i === fs.length - 1 && !(d && d.has(N('ColorTransform'))) ? { jpeg: a } : null;
    if (name === 'FlateDecode') a = unpredict(await inflate(a), d);
    else if (name === 'LZWDecode') a = unpredict(viaLib(a, name, d), d);
    else if (name === 'ASCII85Decode' || name === 'ASCIIHexDecode' || name === 'RunLengthDecode') a = viaLib(a, name, null);
    else return null;
    if (!a) return null;
  }
  return { raw: a };
}

/* ---------------------------------------------------------------- pictures */
/* What the numbers of a picture mean: 1 or 3 colours, perhaps through a palette. Others stay as they are. */
async function space(ctx, cs, depth) {
  if (cs instanceof P.PDFRef) { var r = await space(ctx, ctx.lookup(cs), depth); if (r && r.n === 3 && !r.pal && !r.keep) r.keep = cs; return r; }
  if (cs instanceof P.PDFName) {
    var s = String(cs);
    return s === '/DeviceGray' ? { n: 1 } : s === '/DeviceRGB' ? { n: 3 } : null;
  }
  if (!(cs instanceof P.PDFArray) || depth > 2) return null;
  var t = String(cs.lookup(0));
  if (t === '/CalGray') return { n: 1 };
  if (t === '/CalRGB') return { n: 3, keep: cs };
  if (t === '/ICCBased') { var n = num(cs.lookup(1).dict, 'N', 0); return n === 1 ? { n: 1 } : n === 3 ? { n: 3, keep: cs } : null; }
  if (t === '/Indexed') {
    var base = await space(ctx, cs.get(1), depth + 1), tab = cs.lookup(3), b;
    if (!base || base.pal) return null;
    if (tab instanceof P.PDFRawStream) { b = await unpack(tab); b = b && b.raw; } else b = tab.asBytes();
    if (!b) return null;
    var pal = new Uint8Array(768);
    for (var i = 0; i < 256; i++) for (var k = 0; k < 3; k++) pal[i * 3 + k] = b[base.n === 3 ? i * 3 + k : i] || 0;
    return { n: 1, pal: pal, keep: base.keep };
  }
  return null;
}
/* Raw samples to a picture, averaging f x f pixels at once, so a huge scan never stands in memory at full size. */
function paint(raw, w, h, bpc, cs, inv, f) {
  var row = (w * cs.n * bpc + 7) >> 3, W = Math.ceil(w / f), H = Math.ceil(h / f);
  if (raw.length < row * (h - 1) + 1) return null;
  var out = new Uint8ClampedArray(W * H * 4), acc = new Uint32Array(W * 4), max = (1 << Math.min(bpc, 8)) - 1, x, y, k, v, o;
  for (y = 0; y < h; y++) {
    var r = y * row;
    for (x = 0; x < w; x++) {
      o = (x / f | 0) * 4;
      if (cs.n === 3) {
        if (bpc === 8) { k = r + x * 3; acc[o] += raw[k]; acc[o + 1] += raw[k + 1]; acc[o + 2] += raw[k + 2]; }
        else { k = r + x * 6; acc[o] += raw[k]; acc[o + 1] += raw[k + 2]; acc[o + 2] += raw[k + 4]; }
      } else {
        v = bpc === 8 ? raw[r + x] : bpc === 16 ? raw[r + 2 * x] : raw[r + (x * bpc >> 3)] >> (8 - bpc - (x * bpc & 7)) & max;
        if (cs.pal) { acc[o] += cs.pal[v * 3]; acc[o + 1] += cs.pal[v * 3 + 1]; acc[o + 2] += cs.pal[v * 3 + 2]; }
        else { if (bpc < 8) v = v * 255 / max; acc[o] += v; acc[o + 1] += v; acc[o + 2] += v; }
      }
      acc[o + 3]++;
    }
    if ((y + 1) % f === 0 || y === h - 1) {
      var q = (y / f | 0) * W * 4;
      for (x = 0; x < W * 4; x += 4) {
        for (k = 0; k < 3; k++) { v = acc[x + k] / acc[x + 3]; out[q + x + k] = inv ? 255 - v : v; }
        out[q + x + 3] = 255;
      }
      acc.fill(0);
    }
  }
  var im = new G.ImageData(out, W, H);
  return G.createImageBitmap(im);
}
/* null = this picture stays exactly as it is */
async function openImage(ctx, st) {
  var d = st.dict, w = num(d, 'Width', 0), h = num(d, 'Height', 0), bpc = num(d, 'BitsPerComponent', 8);
  if (String(d.lookup(N('ImageMask'))) === 'true' || bpc < 2 || !w || !h || w * h < 4096) return null;
  if (d.lookup(N('Mask')) instanceof P.PDFArray || num(d, 'SMaskInData', 0)) return null;
  var cs = await space(ctx, d.get(N('ColorSpace')), 0);
  if (!cs) return null;
  var dec = d.lookup(N('Decode')), inv = false;
  if (dec instanceof P.PDFArray) {
    var v = dec.asArray().map(function (_, i) { return dec.lookup(i).asNumber(); });
    var plain = cs.pal ? v[0] === 0 && v[1] === (1 << bpc) - 1 : v.every(function (z, i) { return z === i % 2; });
    inv = !cs.pal && v.every(function (z, i) { return z === 1 - i % 2; });
    if (!plain && !inv) return null;
  }
  var u = await unpack(st), bmp;
  if (!u) return null;
  if (u.jpeg) {
    var j = jpegInfo(u.jpeg);
    if (!j || j.n !== cs.n || cs.pal || inv || j.bits !== 8) return null;
    bmp = await G.createImageBitmap(new G.Blob([bare(u.jpeg)], { type: 'image/jpeg' }));
  } else {
    if ([2, 4, 8, 16].indexOf(bpc) < 0 || (cs.n === 3 && bpc < 8)) return null;
    bmp = await paint(u.raw, w, h, bpc, cs, inv, Math.max(1, Math.floor(Math.max(w, h) / STEPS[0][0])));
  }
  return bmp && { bmp: bmp, w: w, h: h, cs: cs.keep || N('DeviceRGB') };
}
/* A soft mask (the transparency of a PNG) in fewer pixels, still without loss of its kind. */
async function smallMask(ctx, m, w, h) {
  if (m.bmp === undefined) {
    m.bmp = null;
    try { var o = await openImage(ctx, m.st); if (o) m.bmp = o.bmp; } catch (e) { /* stays as it is */ }
  }
  if (!m.bmp || (w >= m.w && h >= m.h)) return null;
  var c = draw(m.bmp, w, h), a = c.getContext('2d').getImageData(0, 0, w, h).data, g = new Uint8Array(w * h);
  free(c);
  for (var i = 0; i < g.length; i++) g[i] = a[i * 4];
  var s = ctx.flateStream(g, { Type: 'XObject', Subtype: 'Image', Width: w, Height: h, ColorSpace: 'DeviceGray', BitsPerComponent: 8 });
  return s.contents.length < m.st.contents.length ? s : null;
}

/* ---------------------------------------------------------------- the document */
async function load(bytes) {
  var head = '', i;
  for (i = 0; i < Math.min(bytes.length, 1024); i++) head += String.fromCharCode(bytes[i]);
  if (head.indexOf('%PDF-') < 0) throw err('notpdf');
  try {
    var doc = await P.PDFDocument.load(bytes, { updateMetadata: false, parseSpeed: inWorker ? Infinity : 200 });
    if (!doc.getPageCount()) throw err('damaged');
    return doc;
  } catch (e) {
    if (/encrypted/i.test(e.message)) throw err('locked');
    if (e instanceof RangeError && /alloc|buffer|array/i.test(e.message)) throw err('memory');
    throw err('damaged');
  }
}
function shape(doc) {
  return doc.getPages().map(function (p) {
    var m = p.getMediaBox(), c = p.getCropBox();
    return [m.x, m.y, m.width, m.height, c.x, c.y, c.width, c.height, p.getRotation().angle].map(function (v) { return Math.round(v * 100); }).join();
  });
}
function save(doc) { return doc.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false, objectsPerTick: inWorker ? Infinity : 50 }); }

/* Drops what no page can reach: old revisions, page thumbnails, editor data. Packs streams that were left unpacked. */
function tidy(doc) {
  var ctx = doc.context, seen = new Set(), todo = [], t = ctx.trailerInfo;
  doc.catalog.delete(N('Metadata')); doc.catalog.delete(N('PieceInfo'));
  doc.getPages().forEach(function (p) { p.node.delete(N('Thumb')); p.node.delete(N('PieceInfo')); p.node.delete(N('Metadata')); });
  todo.push(t.Root, t.Info, t.ID);
  while (todo.length) {
    var o = todo.pop();
    if (!o) continue;
    if (o instanceof P.PDFRef) { if (seen.has(o)) continue; seen.add(o); todo.push(ctx.lookup(o)); }
    else if (o instanceof P.PDFArray) o.asArray().forEach(function (v) { todo.push(v); });
    else if (o instanceof P.PDFDict) o.entries().forEach(function (v) { todo.push(v[1]); });
    else if (o.dict instanceof P.PDFDict) o.dict.entries().forEach(function (v) { todo.push(v[1]); });
  }
  ctx.enumerateIndirectObjects().forEach(function (v) {
    if (!seen.has(v[0])) { ctx.delete(v[0]); return; }
    var s = v[1];
    if (s instanceof P.PDFRawStream && !s.dict.has(N('Filter')) && !s.dict.has(N('F')) && s.contents.length > 300) {
      var z = ctx.flateStream(s.contents);
      if (z.contents.length < s.contents.length) {
        var d = s.dict.clone(ctx); d.set(N('Filter'), N('FlateDecode')); d.delete(N('DecodeParms'));
        ctx.assign(v[0], P.PDFRawStream.of(d, z.contents));
      }
    }
  });
}
function signed(doc) {
  try {
    var af = doc.catalog.lookup(N('AcroForm'));
    if (af instanceof P.PDFDict && (num(af, 'SigFlags', 0) & 1)) {
      return doc.context.enumerateIndirectObjects().some(function (v) { var d = v[1]; return d instanceof P.PDFDict && d.has(N('ByteRange')); });
    }
  } catch (e) { /* not a form */ }
  return false;
}

async function images(bytes, limit, say) {
  var doc = await load(bytes), before = shape(doc), ctx = doc.context, sig = signed(doc);
  tidy(doc);
  say(0.08);
  var all = [], masks = new Map(), list = [], left = 0, leftSize = 0;
  ctx.enumerateIndirectObjects().forEach(function (v) {
    var s = v[1];
    if (!(s instanceof P.PDFRawStream) || String(s.dict.lookup(N('Subtype'))) !== '/Image') return;
    all.push({ ref: v[0], st: s });
    ['SMask', 'Mask'].forEach(function (k) {
      var m = s.dict.get(N(k)), ms = m instanceof P.PDFRef && ctx.lookup(m);
      if (ms instanceof P.PDFRawStream) masks.set(m, { st: ms, w: num(ms.dict, 'Width', 0), h: num(ms.dict, 'Height', 0), matte: ms.dict.has(N('Matte')) });
    });
  });
  all.forEach(function (i) {
    if (masks.has(i.ref)) return;
    var m = i.st.dict.get(N('SMask'));
    i.mask = m instanceof P.PDFRef ? masks.get(m) : null;
    i.maskRef = i.mask ? m : null;
    i.size = i.st.contents.length;
    if (i.size < 3000 || (i.mask && i.mask.matte)) { if (i.size >= 3000) { left++; leftSize += i.size; } return; }
    list.push(i);
  });

  /* Weight of everything that is not a picture */
  var none = P.PDFRawStream.of(P.PDFDict.withContext(ctx), new Uint8Array(0)), i, s, k;
  function swap(on) { list.forEach(function (x) { ctx.assign(x.ref, on ? none : x.st); if (x.mask) ctx.assign(x.maskRef, on ? none : x.mask.st); }); }
  swap(true);
  var rest = (await save(doc)).length + 200 + list.length * 60;
  swap(false);
  var counted = new Set(), asIs = rest;
  list.forEach(function (x) {
    x.full = x.size;
    if (x.mask && !counted.has(x.mask)) { counted.add(x.mask); x.full += x.mask.st.contents.length; }
    asIs += x.full;
  });
  var info = { pages: before.length, images: list.length, rest: rest, signed: sig }, out;

  async function finish(step) {
    var touched = 0;
    list.forEach(function (x) {
      var r = step < 0 ? null : x.out[step];
      if (!r) { ctx.assign(x.ref, x.st); if (x.mask) ctx.assign(x.maskRef, x.mask.st); return; }
      touched++;
      var d = P.PDFDict.withContext(ctx);
      ['Type', 'Subtype', 'Intent', 'Interpolate', 'SMask', 'Mask', 'StructParent', 'OC'].forEach(function (n) { var v = x.st.dict.get(N(n)); if (v) d.set(N(n), v); });
      d.set(N('Width'), P.PDFNumber.of(r.w)); d.set(N('Height'), P.PDFNumber.of(r.h));
      d.set(N('ColorSpace'), r.gray ? N('DeviceRGB') : x.cs); d.set(N('BitsPerComponent'), P.PDFNumber.of(8)); d.set(N('Filter'), N('DCTDecode'));
      ctx.assign(x.ref, P.PDFRawStream.of(d, r.jpeg));
      if (r.mask) ctx.assign(x.maskRef, r.mask);
    });
    var b = await save(doc), again = shape(await load(b));
    if (again.length !== before.length || again.some(function (v, n) { return v !== before[n]; })) throw err('check');
    info.touched = touched;
    return b;
  }

  if (asIs <= limit || !list.length) {
    out = await finish(-1);
    if (out.length <= limit || !list.length) { info.step = -1; info.left = left; return { bytes: out, info: info }; }
  }

  /* One pass over the pictures, all settings at once. A setting whose sum is over the limit is dropped, so the
     work gets less page by page; the last one is always kept, to be able to say how small it gets. */
  var last = STEPS.length - 1, live = STEPS.map(function () { return true; }), sum = STEPS.map(function () { return rest; });
  for (i = 0; i < list.length; i++) {
    var x = list[i], im = null;
    x.out = [];
    try { im = await openImage(ctx, x.st); } catch (e) { im = null; }
    if (!im) { left++; leftSize += x.full; }
    else x.cs = im.cs;
    for (s = last; s >= 0; s--) {
      if (!live[s]) continue;
      var add = x.full;
      if (im) {
        var S = STEPS[s], z = Math.min(1, S[0] / Math.max(im.w, im.h)), w = Math.max(1, Math.round(im.w * z)), h = Math.max(1, Math.round(im.h * z)), c = null;
        try {
          c = draw(im.bmp, w, h, S[2]);
          var jpg = await toJpeg(c, S[1]), mk = x.mask ? await smallMask(ctx, x.mask, w, h) : null;
          var cost = jpg.length + (x.mask ? (mk || x.mask.st).contents.length : 0), old = x.size + (x.mask ? x.mask.st.contents.length : 0);
          if (cost < old * .9) { x.out[s] = { jpeg: jpg, w: w, h: h, gray: S[2], mask: mk }; add = Math.min(add, cost); }
        } catch (e) { if (e.code === 'memory' && s === last) { /* too little memory for this one: it stays */ } }
        free(c);
      }
      sum[s] += add;
      if (s !== last && sum[s] > limit) { live[s] = false; for (k = 0; k <= i; k++) list[k].out[s] = null; }
    }
    if (im) free(im.bmp);
    if (x.mask && x.mask.bmp && !list.slice(i + 1).some(function (y) { return y.mask === x.mask; })) { free(x.mask.bmp); x.mask.bmp = null; }
    say(.1 + .8 * (i + 1) / list.length);
    if (!inWorker) await new Promise(function (ok) { setTimeout(ok, 0); });
  }
  info.left = left; info.leftSize = leftSize;
  s = live.indexOf(true);
  for (;; s++) {
    if (s < last && !live[s]) continue;
    out = await finish(s);
    if (out.length <= limit || s >= last) break;
  }
  info.step = s; info.rough = s >= ROUGH && info.touched > 0; info.gray = !!STEPS[s][2] && info.touched > 0;
  return { bytes: out, info: info };
}

/* Pages that the page script has drawn, as JPEGs, put into a new document. */
async function build(pages) {
  var doc = await P.PDFDocument.create({ updateMetadata: false }), i;
  for (i = 0; i < pages.length; i++) {
    var p = pages[i], im = await doc.embedJpg(p.jpeg), pg = doc.addPage([p.w, p.h]);
    pg.drawImage(im, { x: 0, y: 0, width: p.w, height: p.h });
  }
  var b = await save(doc), again = await load(b);
  if (again.getPageCount() !== pages.length || again.getPages().some(function (q, n) { var z = q.getSize(); return Math.abs(z.width - pages[n].w) > .1 || Math.abs(z.height - pages[n].h) > .1; })) throw err('check');
  return { bytes: b };
}

var api = { images: images, build: build, draw: draw, toJpeg: toJpeg, free: free };
if (inWorker) {
  G.onmessage = function (e) {
    var m = e.data, say = function (f) { G.postMessage({ id: m.id, part: f }); };
    api[m.job](m.a, m.b, say).then(function (r) { G.postMessage({ id: m.id, ok: r }, [r.bytes.buffer]); },
      function (x) { G.postMessage({ id: m.id, bad: x.code || (/memory|alloc/i.test(x.message) ? 'memory' : 'damaged'), why: String(x && x.stack || x) }); });
  };
} else G.BumuPdf = api;
})(self);
