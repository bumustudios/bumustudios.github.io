/* BumuStudios image tools. Everything runs in this page: no request is made with your files.
   core() is used twice: inside a worker (built from this very text) and, as the fallback, in the page. */
(function () {
'use strict';

function core(G) {
  var C = {};
  function err(code, info) { var e = new Error(code); e.code = code; e.info = info; return e; }
  function u16(a, p) { return a[p] << 8 | a[p + 1]; }
  function ascii(a, p, n) { var s = ''; for (var i = 0; i < n && p + i < a.length; i++) s += String.fromCharCode(a[p + i]); return s; }

  C.sniff = function (a) {
    if (a[0] === 0xFF && a[1] === 0xD8 && a[2] === 0xFF) return 'jpeg';
    if (ascii(a, 1, 3) === 'PNG') return 'png';
    if (ascii(a, 0, 4) === 'RIFF' && ascii(a, 8, 4) === 'WEBP') return 'webp';
    if (ascii(a, 0, 3) === 'GIF') return 'gif';
    if (ascii(a, 4, 4) === 'ftyp') {
      var b = ascii(a, 8, Math.min(32, u16(a, 2)) - 8);
      if (/avi[fs]/.test(b)) return 'avif';
      if (/hei|hev|mif1|msf1/.test(b)) return 'heic';
    }
    return 'other';
  };

  /* JPEG as a list of segments. The coded picture data is found, never touched. */
  C.jpeg = function (a) {
    var segs = [], p = 2, n = a.length, w = 0, h = 0, end = n, m, len, q;
    while (p < n - 1) {
      if (a[p] !== 0xFF) { p++; continue; }
      while (p < n - 1 && a[p + 1] === 0xFF) p++;
      m = a[p + 1];
      if (m === 0xD9) { end = p + 2; break; }
      if (m === 0 || m === 1 || (m >= 0xD0 && m <= 0xD8)) { p += 2; continue; }
      len = u16(a, p + 2);
      if (len < 2 || p + 2 + len > n) break;
      if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) { h = u16(a, p + 5); w = u16(a, p + 7); }
      q = p + 2 + len;
      if (m === 0xDA) {
        for (;;) {
          q = a.indexOf(0xFF, q);
          if (q < 0 || q >= n - 1) { q = n; break; }
          if (a[q + 1] === 0 || (a[q + 1] >= 0xD0 && a[q + 1] <= 0xD7)) { q += 2; continue; }
          if (a[q + 1] === 0xFF) { q++; continue; }
          break;
        }
      }
      segs.push({ m: m, s: p, e: q });
      p = q;
    }
    return { segs: segs, w: w, h: h, end: end };
  };

  var EXIF = 'Exif\0', XMP = 'http://ns.adobe.com/xap/1.0/';

  C.readExif = function (a, s, e) {
    var o = {}, v = new DataView(a.buffer, a.byteOffset + s, e - s), le = v.getUint16(0) === 0x4949;
    function ifd(p, names, out) {
      var n = v.getUint16(p, le), i, t, ty, c, at, x, size, arr;
      for (i = 0; i < n; i++) {
        at = p + 2 + i * 12;
        if (at + 12 > v.byteLength) return 0;
        t = names[v.getUint16(at, le)];
        if (!t) continue;
        ty = v.getUint16(at + 2, le); c = v.getUint32(at + 4, le);
        size = ({ 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 })[ty] || 1;
        if (c > 4096) c = 4096;
        x = size * c > 4 ? v.getUint32(at + 8, le) : at + 8;
        if (x + size * c > v.byteLength) continue;
        if (ty === 2) { out[t] = ascii(a, s + x, c).split('\0')[0].trim(); try { out[t] = decodeURIComponent(escape(out[t])); } catch (_) {} continue; }
        arr = [];
        for (var k = 0; k < c && k < 8; k++) {
          arr.push(ty === 3 ? v.getUint16(x + 2 * k, le) : ty === 4 ? v.getUint32(x + 4 * k, le) :
            ty === 5 ? v.getUint32(x + 8 * k, le) / v.getUint32(x + 8 * k + 4, le) : v.getUint8(x + k));
        }
        out[t] = arr;
      }
      return p + 2 + n * 12 + 4 <= v.byteLength ? v.getUint32(p + 2 + n * 12, le) : 0;
    }
    try {
      var d = {}, g = {};
      var next = ifd(v.getUint32(4, le), { 0x10F: 'make', 0x110: 'model', 0x112: 'orient', 0x131: 'software', 0x132: 'date', 0x13B: 'artist', 0x8298: 'copyright', 0x8769: 'exif', 0x8825: 'gps' }, d);
      ['make', 'model', 'software', 'date', 'artist', 'copyright'].forEach(function (k) { if (typeof d[k] === 'string' && d[k]) o[k] = d[k]; });
      if (d.orient) o.orient = d.orient[0];
      o.thumb = !!next;
      if (d.exif) try {
        var x = {};
        ifd(d.exif[0], { 0x9003: 'taken', 0x927C: 'maker', 0xA430: 'owner', 0xA431: 'serial', 0xA434: 'lens', 0xA435: 'lensSerial' }, x);
        ['taken', 'owner', 'serial', 'lens', 'lensSerial'].forEach(function (k) { if (typeof x[k] === 'string' && x[k]) o[k] = x[k]; });
        o.maker = !!x.maker;
      } catch (_) {}
      if (d.gps) {
        ifd(d.gps[0], { 1: 'latR', 2: 'lat', 3: 'lonR', 4: 'lon', 5: 'altR', 6: 'alt', 0x1D: 'day' }, g);
        var deg = function (r) { return r[0] + (r[1] || 0) / 60 + (r[2] || 0) / 3600; };
        if (g.lat && g.lon) {
          var la = deg(g.lat) * (g.latR === 'S' ? -1 : 1), lo = deg(g.lon) * (g.lonR === 'W' ? -1 : 1);
          if (isFinite(la) && isFinite(lo)) { o.lat = la; o.lon = lo; }
        }
        if (g.alt && isFinite(g.alt[0])) o.alt = g.alt[0] * (g.altR && g.altR[0] === 1 ? -1 : 1);
      }
    } catch (_) {}
    return o;
  };

  C.meta = function (a, j) {
    var o = { blocks: [], orient: 1 }, i, s, t, p;
    for (i = 0; i < j.segs.length; i++) {
      s = j.segs[i]; p = s.s + 4;
      if (s.m === 0xE1 && ascii(a, p, 5) === EXIF) {
        if (o.blocks.indexOf('EXIF') < 0) { o.blocks.push('EXIF'); t = C.readExif(a, p + 6, s.e); for (var k in t) o[k] = t[k]; }
      } else if (s.m === 0xE1) {
        t = ascii(a, p, s.e - p);
        if (o.blocks.indexOf('XMP') < 0) o.blocks.push('XMP');
        var la = /GPSLatitude(?:>|=")([^<"]+)/.exec(t), lo = /GPSLongitude(?:>|=")([^<"]+)/.exec(t);
        if (la && lo) o.xmpGps = la[1] + ' ' + lo[1];
      } else if (s.m === 0xED) { if (o.blocks.indexOf('IPTC') < 0) o.blocks.push('IPTC'); }
      else if (s.m === 0xFE) { if (o.blocks.indexOf('COM') < 0) o.blocks.push('COM'); }
    }
    if (!(o.orient >= 1 && o.orient <= 8)) o.orient = 1;
    o.tail = a.length - j.end > 16 ? a.length - j.end : 0;
    return o;
  };

  /* Copy of a JPEG without its data blocks. Kept: what a decoder needs (JFIF, colour profile, Adobe colour marker). */
  C.strip = function (a, j, orient) {
    var out = [a.subarray(0, 2)], i, s, p, m, small = null;
    if (orient > 1) small = new Uint8Array([0xFF, 0xE1, 0, 34, 69, 120, 105, 102, 0, 0, 0x4D, 0x4D, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, orient, 0, 0, 0, 0, 0, 0]);
    var body = [], jfif = null;
    for (i = 0; i < j.segs.length; i++) {
      s = j.segs[i]; m = s.m; p = s.s + 4;
      if (m === 0xE0) { if (!jfif && ascii(a, p, 5) === 'JFIF\0') jfif = a.subarray(s.s, s.e); continue; }
      if (m === 0xFE) continue;
      if (m >= 0xE1 && m <= 0xEF && !(m === 0xE2 && ascii(a, p, 11) === 'ICC_PROFILE') && !(m === 0xEE && ascii(a, p, 5) === 'Adobe')) continue;
      body.push(a.subarray(s.s, s.e));
    }
    if (jfif) out.push(jfif);
    if (small) out.push(small);
    out = out.concat(body);
    var last = j.segs.length ? j.segs[j.segs.length - 1].e : 2;
    out.push(a.subarray(last, Math.max(last, j.end)));
    return out;
  };

  /* ---- decoding and drawing ---- */
  C.canvas = function (w, h) {
    var c;
    if (G.document) { c = G.document.createElement('canvas'); c.width = w; c.height = h; } else c = new G.OffscreenCanvas(w, h);
    return c;
  };
  function ctx(c) {
    var x = c.getContext('2d');
    if (!x) throw err('memory');
    x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
    return x;
  }
  function drop(c) { if (c.close) c.close(); else if (c.getContext) { c.width = 0; c.height = 0; } else if (c.src) G.URL.revokeObjectURL(c.src); }
  function viaImg(blob) {
    return new Promise(function (ok, no) {
      if (!G.document) return no(err('decode'));
      var im = new G.Image();
      im.onload = function () { ok({ im: im, w: im.naturalWidth, h: im.naturalHeight }); };
      im.onerror = function () { G.URL.revokeObjectURL(im.src); no(err('decode')); };
      im.src = G.URL.createObjectURL(blob);
    });
  }
  function bitmap(blob) {
    if (!G.createImageBitmap) return viaImg(blob);
    return G.createImageBitmap(blob).then(function (b) { return { im: b, w: b.width, h: b.height }; }, function () { return viaImg(blob); });
  }
  C.read = function (file) {
    return new G.Response(file).arrayBuffer().then(function (b) { return new Uint8Array(b); }, function () { throw err('read'); });
  };
  /* The turn stored in a JPEG is taken out before decoding and applied by us, so every browser gives the same result. */
  C.open = function (file, a) {
    var type = C.sniff(a), blob = file, orient = 1, j;
    if (type === 'jpeg') { j = C.jpeg(a); orient = C.meta(a, j).orient; blob = new G.Blob(C.strip(a, j, 1), { type: 'image/jpeg' }); }
    return bitmap(blob).then(function (b) {
      if (!b.w || !b.h) throw err('decode');
      var t = orient > 4;
      return { im: b.im, rw: b.w, rh: b.h, o: orient, w: t ? b.h : b.w, h: t ? b.w : b.h, type: type };
    }, function () { throw err(type === 'heic' || type === 'avif' ? type : 'decode'); });
  };
  function matrix(o, w, h) {
    return [[1, 0, 0, 1, 0, 0], [-1, 0, 0, 1, w, 0], [-1, 0, 0, -1, w, h], [1, 0, 0, -1, 0, h],
      [0, 1, 1, 0, 0, 0], [0, 1, -1, 0, h, 0], [0, -1, -1, 0, h, w], [0, -1, 1, 0, 0, w]][o - 1];
  }
  /* Part r of the upright picture (fractions 0..1) into box d of a cw x ch canvas. Big reductions go in halves. */
  C.render = function (s, cw, ch, r, d) {
    r = r || { x: 0, y: 0, w: 1, h: 1 }; d = d || { x: 0, y: 0, w: cw, h: ch };
    var im = s.im, w = s.rw, h = s.rh, t = s.o > 4, own = false;
    var nw = (t ? d.h / r.h : d.w / r.w), nh = (t ? d.w / r.w : d.h / r.h);
    while (w >= nw * 2 && h >= nh * 2 && w > 1 && h > 1) {
      var hw = Math.ceil(w / 2), hh = Math.ceil(h / 2), c2 = C.canvas(hw, hh);
      ctx(c2).drawImage(im, 0, 0, hw, hh);
      if (own) drop(im);
      im = c2; w = hw; h = hh; own = true;
    }
    var c = C.canvas(cw, ch), x = ctx(c), ow = t ? h : w, oh = t ? w : h, m = matrix(s.o, w, h);
    x.save();
    x.beginPath(); x.rect(d.x, d.y, d.w, d.h); x.clip();
    var sx = d.w / (r.w * ow), sy = d.h / (r.h * oh);
    x.setTransform(sx, 0, 0, sy, d.x - r.x * ow * sx, d.y - r.y * oh * sy);
    x.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
    x.drawImage(im, 0, 0, w, h);
    x.restore();
    if (own) drop(im);
    return c;
  };
  C.hasAlpha = function (c, b) {
    b = b || { x: 0, y: 0, w: c.width, h: c.height };
    var t = C.canvas(b.w, Math.min(256, b.h)), x = t.getContext('2d', { willReadFrequently: true }), y, i, d, n;
    for (y = 0; y < b.h; y += 256) {
      n = Math.min(256, b.h - y);
      x.clearRect(0, 0, b.w, 256); x.drawImage(c, b.x, b.y + y, b.w, n, 0, 0, b.w, n);
      d = x.getImageData(0, 0, b.w, n).data;
      for (i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
    }
    return false;
  };
  function white(c) {
    var x = ctx(c); x.globalCompositeOperation = 'destination-over'; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.globalCompositeOperation = 'source-over';
  }
  C.encode = function (c, type, q) {
    var p = c.convertToBlob ? c.convertToBlob({ type: type, quality: q }) :
      new Promise(function (ok) { c.toBlob(ok, type, q); });
    return p.then(function (b) { if (!b || b.type !== type || !b.size) throw err('memory'); return b; }, function () { throw err('memory'); });
  };
  /* Highest quality between lo and hi whose file is at or under limit; null when even lo is too large. */
  C.search = function (c, limit, lo, hi) {
    var best = null, least = 0;
    return C.encode(c, 'image/jpeg', hi).then(function (b) {
      if (b.size <= limit) return { blob: b, q: hi };
      return C.encode(c, 'image/jpeg', lo).then(function (b2) {
        least = b2.size;
        if (b2.size > limit) return { blob: null, least: least };
        best = { blob: b2, q: lo };
        var a = lo, z = hi, n = 0;
        function step() {
          if (n++ >= 6) return best;
          var m = (a + z) / 2;
          return C.encode(c, 'image/jpeg', m).then(function (b3) {
            if (b3.size <= limit) { best = { blob: b3, q: m }; a = m; } else z = m;
            return step();
          });
        }
        return step();
      });
    });
  };

  /* JPEG quality first, then fewer pixels. */
  C.toKb = function (file, o) {
    return C.read(file).then(function (a) {
      var type = C.sniff(a);
      return C.open(file, a).then(function (s) {
        var info = { w0: s.w, h0: s.h, before: file.size };
        if (type === 'jpeg' && file.size <= o.limit) {
          drop(s.im); info.w = s.w; info.h = s.h; info.same = true;
          return { blob: null, info: info };
        }
        var k = Math.min(1, Math.sqrt(o.area / (s.w * s.h))), tries = 0;
        function go() {
          var w = Math.max(1, Math.round(s.w * k)), h = Math.max(1, Math.round(s.h * k)), c = C.render(s, w, h);
          if (type !== 'jpeg' && info.alpha === undefined) info.alpha = C.hasAlpha(c);
          white(c);
          return C.search(c, o.limit, 0.55, 0.95).then(function (r) {
            drop(c);
            if (r.blob) { info.w = w; info.h = h; info.q = r.q; return { blob: r.blob, info: info }; }
            var f = Math.min(0.92, Math.sqrt(o.limit / r.least) * 0.98);
            if (++tries > 14 || Math.max(w, h) * f < 48) throw err('impossible', { least: r.least, w: w, h: h });
            k *= f;
            return go();
          });
        }
        return go().then(function (r) { drop(s.im); return r; }, function (e) { drop(s.im); throw e; });
      });
    });
  };

  /* Target box for a picture w x h. o: w, h (pixels or 0), pct, shape fit|crop|pad, pos 0..1 */
  C.plan = function (w, h, o) {
    var W, H, k, r = { x: 0, y: 0, w: 1, h: 1 }, d;
    if (o.pct) { W = w * o.pct / 100; H = h * o.pct / 100; }
    else if (!o.w || !o.h || o.shape === 'fit') {
      k = Math.min(o.w ? o.w / w : Infinity, o.h ? o.h / h : Infinity); W = w * k; H = h * k;
    } else { W = o.w; H = o.h; }
    W = Math.max(1, Math.round(W)); H = Math.max(1, Math.round(H));
    d = { x: 0, y: 0, w: W, h: H };
    var exact = !o.pct && o.w && o.h;
    if (exact && o.shape === 'crop') {
      if (w / h > W / H) { r.w = (W / H) / (w / h); r.x = (1 - r.w) * o.pos; } else { r.h = (w / h) / (W / H); r.y = (1 - r.h) * o.pos; }
    } else if (exact && o.shape === 'pad') {
      k = Math.min(W / w, H / h); d.w = Math.max(1, Math.round(w * k)); d.h = Math.max(1, Math.round(h * k));
      d.x = Math.round((W - d.w) * 0.5); d.y = Math.round((H - d.h) * 0.5);
    }
    return { W: W, H: H, r: r, d: d, up: d.w / r.w > w * 1.01 };
  };

  C.crc = function (a, c) {
    if (!C.tab) { C.tab = new Uint32Array(256); for (var n = 0; n < 256; n++) { var v = n; for (var k = 0; k < 8; k++) v = v & 1 ? 0xEDB88320 ^ (v >>> 1) : v >>> 1; C.tab[n] = v; } }
    c = ~(c || 0);
    for (var i = 0; i < a.length; i++) c = C.tab[(c ^ a[i]) & 255] ^ (c >>> 8);
    return ~c >>> 0;
  };
  /* Write the print resolution into the new file. */
  C.setDpi = function (blob, dpi) {
    return C.read(blob).then(function (a) {
      if (C.sniff(a) === 'png') {
        var ppm = Math.round(dpi / 0.0254), c = new Uint8Array(21), v = new DataView(c.buffer);
        v.setUint32(0, 9); c.set([112, 72, 89, 115], 4); v.setUint32(8, ppm); v.setUint32(12, ppm); c[16] = 1;
        v.setUint32(17, C.crc(c.subarray(4, 17)));
        return new G.Blob([a.subarray(0, 33), c, a.subarray(33)], { type: 'image/png' });
      }
      var D = [1, dpi >> 8, dpi & 255, dpi >> 8, dpi & 255];
      if (a[3] === 0xE0 && ascii(a, 6, 4) === 'JFIF') { a.set(D, 13); return new G.Blob([a], { type: 'image/jpeg' }); }
      var j = new Uint8Array([0xFF, 0xE0, 0, 16, 74, 70, 73, 70, 0, 1, 1].concat(D, [0, 0]));
      return new G.Blob([a.subarray(0, 2), j, a.subarray(2)], { type: 'image/jpeg' });
    });
  };

  C.resize = function (file, o) {
    return C.read(file).then(function (a) {
      return C.open(file, a).then(function (s) {
        var p = C.plan(s.w, s.h, o), info = { w0: s.w, h0: s.h, before: file.size, w: p.W, h: p.H, up: p.up };
        if (p.W * p.H > o.area || p.W > 16000 || p.H > 16000) { drop(s.im); throw err('toobig', { w: p.W, h: p.H }); }
        var c = C.render(s, p.W, p.H, p.r, p.d), png = o.type === 'image/png', job;
        drop(s.im);
        if (!png) { if (s.type !== 'jpeg') info.alpha = C.hasAlpha(c, p.d); white(c); }
        if (png) job = C.encode(c, 'image/png');
        else if (o.limit) job = C.search(c, o.limit - 18, 0.1, 0.95).then(function (r) {
          if (!r.blob) throw err('limit', { least: r.least + 18, w: p.W, h: p.H });
          info.q = r.q; return r.blob;
        });
        else job = C.encode(c, 'image/jpeg', 0.92);
        return job.then(function (b) { return o.dpi ? C.setDpi(b, o.dpi) : b; }).then(function (b) { drop(c); return { blob: b, info: info }; });
      });
    });
  };

  C.preview = function (file, o) {
    return C.read(file).then(function (a) {
      return C.open(file, a).then(function (s) {
        var k = Math.min(1, 640 / Math.max(s.w, s.h)), w = Math.max(1, Math.round(s.w * k)), h = Math.max(1, Math.round(s.h * k));
        var c = C.render(s, w, h); drop(s.im);
        return C.encode(c, 'image/png').then(function (b) { drop(c); return { blob: b, info: { w0: s.w, h0: s.h } }; });
      });
    });
  };

  C.clean = function (file) {
    return C.read(file).then(function (a) {
      var t = C.sniff(a);
      if (t !== 'jpeg') throw err(t === 'heic' ? 'heic' : 'notjpeg');
      var j = C.jpeg(a);
      if (!j.w || !j.segs.some(function (s) { return s.m === 0xDA; })) throw err('decode');
      var m = C.meta(a, j), b = new G.Blob(C.strip(a, j, m.orient), { type: 'image/jpeg' });
      var turn = m.orient > 4;
      return { blob: b, info: { before: file.size, w: turn ? j.h : j.w, h: turn ? j.w : j.h, meta: m } };
    });
  };

  C.run = function (act, file, o) { return C[act](file, o); };
  return C;
}

/* ================= page ================= */
var root = document.getElementById('tool');
if (!root) return;
var T = JSON.parse(document.getElementById('tool-text').textContent), tool = root.getAttribute('data-tool');
var LANG = document.documentElement.lang || 'en', local = core(window), $ = function (id) { return document.getElementById(id); };
var files = [], results = [], busy = false, urls = [];
var ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
var small = ios || /Android/.test(ua) || (navigator.deviceMemory && navigator.deviceMemory <= 4);
var AREA = small ? 16700000 : 60000000;

function fill(s, o) { return s.replace(/\{(\w+)\}/g, function (_, k) { return o[k]; }); }
function num(n, d) { try { return n.toLocaleString(LANG, { maximumFractionDigits: d || 0 }); } catch (_) { return String(n); } }
function size(n) { return n < 1000 ? num(n) + ' B' : n < 1e6 ? num(n / 1000, n < 1e5 ? 1 : 0) + ' KB' : num(n / 1e6, 1) + ' MB'; }
function dims(w, h) { return num(w).replace(/[^\d०-९]/g, '') + '\u00a0×\u00a0' + num(h).replace(/[^\d०-९]/g, ''); }
function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
function url(b) { var u = URL.createObjectURL(b); urls.push(u); return u; }
function say(t) { $('status').textContent = t; }

/* worker with a fallback in the page */
var worker = null, tried = false, waiting = {}, jobs = 0;
function failAll() { var w = waiting; waiting = {}; worker = null; Object.keys(w).forEach(function (k) { w[k]({ code: 'memory' }); }); }
function getWorker() {
  if (tried) return worker;
  tried = true;
  try {
    if (window.Worker && window.OffscreenCanvas && OffscreenCanvas.prototype.convertToBlob && window.createImageBitmap) {
      var src = '(' + (function (core) {
        var C = core(self);
        self.onmessage = function (e) {
          var d = e.data;
          Promise.resolve().then(function () { return C.run(d.act, d.file, d.o); }).then(function (r) { self.postMessage({ id: d.id, r: r }); },
            function (x) { self.postMessage({ id: d.id, code: x.code || 'memory', info: x.info }); });
        };
      }).toString() + ')(' + core.toString() + ')';
      worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      worker.onmessage = function (e) { var w = waiting[e.data.id]; delete waiting[e.data.id]; if (w) w(e.data); };
      worker.onerror = failAll;
    }
  } catch (_) { worker = null; }
  return worker;
}
function inPage(act, file, o) {
  return Promise.resolve().then(function () { return local.run(act, file, o); }).catch(function (x) { if (!x.code) x.code = 'memory'; throw x; });
}
function run(act, file, o) {
  if (!getWorker()) return inPage(act, file, o);
  return new Promise(function (ok, no) {
    var id = ++jobs, timer = setTimeout(function () { delete waiting[id]; if (worker) worker.terminate(); failAll(); no({ code: 'memory' }); }, 90000);
    waiting[id] = function (m) {
      clearTimeout(timer);
      if (m.r) return ok(m.r);
      if (m.code === 'decode' || m.code === 'memory' || m.code === 'heic' || m.code === 'avif') {
        if (act !== 'clean') return inPage(act, file, o).then(ok, no);
      }
      no(m);
    };
    worker.postMessage({ id: id, act: act, file: file, o: o });
  });
}

function message(x) {
  var i = x.info || {}, k = 'e_' + x.code;
  return fill(T[k] || T.e_decode, { least: i.least ? size(i.least) : '', px: i.w ? dims(i.w, i.h) : '', limit: x.limit ? size(x.limit) : '' });
}

/* ---- choosing files ---- */
var input = $('files'), zone = $('zone');
if (ios) input.setAttribute('accept', 'image/jpeg,image/png,image/webp');
input.addEventListener('change', function () { take(input.files); input.value = ''; });
['dragenter', 'dragover'].forEach(function (n) { document.addEventListener(n, function (e) { e.preventDefault(); zone.classList.add('over'); }); });
['dragleave', 'drop'].forEach(function (n) { document.addEventListener(n, function (e) { e.preventDefault(); if (n === 'drop' || !e.relatedTarget) zone.classList.remove('over'); }); });
document.addEventListener('drop', function (e) { if (e.dataTransfer && e.dataTransfer.files.length) take(e.dataTransfer.files); });

function clearResults() {
  urls.forEach(function (u) { URL.revokeObjectURL(u); }); urls = []; results = [];
  $('out').textContent = ''; $('all').hidden = true;
}
function take(list) {
  if (busy || !list.length) return;
  files = Array.prototype.slice.call(list);
  clearResults();
  $('chosen').textContent = files.length === 1 ? files[0].name + ' · ' + size(files[0].size) :
    fill(T.chosen, { n: num(files.length), size: size(files.reduce(function (s, f) { return s + f.size; }, 0)) });
  $('go').disabled = false;
  if (tool === 'clean') return start();
  say('');
  if (tool === 'resize') preview();
}

/* ---- options ---- */
function val(id) { var v = parseFloat(String($(id).value).replace(',', '.')); return isFinite(v) && v > 0 ? v : 0; }
function checked(name) { var e = root.querySelector('input[name="' + name + '"]:checked'); return e ? e.value : ''; }
function fail(id, text) { say(text); var e = $(id); e.setAttribute('aria-invalid', 'true'); e.focus(); return null; }
function options() {
  root.querySelectorAll('[aria-invalid]').forEach(function (e) { e.removeAttribute('aria-invalid'); });
  if (tool === 'clean') return { act: 'clean', o: {} };
  if (tool === 'kb') {
    var kb = checked('kb') === 'own' ? val('own') : +checked('kb');
    if (kb < 2 || kb > 50000) return fail('own', T.badkb);
    return { act: 'toKb', o: { limit: Math.floor(kb * 1000), area: AREA }, tag: String(kb).replace('.', '-') + 'kb' };
  }
  var o = { area: AREA, shape: checked('shape') || 'fit', pos: +$('pos').value / 100, type: $('type').value }, unit = $('unit').value;
  if (unit === '%') {
    o.pct = val('pct');
    if (o.pct < 1 || o.pct > 1000) return fail('pct', T.badsize);
  } else {
    var w = val('w'), h = val('h'), k = 1;
    if (!w && !h) {
      var only = o.type !== 'image/png' ? val('max') : 0;
      if (!only) return fail('w', T.badsize);
      if (only < 2 || only > 50000) return fail('max', T.badkb);
      return { act: 'toKb', o: { limit: Math.floor(only * 1000), area: AREA } };
    }
    if (unit !== 'px') {
      o.dpi = Math.round(val('dpi'));
      if (o.dpi < 10 || o.dpi > 2400) return fail('dpi', T.baddpi);
      k = o.dpi / ({ cm: 2.54, mm: 25.4, 'in': 1 })[unit];
    }
    o.w = w ? Math.max(1, Math.round(w * k)) : 0; o.h = h ? Math.max(1, Math.round(h * k)) : 0;
  }
  if ($('max').value.trim() && o.type !== 'image/png') {
    var m = val('max');
    if (m < 2) return fail('max', T.badkb);
    o.limit = Math.floor(m * 1000);
  }
  return { act: 'resize', o: o };
}

/* ---- running ---- */
$('form').addEventListener('submit', function (e) { e.preventDefault(); start(); });
function start() {
  if (busy) return;
  if (!files.length) { say(T.nofile); input.focus(); return; }
  var op = options();
  if (!op) return;
  clearResults(); busy = true; $('go').disabled = true; input.disabled = true; root.setAttribute('aria-busy', 'true');
  var i = 0, bad = 0;
  function next() {
    if (i >= files.length) {
      busy = false; $('go').disabled = false; input.disabled = false; root.removeAttribute('aria-busy');
      var n = files.length - bad;
      say((n ? fill(n === 1 ? T.done1 : T.done, { n: num(n) }) : '') + (bad ? (n ? ' ' : '') + fill(T.failed, { n: num(bad) }) : ''));
      $('all').hidden = results.length < 2;
      return;
    }
    var f = files[i++];
    say(fill(T.working, { i: num(i), n: num(files.length) }));
    return run(op.act, f, op.o).then(function (r) { card(f, r, op); }, function (x) { bad++; x.limit = op.o.limit; card(f, null, op, x); }).then(function () { setTimeout(next, 0); });
  }
  next();
}
function outName(f, blob, op, info) {
  var base = f.name.replace(/\.[^.]*$/, '') || 'photo', ext = blob.type === 'image/png' ? '.png' : '.jpg';
  if (tool === 'clean' || info.same) ext = (/\.[^.]*$/.exec(f.name) || [ext])[0];
  var tag = info.same ? '' : tool === 'kb' ? '-' + op.tag : tool === 'resize' ? '-' + info.w + 'x' + info.h : '-clean';
  var name = base + tag + ext, n = 2;
  while (results.some(function (r) { return r.name.toLowerCase() === name.toLowerCase(); })) name = base + tag + ' (' + (n++) + ')' + ext;
  return name;
}
function card(f, r, op, x) {
  var li = el('li', x ? 'bad' : ''), body = el('div', 'body');
  if (x) {
    body.appendChild(el('b', 'name', f.name)); body.appendChild(el('p', '', message(x)));
    li.appendChild(body); $('out').appendChild(li); return;
  }
  var info = r.info, blob = r.blob || f, name = outName(f, blob, op, info), u = url(blob);
  results.push({ name: name, blob: blob });
  if (files.length <= 12) {
    var a = el('a', 'thumb'); a.href = u; a.target = '_blank'; a.rel = 'noopener'; a.setAttribute('aria-label', fill(T.open, { name: name }));
    var im = el('img'); im.src = u; im.alt = ''; im.decoding = 'async'; a.appendChild(im); li.appendChild(a);
  }
  body.appendChild(el('b', 'name', name));
  var p = el('p', 'nums');
  if (tool === 'clean') p.textContent = size(info.before) + ' → ' + size(blob.size) + ' · ' + dims(info.w, info.h) + ' ' + T.px;
  else {
    p.appendChild(el('span', '', size(info.before) + ' → ')); p.appendChild(el('strong', '', size(blob.size)));
    p.appendChild(el('br')); p.appendChild(el('span', '', dims(info.w0, info.h0) + ' → ' + dims(info.w, info.h) + ' ' + T.px));
  }
  body.appendChild(p);
  if (info.same) body.appendChild(el('p', 'hint', T.same));
  if (info.alpha) body.appendChild(el('p', 'hint', T.alpha));
  if (info.up) body.appendChild(el('p', 'hint', T.up));
  if (tool === 'clean') found(body, info.meta);
  var d = el('a', 'btn', T.save); d.href = u; d.download = name; d.setAttribute('aria-label', T.save + ': ' + name);
  body.appendChild(d); li.appendChild(body); $('out').appendChild(li);
}
function found(body, m) {
  var rows = [], add = function (k, v) { if (v) rows.push([T['m_' + k], v]); }, five = function (n) { return n.toFixed(5); };
  var gps = m.lat !== undefined || m.xmpGps;
  body.appendChild(el('p', gps ? 'gps yes' : 'gps', gps ? T.gps : T.nogps));
  if (!gps && /Android/.test(ua)) body.appendChild(el('p', 'hint', T.android));
  if (m.lat !== undefined) add('place', five(m.lat) + ', ' + five(m.lon)); else add('place', m.xmpGps);
  if (m.alt !== undefined) add('alt', num(m.alt) + ' m');
  add('taken', (m.taken || m.date || '').replace(/^(\d{4}):(\d\d):/, '$1-$2-'));
  add('camera', [m.make, m.model].filter(Boolean).join(' '));
  add('lens', m.lens); add('serial', [m.serial, m.lensSerial].filter(Boolean).join(', '));
  add('software', m.software); add('owner', [m.owner, m.artist, m.copyright].filter(Boolean).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(', '));
  var other = m.blocks.filter(function (b) { return b !== 'EXIF'; }).map(function (b) { return b === 'COM' ? T.comment : b; });
  if (m.thumb) other.push(T.thumb);
  if (m.maker) other.push(T.maker);
  if (m.tail) other.push(fill(T.tail, { size: size(m.tail) }));
  add('other', other.join(', '));
  if (!rows.length) { body.appendChild(el('p', 'hint', T.nothing)); return; }
  body.appendChild(el('p', 'hint', T.removed));
  var dl = el('dl');
  rows.forEach(function (r) { dl.appendChild(el('dt', '', r[0])); dl.appendChild(el('dd', '', r[1])); });
  body.appendChild(dl);
}

/* ---- ZIP without compression (photos are compressed already) ---- */
$('all').addEventListener('click', function () {
  var btn = this, parts = [], dir = [], off = 0, dirSize = 0, i = 0, now = new Date();
  var time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1, date = (now.getFullYear() - 1980) << 9 | (now.getMonth() + 1) << 5 | now.getDate();
  btn.disabled = true;
  function head(sig, n, crc, len) {
    var c = sig === 0x02014b50, b = new Uint8Array((c ? 46 : 30) + n.length), v = new DataView(b.buffer), p = 4;
    v.setUint32(0, sig, true); if (c) { v.setUint16(p, 20, true); p += 2; }
    v.setUint16(p, 20, true); v.setUint16(p + 2, 0x800, true); v.setUint16(p + 4, 0, true); v.setUint16(p + 6, time, true); v.setUint16(p + 8, date, true);
    v.setUint32(p + 10, crc, true); v.setUint32(p + 14, len, true); v.setUint32(p + 18, len, true); v.setUint16(p + 22, n.length, true);
    if (c) v.setUint32(42, off, true);
    b.set(n, c ? 46 : 30); return b;
  }
  function next() {
    if (i >= results.length) {
      var e = new Uint8Array(22), v = new DataView(e.buffer);
      v.setUint32(0, 0x06054b50, true); v.setUint16(8, results.length, true); v.setUint16(10, results.length, true);
      v.setUint32(12, dirSize, true); v.setUint32(16, off, true);
      var a = el('a'); a.href = url(new Blob(parts.concat(dir, [e]), { type: 'application/zip' })); a.download = 'photos.zip';
      document.body.appendChild(a); a.click(); a.remove(); btn.disabled = false; return;
    }
    var r = results[i++];
    return local.read(r.blob).then(function (d) {
      var n = new TextEncoder().encode(r.name), crc = local.crc(d), h = head(0x04034b50, n, crc, d.length), c = head(0x02014b50, n, crc, d.length);
      parts.push(h, r.blob); dir.push(c); off += h.length + d.length; dirSize += c.length;
      return next();
    });
  }
  next().catch(function () { btn.disabled = false; say(T.e_memory); });
});

/* ---- resize: fields and live preview ---- */
var pv = null, pvInfo = null, pvId = 0, pvBad = false;
function preview() {
  var id = ++pvId; pvBad = false; draw();
  var f = files[0];
  run('preview', f, {}).then(function (r) {
    if (id !== pvId) return;
    var im = new Image(), u = URL.createObjectURL(r.blob);
    im.onload = function () { URL.revokeObjectURL(u); if (id === pvId) { pv = im; pvInfo = r.info; draw(); } };
    im.src = u;
  }, function (x) { if (id === pvId) { pv = null; pvBad = true; draw(); say(message(x)); } });
}
function draw() {
  var box = $('preview'), unit = $('unit').value, k = 0, W, H;
  if (unit === '%') W = 0; else {
    k = unit === 'px' ? 1 : (Math.round(val('dpi')) || 300) / ({ cm: 2.54, mm: 25.4, 'in': 1 })[unit];
    W = Math.round(val('w') * k); H = Math.round(val('h') * k);
  }
  var o = { shape: checked('shape'), pos: +$('pos').value / 100, w: W, h: H, pct: unit === '%' ? val('pct') : 0 };
  box.hidden = !files.length || pvBad || (!o.pct && !W && !H);
  if (box.hidden || !pv) return;
  var p = local.plan(pvInfo.w0, pvInfo.h0, o), s = Math.min(280 / p.W, 280 / p.H), dpr = Math.min(2, window.devicePixelRatio || 1), c = $('pcan'), x;
  c.width = Math.max(1, Math.round(p.W * s * dpr)); c.height = Math.max(1, Math.round(p.H * s * dpr)); c.style.width = Math.max(1, p.W * s) + 'px';
  x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
  if ($('type').value !== 'image/png') { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); }
  x.drawImage(pv, p.r.x * pv.width, p.r.y * pv.height, p.r.w * pv.width, p.r.h * pv.height, p.d.x * s * dpr, p.d.y * s * dpr, p.d.w * s * dpr, p.d.h * s * dpr);
  $('psize').textContent = dims(pvInfo.w0, pvInfo.h0) + ' → ' + dims(p.W, p.H) + ' ' + T.px;
}
if (tool === 'resize') {
  var sync = function () {
    var u = $('unit').value, pc = u === '%', print = !pc && u !== 'px', both = val('w') && val('h');
    $('f-pct').hidden = !pc; $('f-w').hidden = $('f-h').hidden = pc; $('f-dpi').hidden = !print;
    $('f-shape').hidden = pc || !both; $('f-pos').hidden = pc || !both || checked('shape') !== 'crop';
    var png = $('type').value === 'image/png'; $('max').disabled = png; $('png-note').hidden = !png;
    draw();
  };
  $('preset').addEventListener('change', function () {
    var v = this.value.split(' ');
    if (v.length < 3) return;
    $('w').value = v[0]; $('h').value = v[1]; $('unit').value = v[2]; sync();
  });
  ['w', 'h', 'unit'].forEach(function (id) { $(id).addEventListener('input', function () { $('preset').value = ''; }); });
  $('form').addEventListener('input', sync); $('form').addEventListener('change', sync);
  sync();
}
if (tool === 'kb') {
  var own = $('own');
  own.addEventListener('input', function () { $('kb-own').checked = true; });
  own.addEventListener('focus', function () { $('kb-own').checked = true; });
}
/* A link may carry the limit: ?kb=50 or #kb=50 */
var asked = /[?&#]kb=(\d{1,5})\b/.exec(location.search + location.hash);
if (asked && tool === 'kb') {
  var pre = root.querySelector('input[name="kb"][value="' + asked[1] + '"]');
  if (pre) pre.checked = true; else { $('kb-own').checked = true; $('own').value = asked[1]; }
}
if (asked && tool === 'resize') $('max').value = asked[1];
root.classList.add('ready');
})();
