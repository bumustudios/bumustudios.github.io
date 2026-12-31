/* Charades card tool of /tiyo/charades-generator/. No library, no request, nothing stored.
   The words are read from the lists in the page itself, so the page and the tool can never differ. */
(function () {
'use strict';
var D = document;
D.documentElement.classList.add('js');
D.addEventListener('DOMContentLoaded', function () {
  var $ = function (i) { return D.getElementById(i); }, all = function (s, r) { return [].slice.call((r || D).querySelectorAll(s)); };
  var T = JSON.parse($('tool-text').textContent), LANG = D.documentElement.lang;
  var mode = 'free';                 // free | round | pause | over
  var cur = '', hid = false, seen = true, used = new Set(), score = [0, 0], team = 0, last = null, quiet = 0;
  var end = 0, rest = 0, clock = 0, beep = 0, audio = null, lock = null;
  var fill = function (s, o) { return s.replace(/\{(\w+)\}/g, function (m, k) { return o[k]; }); };
  var low = function (s) { return s.toLocaleLowerCase(LANG); };
  var secs = function () { return +D.querySelector('[name=sec]:checked').value; };
  var picked = function (n) { return D.querySelector('[name=' + n + ']:checked').value; };

  function pool() {
    var lv = picked('lv'), out = [];
    all('.grp').forEach(function (g) {
      var on = !g.hidden && $('c-' + g.dataset.g).checked;
      all('ul', g).forEach(function (u) {
        var ok = on && (lv === 'all' || !u.dataset.l || u.dataset.l === lv);
        u.toggleAttribute('data-off', !ok);                       // print follows the choice
        if (ok) all('li', u).forEach(function (l) { out.push(l.textContent); });
      });
    });
    return out;
  }
  var fresh = function (p) { return p.filter(function (w) { return !used.has(w); }); };

  function draw() {
    var p = pool(), f = fresh(p), again = false;
    if (!p.length) return false;
    if (!f.length) {                                              // the whole choice was shown: begin again
      p.forEach(function (w) { used.delete(w); });
      f = p.length > 1 ? p.filter(function (w) { return w !== cur; }) : p;
      again = true;
    }
    cur = f[Math.floor(Math.random() * f.length)];
    used.add(cur);
    say(again ? fill(T.again, { n: p.length }) : '');
    return true;
  }
  function say(s) { $('say').textContent = s; }

  function show() {
    var p = pool(), play = mode === 'round' || mode === 'pause', w = $('word'), c = $('card'), t;
    $('set').disabled = play;
    $('free').hidden = play; $('round').hidden = !play;
    $('left').textContent = fill(T.left, { k: fresh(p).length, n: p.length });
    $('start').textContent = fill(T.start, { t: T.teams[team] });
    $('start').disabled = $('next').disabled = !p.length;
    $('pause').textContent = mode === 'pause' ? T.go : T.pause;
    $('got').disabled = $('skip').disabled = mode !== 'round' || !seen;
    c.disabled = mode === 'pause' || mode === 'over' || !p.length;
    if (!p.length && !play) t = [T.none, ''];
    else if (mode === 'pause') t = [T.paused, ''];
    else if (mode === 'over') t = [T.over, fill(T.after, { t: T.teams[team] })];
    else if (hid) t = [T.hidden, T.look];
    else t = [cur, T.hide];
    w.textContent = t[0]; $('hint').textContent = t[1];
    c.classList.toggle('hid', t[0] !== cur);
    w.classList.toggle('long', t[0].length > 17);
    [0, 1].forEach(function (i) { $('s' + i).textContent = score[i]; $('t' + i).classList.toggle('turn', i === team); });
  }
  function time(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    $('time').textContent = Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2);
    $('time').classList.toggle('low', s <= 10 && mode === 'round');
    return s;
  }

  // sound: made only after a tap
  function tone(f, at, len, vol) {
    if (!audio || !$('snd').checked) return;
    var o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + at;
    o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g); g.connect(audio.destination); o.start(t); o.stop(t + len + 0.05);
  }
  function wakeSound() {
    var A = window.AudioContext || window.webkitAudioContext;
    if (!$('snd').checked || !A) return;
    try { audio = audio || new A(); if (audio.state !== 'running') audio.resume(); } catch (x) { audio = null; }
  }
  // screen stays on during a round, where the browser can do it
  function awake(on) {
    if (!on) { if (lock) { lock.release().catch(function () {}); lock = null; } return; }
    if (!navigator.wakeLock || lock) return;
    navigator.wakeLock.request('screen').then(function (l) {
      if (mode !== 'round') { l.release(); return; }
      lock = l; l.addEventListener('release', function () { if (lock === l) lock = null; });
    }).catch(function () {});
  }

  function tick() {
    var ms = end - Date.now(), s = time(ms);
    if (ms <= 0) { finish(true); return; }
    if (s !== beep) { if (s <= 5) tone(660, 0, 0.12, 0.12); if (s === 10) $('live').textContent = T.ten; beep = s; }
  }
  function run() { end = Date.now() + rest; beep = 0; clock = setInterval(tick, 200); awake(true); }

  function start() {
    if (Date.now() < quiet || !pool().length) return;
    wakeSound(); last = { got: [], skip: [] }; $('sum').hidden = true;
    mode = 'round'; rest = secs() * 1000; $('live').textContent = '';
    card(); run(); tick(); $('card').focus({ preventScroll: true });
    if ($('card').getBoundingClientRect().top < 0) $('tool').scrollIntoView();
  }
  function card() { draw(); hid = mode === 'round' && $('cover').checked; seen = !hid; show(); }
  function mark(list) {
    if (mode !== 'round' || !seen || Date.now() < quiet) return;
    last[list].push(cur);
    if (list === 'got') { score[team]++; tone(880, 0, 0.14, 0.1); }
    quiet = Date.now() + 300;                                     // a double tap is one tap
    card(); if (hid) $('card').focus({ preventScroll: true });
  }
  function finish(sound) {
    clearInterval(clock); awake(false); time(0); $('time').classList.remove('low');
    if (sound) { tone(523, 0, 0.35, 0.2); tone(392, 0.3, 0.6, 0.2); quiet = Date.now() + 900; }
    var name = T.teams[team], b = $('sum');
    b.textContent = '';
    [['h', fill(T.sum, { t: name, g: last.got.length, s: last.skip.length })],
     ['', last.got.length ? T.got + ': ' + last.got.join(', ') : ''], ['', last.skip.length ? T.skipped + ': ' + last.skip.join(', ') : ''],
     ['', fill(T.open, { w: cur })]].forEach(function (x) {
      if (!x[1]) return;
      var p = D.createElement('p'); p.className = x[0]; p.textContent = x[1]; b.appendChild(p);
    });
    team = 1 - team; mode = 'over'; hid = false; say(''); show(); b.hidden = false;
    $('live').textContent = T.over + ' ' + b.firstChild.textContent;
    b.focus({ preventScroll: true });
  }

  $('card').addEventListener('click', function () { hid = !hid; if (!hid) seen = true; show(); });
  $('next').addEventListener('click', function () {
    if (Date.now() < quiet) return;
    mode = 'free'; $('sum').hidden = true; card(); time(secs() * 1000); $('live').textContent = cur;
  });
  $('start').addEventListener('click', start);
  $('got').addEventListener('click', function () { mark('got'); });
  $('skip').addEventListener('click', function () { mark('skip'); });
  $('pause').addEventListener('click', function () {
    if (mode === 'round') { rest = Math.max(1, end - Date.now()); clearInterval(clock); mode = 'pause'; awake(false); }
    else { mode = 'round'; wakeSound(); run(); }
    show();
  });
  $('stop').addEventListener('click', function () { finish(false); });
  $('zero').addEventListener('click', function () { score = [0, 0]; team = 0; $('sum').hidden = true; show(); });
  [0, 1].forEach(function (i) {
    $('m' + i).addEventListener('click', function () { score[i] = Math.max(0, score[i] - 1); show(); });
    $('p' + i).addEventListener('click', function () { score[i]++; show(); });
  });

  function chosen() {                                             // level, groups or own words changed
    var p = pool();
    say(''); if (mode === 'over') { show(); return; }
    if (p.length && p.indexOf(cur) < 0) { hid = false; draw(); }
    show();
  }
  all('[name=lv],[name=g]').forEach(function (x) { x.addEventListener('change', chosen); });
  all('[name=sec]').forEach(function (x) { x.addEventListener('change', function () { if (mode !== 'over') time(secs() * 1000); }); });
  $('every').addEventListener('click', function () { all('[name=g]').forEach(function (x) { x.checked = true; }); chosen(); });
  $('nogrp').addEventListener('click', function () { all('[name=g]').forEach(function (x) { x.checked = false; }); chosen(); });
  $('print').addEventListener('click', function () { if (pool().length) window.print(); });
  $('add').addEventListener('click', function () {
    var g = $('g-own'), u = g.querySelector('ul'), have = {}, n = 0;
    all('.grp:not(#g-own) li').forEach(function (l) { have[low(l.textContent)] = 1; });
    u.textContent = '';
    $('own').value.split(/\n/).forEach(function (s) {
      s = s.replace(/\s+/g, ' ').trim().slice(0, 60);
      if (!s || have[low(s)] || n >= 300) return;
      have[low(s)] = 1; n++;
      var l = D.createElement('li'); l.textContent = s; u.appendChild(l);
    });
    g.hidden = $('l-own').hidden = !n; $('c-own').checked = !!n;
    $('ownsay').textContent = fill(T.own, { n: n });
    chosen();
  });
  D.addEventListener('visibilitychange', function () { if (!D.hidden && mode === 'round') awake(true); });

  time(secs() * 1000); draw(); show();
});
})();
