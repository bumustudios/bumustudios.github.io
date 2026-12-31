/* BumuStudios signature resizer. Everything runs in this page: no request is made with your picture. */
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

/* ================= signature resizer =================
   tool_signature.py puts core() from tools_data/tools.js in front of this text. Nothing is sent anywhere. */
var root = document.getElementById('tool');
if (!root) return;
var T = JSON.parse(document.getElementById('tool-text').textContent), LANG = document.documentElement.lang || 'en';
var C = core(window), $ = function (id) { return document.getElementById(id); };
var ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
var small = ios || /Android/.test(ua) || (navigator.deviceMemory && navigator.deviceMemory <= 4);
var WORK = small ? 1700 : 2200;       // long side of the picture we work on
var PAPER = 235;                      // value of clean paper after the light is evened out (room for noise above it)

function fill(s, o) { return s.replace(/\{(\w+)\}/g, function (_, k) { return o[k]; }); }
function num(n, d) { try { return n.toLocaleString(LANG, { maximumFractionDigits: d || 0 }); } catch (_) { return String(n); } }
function size(n) { return n < 1000 ? num(n) + ' B' : n < 1e6 ? num(n / 1000, n < 1e5 ? 1 : 0) + ' KB' : num(n / 1e6, 1) + ' MB'; }
function dims(w, h) { return w + '\u00a0×\u00a0' + h; }
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function err(code, info) { var e = new Error(code); e.code = code; e.info = info; return e; }
function ctx(c, read) { var x = c.getContext('2d', read ? { willReadFrequently: true } : undefined); if (!x) throw err('memory'); return x; }
function free(c) { if (c) c.width = c.height = 0; }

/* ---- the paper: light evened out, ink found ---- */
function spread(a, w, h, r, max) {    // running max or min over (2r+1) x (2r+1) fields; 0 = nothing known
  var pass = function (s, n, m, step, line) {
    var out = new Float32Array(s.length), i, j, k, v, b;
    for (j = 0; j < m; j++) for (i = 0; i < n; i++) {
      b = 0;
      for (k = Math.max(0, i - r); k <= Math.min(n - 1, i + r); k++) { v = s[j * line + k * step]; if (v && (!b || (max ? v > b : v < b))) b = v; }
      out[j * line + i * step] = b;
    }
    return out;
  };
  return pass(pass(a, w, h, 1, w), h, w, w, 1);
}
function soften(a, w, h) {
  var out = new Float32Array(a.length), x, y, i, j, s, n, v;
  for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
    s = n = 0;
    for (j = Math.max(0, y - 1); j <= Math.min(h - 1, y + 1); j++) for (i = Math.max(0, x - 1); i <= Math.min(w - 1, x + 1); i++) { v = a[j * w + i]; if (v) { s += v; n++; } }
    out[y * w + x] = n ? s / n : 255;
  }
  return out;
}
function calm(d, W, H) {               // 1 2 1 in both directions
  var o = new Uint8Array(d), x, y, i;
  for (y = 1; y < H - 1; y++) for (x = 1, i = y * W + 1; x < W - 1; x++, i++) {
    o[i] = (4 * d[i] + 2 * (d[i - 1] + d[i + 1] + d[i - W] + d[i + W]) + d[i - W - 1] + d[i - W + 1] + d[i + W - 1] + d[i + W + 1] + 8) >> 4;
  }
  return o;
}
/* Returns the picture divided by its own paper colour, and how dark every point is against the paper (20 = paper, 255 = black). */
function analyse(c) {
  var W = c.width, H = c.height, id = ctx(c, true).getImageData(0, 0, W, H), p = id.data;
  var B = Math.max(4, Math.round(Math.max(W, H) / 125)), bw = Math.ceil(W / B), bh = Math.ceil(H / B);
  var bg = [0, 1, 2].map(function () { return new Float32Array(bw * bh); }), hist = new Uint32Array(256);
  var x, y, i, k, n, t, l, bx, by, x1, y1, s, v, grain = [], light = [];
  for (by = 0; by < bh; by++) for (bx = 0; bx < bw; bx++) {
    hist.fill(0); n = 0; x1 = Math.min(W, (bx + 1) * B); y1 = Math.min(H, (by + 1) * B);
    for (y = by * B; y < y1; y++) for (x = bx * B, i = (y * W + x) * 4; x < x1; x++, i += 4) if (p[i + 3] === 255) { hist[(p[i] * 77 + p[i + 1] * 151 + p[i + 2] * 28) >> 8]++; n++; }
    if (n < B * B / 8) continue;
    for (t = 255, k = 0; t > 0; t--) { k += hist[t]; if (k >= n * 0.4) break; }
    for (v = 0, l = 0; v < t; v++) { l += hist[v]; if (l >= n * 0.16) break; }
    grain.push((t - v) / 1.25);   // between the 60th and the 16th hundredth lie 1.25 standard deviations
    s = [0, 0, 0]; n = 0;
    for (y = by * B; y < y1; y++) for (x = bx * B, i = (y * W + x) * 4; x < x1; x++, i += 4) {
      if (p[i + 3] === 255 && (p[i] * 77 + p[i + 1] * 151 + p[i + 2] * 28) >> 8 >= t) { s[0] += p[i]; s[1] += p[i + 1]; s[2] += p[i + 2]; n++; }
    }
    for (k = 0; k < 3; k++) bg[k][by * bw + bx] = Math.max(6, s[k] / n);
  }
  grain.sort(function (p, q) { return p - q; });
  bg = bg.map(function (a) { return soften(soften(spread(spread(a, bw, bh, 5, true), bw, bh, 5, false), bw, bh), bw, bh); });
  for (i = 0; i < bg[0].length; i++) light.push((bg[0][i] * 77 + bg[1][i] * 151 + bg[2][i] * 28) / 256);
  light.sort(function (p, q) { return p - q; });
  var grit = 3 * 255 * (grain[grain.length * 0.3 | 0] || 0), usual = light[light.length >> 1] || 255;
  var dark = new Uint8Array(W * H), all = new Uint32Array(256), row = [0, 1, 2].map(function () { return new Float32Array(bw); }), inside = 0;
  for (y = 0, i = 0; y < H; y++) {
    var fy = clamp((y + 0.5) / B - 0.5, 0, bh - 1), y0 = fy | 0, yb = Math.min(bh - 1, y0 + 1), wy = fy - y0;
    for (k = 0; k < 3; k++) for (bx = 0; bx < bw; bx++) row[k][bx] = bg[k][y0 * bw + bx] * (1 - wy) + bg[k][yb * bw + bx] * wy;
    for (x = 0; x < W; x++, i += 4) {
      if (p[i + 3] !== 255) { p[i] = p[i + 1] = p[i + 2] = PAPER; p[i + 3] = 255; continue; }
      var fx = clamp((x + 0.5) / B - 0.5, 0, bw - 1), x0 = fx | 0, xb = Math.min(bw - 1, x0 + 1), wx = fx - x0;
      for (k = 0, s = 0; k < 3; k++) { v = row[k][x0] * (1 - wx) + row[k][xb] * wx; s += v / 3; p[i + k] = p[i + k] / v * PAPER; }   // clamped by the array
      l = (p[i] * 77 + p[i + 1] * 151 + p[i + 2] * 28) / 256;
      l = (l + Math.min(p[i], p[i + 1], p[i + 2])) / 2;           // coloured ink counts by its darkest channel too
      all[dark[y * W + x] = clamp(Math.round((1 - l / PAPER) * 255 - (s < usual ? grit * (1 / s - 1 / usual) : 0)) + 20, 0, 255)]++; inside++;
    }
  }
  var at = function (h, n, q) { for (var v = 0, s = 0; v < 256; v++) { s += h[v]; if (s >= n * q) return v; } return 255; };
  var mid, noise, turnNo;
  for (turnNo = 0; ; turnNo++) {
    mid = at(all, inside, 0.5); noise = Math.max(1, mid - at(all, inside, 0.16));
    if (noise < 5 || turnNo > 1) break;
    dark = calm(dark, W, H); all.fill(0); inside = W * H;     // a grainy photo: smooth it first, or the ink gets ragged edges
    for (i = 0; i < dark.length; i++) all[dark[i]]++;
  }
  var floor = Math.max(50, mid + 5 * noise);
  var a = { W: W, H: H, px: id, dark: dark, mid: mid, noise: noise };
  find(a, floor, at);
  return a;
}
/* Groups of cells darker than T0; main = the one that looks most like the signature. */
function groupInk(a, T0) {
  var W = a.W, H = a.H, d = a.dark, u = a.u, gw = a.gw, gh = a.gh, i, x, y, k, g;
  var cnt = new Uint16Array(gw * gh), need = Math.max(1, u * u * 0.12), id = new Int32Array(gw * gh), peak = new Uint8Array(gw * gh);
  for (y = 0, i = 0; y < H; y++) for (x = 0, g = (y / u | 0) * gw; x < W; x++, i++) if (d[i] > T0) { k = g + (x / u | 0); cnt[k]++; if (d[i] > peak[k]) peak[k] = d[i]; }
  var groups = [], stack = [];
  for (g = 0; g < cnt.length; g++) {
    if (id[g] || cnt[g] < need) continue;
    var o = { id: groups.length + 1, n: 0, dark: 0, x0: gw, y0: gh, x1: 0, y1: 0, edge: false };
    groups.push(o); id[g] = o.id; stack.push(g);
    while (stack.length) {
      k = stack.pop(); x = k % gw; y = k / gw | 0; o.n++; o.dark += peak[k] - 20;
      if (x < o.x0) o.x0 = x; if (x > o.x1) o.x1 = x; if (y < o.y0) o.y0 = y; if (y > o.y1) o.y1 = y;
      for (var j = Math.max(0, y - 2); j <= Math.min(gh - 1, y + 2); j++) for (i = Math.max(0, x - 2); i <= Math.min(gw - 1, x + 2); i++) {
        var q = j * gw + i; if (!id[q] && cnt[q] >= need) { id[q] = o.id; stack.push(q); }
      }
    }
  }
  var long = Math.max(gw, gh), main = null, top = 0;
  /* A printed box around the signature: nearly all of its cells lie near its own outline. */
  groups.forEach(function (o) { o.rim = 0; o.band = 2 + 0.04 * Math.max(o.x1 - o.x0, o.y1 - o.y0); });
  for (y = 0, g = 0; y < gh; y++) for (x = 0; x < gw; x++, g++) if (id[g]) { o = groups[id[g] - 1]; if (Math.min(x - o.x0, o.x1 - x, y - o.y0, o.y1 - y) <= o.band) o.rim++; }
  groups.forEach(function (o) {
    o.dark /= o.n; o.w = o.x1 - o.x0 + 1; o.h = o.y1 - o.y0 + 1;
    o.edge = o.x0 < 2 || o.y0 < 2 || o.x1 > gw - 3 || o.y1 > gh - 3;
    o.wide = o.edge && (o.w > gw * 0.85 || o.h > gh * 0.85);
    o.frame = Math.min(o.w, o.h) > 4 * o.band && o.rim > o.n * 0.88;
    if (Math.max(o.w, o.h) < long * 0.03) return;
    var s = o.n * (o.wide || o.frame ? 0.02 : o.edge ? 0.15 : 1);
    if (s > top) { top = s; main = o; }
  });
  return { groups: groups, id: id, main: main };
}
/* Ink as groups of small cells. The signature is the largest group plus what stands next to it. */
function find(a, floor, at) {
  var W = a.W, H = a.H, d = a.dark, u = Math.max(1, Math.round(Math.max(W, H) / 500)), gw = Math.ceil(W / u), gh = Math.ceil(H / u);
  var h = new Uint32Array(256), n = 0, i, x, y, k, g;
  for (i = 0; i < d.length; i++) if (d[i] > floor) { h[d[i]]++; n++; }
  a.u = u; a.gw = gw; a.gh = gh; a.box = null; a.depth = 150;
  a.allow = new Uint8Array(gw * gh);
  if (n < 12) return;
  var deep = at(h, n, 0.97) - 20, tries = [0.3 * (at(h, n, 0.85) - 20), 0.5 * deep, 0.7 * deep], r = null, first = null, T0;
  for (k = 0; k < tries.length; k++) {
    T0 = Math.max(floor, 20 + tries[k]); r = groupInk(a, T0);
    if (!first) { first = r; first.T0 = T0; }
    if (!r.main || !r.main.wide) break;
  }
  if (!r.main || r.main.wide) { r = first; T0 = first.T0; }
  if (!r.main) return;
  var groups = r.groups, id = r.id, main = r.main, long = Math.max(gw, gh), j;
  var b = { x0: main.x0, y0: main.y0, x1: main.x1, y1: main.y1 }, more = true;
  main.on = true;
  while (more) {
    more = false;
    var span = Math.max(b.x1 - b.x0, b.y1 - b.y0);
    groups.forEach(function (o) {
      if (o.on || o.n < 3 || o.wide || o.frame || o.dark < main.dark * 0.5 || (o.edge && !main.edge && (o.w > gw * 0.6 || o.h > gh * 0.6 || Math.max(o.w, o.h) < long * 0.03))) return;
      var gx = Math.max(b.x0 - o.x1, o.x0 - b.x1, 0), gy = Math.max(b.y0 - o.y1, o.y0 - b.y1, 0), part = o.n / main.n;
      if (gx > span * (part > 0.3 ? 0.45 : part > 0.05 ? 0.22 : 0.06) || gy > span * (part > 0.05 ? 0.2 : 0.06)) return;
      o.on = more = true;
      b.x0 = Math.min(b.x0, o.x0); b.y0 = Math.min(b.y0, o.y0); b.x1 = Math.max(b.x1, o.x1); b.y1 = Math.max(b.y1, o.y1);
    });
  }
  /* Specks and lines much paler than the signature are wiped; further than three cells from any ink there is only paper. */
  for (y = 0, g = 0; y < gh; y++) for (x = 0; x < gw; x++, g++) {
    if (!id[g]) continue;
    var gr = groups[id[g] - 1]; if (!gr.on && (gr.n <= 6 || gr.dark < main.dark * 0.5)) continue;
    for (j = Math.max(0, y - 3); j <= Math.min(gh - 1, y + 3); j++) for (i = Math.max(0, x - 3); i <= Math.min(gw - 1, x + 3); i++) a.allow[j * gw + i] = 1;
  }
  var X0 = b.x0 * u, Y0 = b.y0 * u, X1 = Math.min(W, (b.x1 + 1) * u), Y1 = Math.min(H, (b.y1 + 1) * u);
  h.fill(0); n = 0;
  for (y = Y0; y < Y1; y++) for (x = X0; x < X1; x++) { k = d[y * W + x]; if (k > T0) { h[k]++; n++; } }
  a.depth = Math.max(30, at(h, n, 0.8) - 20);
  var ink = [0, 0, 0], m = 0, lim = 20 + a.depth * 0.85, px = a.px.data;
  for (y = Y0; y < Y1; y++) for (x = X0; x < X1; x++) if (d[y * W + x] >= lim) { k = (y * W + x) * 4; ink[0] += px[k]; ink[1] += px[k + 1]; ink[2] += px[k + 2]; m++; }
  a.ink = ink.map(function (v) { return v / Math.max(1, m) * 255 / PAPER; });
  var pad = Math.max(2 * u, Math.max(X1 - X0, Y1 - Y0) * 0.035);
  a.box = { l: clamp((X0 - pad) / W, 0, 1), t: clamp((Y0 - pad) / H, 0, 1), r: clamp((X1 + pad) / W, 0, 1), b: clamp((Y1 + pad) / H, 0, 1) };
}
/* Ink with soft edges on nothing. strength 0..1 */
function paintInk(a, strength, black) {
  var W = a.W, H = a.H, c = C.canvas(W, H), X = ctx(c), out = X.createImageData(W, H), o = out.data, p = a.px.data, d = a.dark, D = a.depth;
  var lo = Math.max(a.mid + 3.5 * a.noise, 20 + D * (0.06 + 0.4 * strength)), hi = Math.max(lo + 0.14 * D, 20 + D * (0.34 + 0.46 * strength));
  var x, y, i = 0, k = 0, t, al, cov, w, v, j, g, f = 255 / PAPER, ink = black ? [0, 0, 0] : a.ink || [0, 0, 0];
  for (y = 0; y < H; y++) for (x = 0, g = (y / a.u | 0) * a.gw; x < W; x++, i++, k += 4) {
    if (d[i] <= lo || !a.allow[g + (x / a.u | 0)]) continue;
    t = Math.min(1, (d[i] - lo) / (hi - lo)); al = t * t * (3 - 2 * t);
    o[k + 3] = al * 255 + 0.5;
    if (black) continue;
    cov = Math.min(1, (d[i] - 20) / D); w = al * cov; w *= w;
    for (j = 0; j < 3; j++) { v = 255 - (255 - Math.min(255, p[k + j] * f)) / cov; o[k + j] = ink[j] * (1 - w) + clamp(v, 0, 255) * w; }
  }
  X.putImageData(out, 0, 0);
  return c;
}

/* ---- the file ---- */
/* toBlob waits for an idle moment, up to a second for every try. These pictures are small, so they are encoded at once. */
var later = C.encode;
C.encode = function (c, type, q) {
  if (!c.toDataURL || c.width * c.height > 3e6) return later(c, type, q);
  return Promise.resolve().then(function () {
    var u = c.toDataURL(type, q), at = u.indexOf(','), b, a, i;
    if (u.slice(5, at) !== type + ';base64') throw err('memory');
    b = atob(u.slice(at + 1)); a = new Uint8Array(b.length);
    for (i = 0; i < b.length; i++) a[i] = b.charCodeAt(i);
    return new Blob([a], { type: type });
  });
};
function under(c) { var x = ctx(c); x.globalCompositeOperation = 'destination-over'; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.globalCompositeOperation = 'source-over'; }
/* Very small results turn a pen line into pale grey. The ink is made denser again; also says whether there is ink at all. */
function denser(c) {
  var x = ctx(c, true), id = x.getImageData(0, 0, c.width, c.height), p = id.data, h = new Uint32Array(256), n = 0, i, s, v;
  for (i = 3; i < p.length; i += 4) if (p[i] > 24) { h[p[i]]++; n++; }
  if (n < 4) return false;
  for (v = 255, s = 0; v > 0; v--) { s += h[v]; if (s >= n * 0.15) break; }
  var g = clamp(235 / v, 1, 2.6);
  if (g > 1.02) { for (i = 3; i < p.length; i += 4) p[i] = Math.min(255, p[i] * g); x.putImageData(id, 0, 0); }
  return true;
}
/* Comment segments (FF FE) after the header: part of the JPEG format, never drawn. */
function pad(blob, target) {
  return C.read(blob).then(function (a) {
    var at = a[3] === 0xE0 ? 4 + (a[4] << 8 | a[5]) : 2, need = target - a.length, parts = [a.subarray(0, at)], n, s, i, t = 'Filler to reach the smallest file size. ';
    if (need <= 0) return blob;
    while (need > 0) {
      n = Math.min(need, 65537); if (need - n > 0 && need - n < 4) n -= 4; n = Math.max(4, n);
      s = new Uint8Array(n).fill(32); s[0] = 0xFF; s[1] = 0xFE; s[2] = n - 2 >> 8; s[3] = n - 2 & 255;
      for (i = 0; i < t.length && i + 4 < n; i++) s[i + 4] = t.charCodeAt(i);
      parts.push(s); need -= n;
    }
    parts.push(a.subarray(at));
    return new Blob(parts, { type: 'image/jpeg' });
  });
}
function make(o) {
  var src = o.clean ? S.ink : S.turned, W = src.width, H = src.height, k = S.crop, cw = (k.r - k.l) * W, ch = (k.b - k.t) * H;
  var p = C.plan(cw, ch, { w: o.w, h: o.h, shape: o.shape, pos: 0.5 });
  if (p.W > 6000 || p.H > 6000 || p.W * p.H > 16e6) return Promise.reject(err('toobig', { w: p.W, h: p.H }));
  var c = C.render({ im: src, rw: W, rh: H, o: 1 }, p.W, p.H, { x: k.l + p.r.x * (k.r - k.l), y: k.t + p.r.y * (k.b - k.t), w: p.r.w * (k.r - k.l), h: p.r.h * (k.b - k.t) }, p.d);
  var r = { w: p.W, h: p.H, up: p.d.w / p.r.w > cw * S.scale * 1.05, cut: Math.min(p.r.w, p.r.h) < 0.93 }, limit = o.max ? o.max - 18 : Infinity;
  if (o.clean && !denser(c)) { free(c); return Promise.reject(err('noink')); }
  var png = o.clean ? C.encode(c, 'image/png').then(function (b) { return o.dpi ? C.setDpi(b, o.dpi) : b; }) : Promise.resolve(null);
  return png.then(function (b) {
    r.png = b; under(c);
    return C.search(c, limit, 0.1, 0.95);
  }).then(function (f) {
    if (!f.blob) throw err('limit', { least: f.least + 18, w: p.W, h: p.H });
    return o.min && f.q === 0.95 && f.blob.size < o.min ? C.search(c, limit, 0.95, 1) : f;
  }).then(function (f) {
    r.q = f.q; free(c);
    return o.dpi ? C.setDpi(f.blob, o.dpi) : f.blob;
  }).then(function (b) {
    r.real = b.size;
    return o.min ? pad(b, o.min) : b;
  }).then(function (b) { r.jpg = b; return r; }, function (e) { free(c); throw e; });
}

/* ================= page ================= */
var S = { base: null, turned: null, ink: null, a: null, crop: { l: 0, t: 0, r: 1, b: 1 }, quarter: 0, scale: 1 };
var token = 0, due = 0, timer = 0, urls = [], input = $('files'), zone = $('zone');
function say(t, bad) { $('status').textContent = t; $('status').classList.toggle('bad', !!bad); }
function message(x) {
  var i = x.info || {}, m = val('max');
  return fill(T['e_' + x.code] || T.e_memory, { least: i.least ? size(i.least) : '', px: i.w ? dims(i.w, i.h) : '', limit: m ? size(m * 1000) : '' });
}
function val(id) { var v = parseFloat(String($(id).value).replace(',', '.')); return isFinite(v) && v > 0 ? v : 0; }
function checked(name) { return root.querySelector('input[name="' + name + '"]:checked').value; }

if (ios) input.setAttribute('accept', 'image/jpeg,image/png,image/webp');
input.addEventListener('change', function () { if (input.files.length) take(input.files[0]); input.value = ''; });
['dragenter', 'dragover'].forEach(function (n) { document.addEventListener(n, function (e) { e.preventDefault(); zone.classList.add('over'); }); });
['dragleave', 'drop'].forEach(function (n) { document.addEventListener(n, function (e) { e.preventDefault(); if (n === 'drop' || !e.relatedTarget) zone.classList.remove('over'); }); });
document.addEventListener('drop', function (e) { if (e.dataTransfer && e.dataTransfer.files.length) take(e.dataTransfer.files[0]); });

function take(file) {
  var id = ++token;
  clearTimeout(timer); due = 0; hideResult(); $('edit').hidden = true;
  free(S.base); free(S.turned); free(S.ink); S.base = S.turned = S.ink = S.a = null;
  $('chosen').textContent = file.name + ' · ' + size(file.size);
  say(T.working);
  C.read(file).then(function (a) { return C.open(file, a); }).then(function (s) {
    var k = Math.min(1, WORK / Math.max(s.w, s.h)), c = C.render(s, Math.max(1, Math.round(s.w * k)), Math.max(1, Math.round(s.h * k)));
    if (s.im.close) s.im.close(); else if (s.im.src) URL.revokeObjectURL(s.im.src);
    if (id !== token) { free(c); return; }
    if (c.width < 16 || c.height < 16) throw err('tiny');
    under(c);
    S.base = c; S.scale = 1 / k; S.quarter = 0; $('tilt').value = 0;
    $('edit').hidden = false;
    refresh(3, 0);
  }).catch(function (x) { if (id === token) say(message(x.code ? x : err('memory')), true); });
}

/* 3 = turn and look for the ink again, 2 = clean again, 1 = only the file */
function refresh(level, wait) {
  if (!S.base) return;
  due = Math.max(due, level); clearTimeout(timer);
  timer = setTimeout(step, wait === undefined ? 180 : wait);
}
function step() {
  var level = due, id = ++token; due = 0;
  try {
    if (level > 2) {
      turn(); S.a = analyse(S.turned);
      setCrop(S.a.box || { l: 0, t: 0, r: 1, b: 1 });
    }
    if (level > 1) {
      free(S.ink); S.ink = paintInk(S.a, +$('strength').value / 100, checked('ink') === 'black');
      stage();
    }
  } catch (x) { hideResult(); say(message(x.code ? x : err('memory')), true); return; }
  var o = options();
  if (!o) { hideResult(); return; }
  if (!S.a.box && o.clean) { hideResult(); say(T.e_noink, true); return; }
  make(o).then(function (r) { if (id === token) show(r, o); }, function (x) { if (id === token) { hideResult(); say(message(x.code ? x : err('memory')), true); } });
}
function turn() {
  var deg = S.quarter * 90 + (+$('tilt').value), rad = deg * Math.PI / 180, b = S.base, cs = Math.abs(Math.cos(rad)), sn = Math.abs(Math.sin(rad));
  free(S.turned);
  var c = C.canvas(Math.round(b.width * cs + b.height * sn), Math.round(b.width * sn + b.height * cs)), x = ctx(c, true);
  x.imageSmoothingQuality = 'high';
  x.translate(c.width / 2, c.height / 2); x.rotate(rad); x.drawImage(b, -b.width / 2, -b.height / 2);
  S.turned = c;
}
function clean() { return checked('paper') === 'on'; }
function stage() {
  var src = clean() ? S.ink : S.turned, form = src.width / src.height, k, w, h;
  $('stage').style.width = 'min(100%, ' + Math.round(440 * form) + 'px, ' + Math.round(62 * form) + 'vh)';
  k = Math.min(1, ($('stage').clientWidth || 320) * Math.min(3, window.devicePixelRatio || 1) / src.width);   // one canvas point per screen point
  w = Math.max(1, Math.round(src.width * k)); h = Math.max(1, Math.round(src.height * k));
  var c = C.render({ im: src, rw: src.width, rh: src.height, o: 1 }, w, h), v = $('view');
  if (k < 0.7 && clean()) denser(c);
  v.width = w; v.height = h;
  var x = ctx(v); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(c, 0, 0); free(c);
}

var wide = window.innerWidth;
window.addEventListener('resize', function () { if (S.ink && window.innerWidth !== wide) { wide = window.innerWidth; stage(); } });

/* ---- options ---- */
function wrong(id, text) { var e = $(id); e.setAttribute('aria-invalid', 'true'); say(text, true); return null; }
function options() {
  root.querySelectorAll('[aria-invalid]').forEach(function (e) { e.removeAttribute('aria-invalid'); });
  var o = { clean: clean(), shape: checked('shape') }, unit = $('unit').value, w = val('w'), h = val('h'), k = 1;
  if (!w && !h) return wrong('w', T.badsize);
  if (unit !== 'px') {
    o.dpi = Math.round(val('dpi'));
    if (o.dpi < 10 || o.dpi > 2400) return wrong('dpi', T.baddpi);
    k = o.dpi / (unit === 'cm' ? 2.54 : 25.4);
  }
  o.w = w && Math.max(1, Math.round(w * k)); o.h = h && Math.max(1, Math.round(h * k));
  if ((o.w && o.w < 8) || (o.h && o.h < 8)) return wrong(o.w && o.w < 8 ? 'w' : 'h', T.badsize);
  var max = val('max'), min = val('min');
  if ($('max').value.trim() && (max < 1 || max > 20000)) return wrong('max', T.badkb);
  if ($('min').value.trim() && (min < 0.1 || min > 10000)) return wrong('min', T.badkb);
  /* The largest size counts 1 KB as 1,000 bytes and the smallest as 1,024: right for both ways of counting. */
  o.max = Math.floor(max * 1000); o.min = min ? Math.ceil(min * 1024) + 60 : 0;
  if (o.max && o.min && o.min + 24 > o.max) return wrong('min', T.badwindow);
  return o;
}
function sync() {
  var on = clean(), print = $('unit').value !== 'px';
  $('f-strength').hidden = $('f-ink').hidden = !on; $('f-dpi').hidden = !print;
  $('f-shape').hidden = !(val('w') && val('h'));
  $('tilt-v').textContent = num(+$('tilt').value, 1) + '°';
}
$('form').addEventListener('submit', function (e) { e.preventDefault(); refresh(1, 0); });
$('form').addEventListener('input', function (e) {
  sync();
  var t = e.target;
  if (t.id === 'files') return;
  refresh(t.id === 'tilt' ? 3 : t.id === 'strength' || t.name === 'ink' || t.name === 'paper' ? 2 : 1, t.type === 'text' ? 450 : 120);
});
$('left').addEventListener('click', function () { S.quarter = (S.quarter + 3) % 4; refresh(3, 0); });
$('right').addEventListener('click', function () { S.quarter = (S.quarter + 1) % 4; refresh(3, 0); });
$('auto').addEventListener('click', function () { if (S.a) { setCrop(S.a.box || { l: 0, t: 0, r: 1, b: 1 }); refresh(1, 0); } });
$('whole').addEventListener('click', function () { setCrop({ l: 0, t: 0, r: 1, b: 1 }); refresh(1, 0); });

/* ---- crop box: pointer and keyboard ---- */
var box = $('box'), LEAST = 0.02;
function setCrop(k) {
  S.crop = { l: k.l, t: k.t, r: k.r, b: k.b };
  [box, $('shade')].forEach(function (e) {
    e.style.left = k.l * 100 + '%'; e.style.top = k.t * 100 + '%'; e.style.width = (k.r - k.l) * 100 + '%'; e.style.height = (k.b - k.t) * 100 + '%';
  });
  ['l', 't', 'r', 'b'].forEach(function (n) {
    var h = box.querySelector('[data-e="' + n + '"]'), v = Math.round(k[n] * 1000) / 10;
    h.setAttribute('aria-valuenow', v); h.setAttribute('aria-valuetext', num(v, 1) + '%');
  });
}
function move(k, e, dx, dy) {
  var n = { l: k.l, t: k.t, r: k.r, b: k.b };
  if (e === 'all') { dx = clamp(dx, -k.l, 1 - k.r); dy = clamp(dy, -k.t, 1 - k.b); n.l += dx; n.r += dx; n.t += dy; n.b += dy; return n; }
  if (e.indexOf('l') >= 0) n.l = clamp(k.l + dx, 0, k.r - LEAST);
  if (e.indexOf('r') >= 0) n.r = clamp(k.r + dx, k.l + LEAST, 1);
  if (e.indexOf('t') >= 0) n.t = clamp(k.t + dy, 0, k.b - LEAST);
  if (e.indexOf('b') >= 0) n.b = clamp(k.b + dy, k.t + LEAST, 1);
  return n;
}
var drag = null;
box.addEventListener('pointerdown', function (e) {
  if (e.button || drag) return;
  var r = $('stage').getBoundingClientRect();
  drag = { id: e.pointerId, e: e.target.getAttribute('data-e') || 'all', x: e.clientX, y: e.clientY, w: r.width, h: r.height, k: S.crop };
  box.setPointerCapture(e.pointerId); e.preventDefault();
  (e.target.tabIndex >= 0 ? e.target : box).focus({ preventScroll: true });
});
box.addEventListener('pointermove', function (e) {
  if (!drag || e.pointerId !== drag.id) return;
  setCrop(move(drag.k, drag.e, (e.clientX - drag.x) / drag.w, (e.clientY - drag.y) / drag.h));
});
['pointerup', 'pointercancel'].forEach(function (n) { box.addEventListener(n, function (e) { if (drag && e.pointerId === drag.id) { drag = null; refresh(1, 0); } }); });
box.addEventListener('keydown', function (e) {
  var d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], s = e.shiftKey ? 0.05 : 0.005;
  if (!d) return;
  e.preventDefault();
  setCrop(move(S.crop, e.target.getAttribute('data-e') || 'all', d[0] * s, d[1] * s)); refresh(1, 300);
});

/* ---- result ---- */
function hideResult() { $('result').hidden = true; urls.forEach(function (u) { URL.revokeObjectURL(u); }); urls = []; }
function url(b) { var u = URL.createObjectURL(b); urls.push(u); return u; }
function show(r, o) {
  hideResult();
  var u = url(r.jpg), name = 'signature-' + r.w + 'x' + r.h, hints = [], big = r.w < 330;
  $('facts').textContent = dims(r.w, r.h) + ' ' + T.px + ' · ' + size(r.jpg.size) + ' · JPG';
  if (r.jpg.size > r.real) hints.push(fill(T.padded, { size: size(r.jpg.size - r.real) }));
  if (r.cut) hints.push(T.cut);
  if (r.up) hints.push(T.up);
  if (r.q < 0.5) hints.push(T.lowq);
  if (o.dpi) hints.push(fill(T.dpi, { dpi: o.dpi }));
  $('hints').textContent = ''; hints.forEach(function (t) { var li = document.createElement('li'); li.textContent = t; $('hints').appendChild(li); });
  $('hints').hidden = !hints.length;
  $('real').src = u; $('real').width = r.w; $('real').height = r.h;
  $('f-large').hidden = !big;
  if (big) { $('large').src = u; $('large').style.width = Math.min(560, Math.max(320, r.w * 3)) + 'px'; } else $('large').removeAttribute('src');
  $('jpg').href = u; $('jpg').download = name + '.jpg';
  $('png').hidden = !r.png;
  if (r.png) { $('png').href = url(r.png); $('png').download = name + '.png'; $('png').textContent = T.png + ' (' + size(r.png.size) + ')'; }
  $('png-note').textContent = r.png ? T.pngnote : T.pngoff;
  $('result').hidden = false;
  say(fill(T.ready, { px: dims(r.w, r.h), size: size(r.jpg.size) }));
}
sync();
root.classList.add('ready');
})();
