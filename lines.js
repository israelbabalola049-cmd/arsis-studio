// ===================== Arsis Studio: the caption and lyric line editor =====================
// "Make captions" and "Make lyrics" open this editor in place of the timeline tracks. Each row is one line:
// when it starts, when it ends (each with a button that stamps the white line's time), the words, and add / delete.
// "Done" turns the rows into blocks on the timeline and brings the normal tracks back.
//   captions: every row becomes a caption text block (rows that came from blocks already there are updated in place)
//   lyrics:   rows that came from lyric blocks are updated in place (the look is not redone); the rows are also kept as
//             the lyrics (exact times), so Generate uses them
// Pasting several lines into a row splits them into rows, with the times spread evenly until you set them.

const LineEditor = (() => {
  let mode = null;                 // 'captions' | 'lyrics' | null (closed)
  let rows = [];                   // { id, start, end, text, layer (a text block or null), orig (the words it opened with) }
  let removed = [];                // blocks whose rows were deleted
  let seq = 0;
  let savedPct = null;
  let root = null;
  let listEl = null;

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const fmt = (s) => (typeof formatTime === 'function' ? formatTime(s) : String(s));

  // "0:28.9", "28.9", "1:02", "0:28,9" -> seconds (or null when it is not a time)
  function parseTime(str) {
    const t = String(str).trim().replace(',', '.');
    if (!t) return null;
    const m = t.match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
    if (!m) return null;
    return (m[1] ? parseInt(m[1], 10) * 60 : 0) + parseFloat(m[2]);
  }

  const total = () => (typeof totalDur === 'function' ? totalDur() : 0);
  const isLyric = (L) => !!L.lyricSrc;
  const isCaption = (L) => !!L.capLine && !L.lyricSrc;

  function newRow(start, end, text, layer) {
    return { id: ++seq, start, end, text: text || '', layer: layer || null, orig: text || '' };
  }

  // ---------- the rows a mode opens with ----------
  function rowsFromTimeline() {
    const pick = mode === 'lyrics' ? isLyric : isCaption;
    return layers.filter(pick).sort((a, b) => a.start - b.start).map((L) => {
      let words;
      if (mode === 'lyrics') words = L.text === L.lyricWrapped ? L.lyricSrc : L.text.replace(/\s*\n\s*/g, ' ');
      else words = L.text.replace(/\s*\n\s*/g, ' ');
      return newRow(L.start, L.end, words, L);
    });
  }
  function rowsFromCues(cues) {
    const tt = total();
    return cues.filter((c) => !tt || c.start < tt).map((c) => newRow(Math.max(0, c.start), tt ? Math.min(tt, Math.max(c.end, c.start + 0.3)) : c.end, c.text));
  }
  function rowsFromTypedLyrics(text) {
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    return spread(lines, 0, total());
  }
  // lines shared evenly over [from, to] (longer lines stay a little longer)
  function spread(lines, from, to) {
    if (!lines.length) return [];
    const span = Math.max(0.5 * lines.length, to - from);
    const w = lines.map((l) => l.length + 8);
    const sum = w.reduce((a, b) => a + b, 0);
    let t = from;
    return lines.map((l, i) => {
      const d = (span * w[i]) / sum;
      const r = newRow(t, t + d - 0.04, l);
      t += d;
      return r;
    });
  }

  // ---------- open / close ----------
  function open(which, fileRows) {
    if (typeof exporting !== 'undefined' && exporting) return;
    if (!clips.length) return toast('Open a video first');
    if (mode) {
      if (mode === which) { if (fileRows) replaceRows(fileRows); return; }
      done();
      if (mode) return;                // it could not finish (a line ends before it starts)
    }
    mode = which;
    removed = [];
    if (fileRows) rows = fileRows.slice();
    else {
      rows = rowsFromTimeline();
      if (!rows.length && mode === 'lyrics') {
        if (typeof autoState !== 'undefined' && autoState.srt && autoState.srt.cues.length) rows = rowsFromCues(autoState.srt.cues);
        else if (typeof autoState !== 'undefined' && autoState.lyrics && autoState.lyrics.trim()) rows = rowsFromTypedLyrics(autoState.lyrics);
      }
    }
    if (fileRows) {
      // the blocks already there are kept as they are unless this file replaces them
      const keep = mode === 'lyrics' ? layers.filter(isLyric) : layers.filter(isCaption);
      removed = keep;
    }
    if (!rows.length) rows = [newRow(0, total(), '')];
    build();
    nudgeVideo();
    render();
    const first = listEl.querySelector('.le-text');
    if (first) first.focus();
  }

  function replaceRows(newRows) {
    rows.forEach((r) => { if (r.layer && removed.indexOf(r.layer) < 0) removed.push(r.layer); });
    rows = newRows.length ? newRows : [newRow(0, total(), '')];
    render();
    toast(newRows.length + ' lines loaded');
  }

  function nudgeVideo() {
    if (typeof centerCol === 'undefined') return;
    const cur = parseFloat(centerCol.style.getPropertyValue('--player-pct')) || DEFAULT_PLAYER_PCT;
    savedPct = cur;
    if (cur > 44) setPlayerPct(44);          // a little higher up, to give the editor room. The bar can still be dragged anywhere.
  }

  function close() {
    mode = null;
    rows = [];
    removed = [];
    cancelAnimationFrame(miniRaf);
    if (root) { root.remove(); root = null; listEl = null; }
    const wrap = document.querySelector('.timeline-wrap');
    if (wrap) wrap.classList.remove('le-open');
    if (savedPct !== null && typeof centerCol !== 'undefined' && Math.abs((parseFloat(centerCol.style.getPropertyValue('--player-pct')) || 0) - 44) < 0.01) setPlayerPct(savedPct);   // only if you did not move the bar yourself
    savedPct = null;
    if (typeof renderTimeline === 'function') renderTimeline();
  }

  // ---------- Done: rows -> blocks ----------
  function done() {
    if (!mode) return;
    const tt = total();
    const good = rows.filter((r) => r.text.trim());
    const bad = good.find((r) => !(r.end > r.start));
    if (bad) { toast('A line ends before it starts. Fix its times first'); return; }
    checkpoint();
    if (mode === 'captions') applyCaptions(good, tt);
    else applyLyrics(good, tt);
    dirty = true;
    close();
  }

  function applyCaptions(good, tt) {
    removed.forEach((L) => { const i = layers.indexOf(L); if (i >= 0) layers.splice(i, 1); });
    rows.filter((r) => !r.text.trim() && r.layer).forEach((r) => { const i = layers.indexOf(r.layer); if (i >= 0) layers.splice(i, 1); });
    let made = null;
    good.forEach((r) => {
      const s = Math.max(0, Math.min(r.start, Math.max(0, tt - 0.1)));
      const e = Math.min(tt || r.end, Math.max(r.end, s + 0.3));
      if (r.layer && layers.indexOf(r.layer) >= 0) {
        r.layer.start = s; r.layer.end = e;
        if (r.text !== r.orig) r.layer.text = r.text;
        made = r.layer;
      } else {
        const L = newTextLayer('caption', r.text, s, e);
        L.animIn = { type: 'pop', dur: 0.15 };
        L.animOut = { type: 'none', dur: 0.1 };
        L.capLine = true;
        layers.push(L);
        made = L;
      }
    });
    if (made) select('layer', made);
    toast(good.length + (good.length === 1 ? ' caption' : ' captions') + ' on the timeline');
  }

  function applyLyrics(good, tt) {
    const mine = layers.filter(isLyric);
    // rows that came from blocks: update in place. Rows that are new: a copy of a block that is already there (same look).
    const template = mine.length ? mine.slice().sort((a, b) => a.start - b.start)[0] : null;
    removed.forEach((L) => { const i = layers.indexOf(L); if (i >= 0) layers.splice(i, 1); });
    rows.filter((r) => !r.text.trim() && r.layer).forEach((r) => { const i = layers.indexOf(r.layer); if (i >= 0) layers.splice(i, 1); });
    const rewrap = (L, words) => {
      const shown = L.upper ? words.toUpperCase() : words;
      const px = Math.max(8, Math.round(L.size * canvas.height));
      const fontCss = (L.bold ? '700 ' : '400 ') + px + 'px "' + L.font + '", "Segoe UI", Arial, sans-serif';
      L.lyricSrc = shown;
      L.text = autoWrapLyric(shown, fontCss, (L.tracking || 0) * px, canvas.width * 0.82);
      L.lyricWrapped = L.text;
      L.scale = 1;
      if (typeof fitTextToCanvas === 'function') fitTextToCanvas(L);
    };
    let added = 0;
    good.forEach((r) => {
      const s = Math.max(0, Math.min(r.start, Math.max(0, tt - 0.1)));
      const e = Math.min(tt || r.end, Math.max(r.end, s + 0.3));
      if (r.layer && layers.indexOf(r.layer) >= 0) {
        r.layer.start = s; r.layer.end = e;
        if (r.text !== r.orig) rewrap(r.layer, r.text);        // the words you did not touch keep any hand edit
      } else if (template) {
        const L = JSON.parse(JSON.stringify(template));
        L.id = ++layerSeq;
        L.start = s; L.end = e; L.gen = template.gen;
        rewrap(L, r.text);
        layers.push(L);
        added++;
      }
    });
    // the rows are the lyrics now (exact times), so Generate and Remix use them
    if (typeof autoState !== 'undefined') {
      autoState.srt = good.length ? { name: 'My lyrics', cues: good.map((r) => ({ start: r.start, end: r.end, text: r.text })) } : null;
      autoState.lyrics = '';
      autoState.note = good.length ? good.length + ' lyric lines ready' + (mine.length ? '.' : '. Press Generate to give them a look.') : '';
      if (typeof renderLibrary === 'function') renderLibrary();
    }
    toast(good.length + (good.length === 1 ? ' lyric line' : ' lyric lines') + (mine.length ? ' updated' : ' ready'));
    void added;
  }

  // ---------- the editor itself ----------
  function build() {
    const wrap = document.querySelector('.timeline-wrap');
    if (!wrap) return;
    wrap.classList.add('le-open');
    root = el('div', 'le');
    const head = el('div', 'le-head');
    head.appendChild(el('div', 'le-title', mode === 'captions' ? 'Captions' : 'Lyrics'));
    head.appendChild(buildMini());
    const load = el('button', 'btn btn-secondary le-btn', 'Load .srt / .vtt');
    load.type = 'button';
    load.addEventListener('click', () => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = '.srt,.vtt,text/plain';
      inp.addEventListener('change', async () => {
        const f = inp.files && inp.files[0];
        if (!f) return;
        const cues = parseSubtitles(await f.text());
        if (!cues.length) return toast('No lines found in that file');
        replaceRows(rowsFromCues(cues));
      });
      inp.click();
    });
    head.appendChild(load);
    const doneBtn = el('button', 'btn btn-primary le-btn', 'Done');
    doneBtn.type = 'button';
    doneBtn.addEventListener('click', done);
    head.appendChild(doneBtn);
    root.appendChild(head);
    const cols = el('div', 'le-cols');
    ['#', 'Start', '', 'End', '', 'Words', ''].forEach((t) => cols.appendChild(el('span', '', t)));
    root.appendChild(cols);
    listEl = el('div', 'le-list');
    root.appendChild(listEl);
    wrap.appendChild(root);
  }

  // ---------- the little player at the top: play / pause, a bar to scrub through the video, and the time ----------
  let miniRaf = 0;
  const playSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg>';
  const pauseSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>';
  function buildMini() {
    const mini = el('div', 'le-mini');
    const pb = el('button', 'le-icon le-play');
    pb.type = 'button';
    pb.title = 'Play / pause';
    pb.innerHTML = playSvg;
    pb.addEventListener('click', () => { if (typeof togglePlay === 'function') togglePlay(); });
    const bar = el('input', 'le-scrub');
    bar.type = 'range';
    bar.min = '0';
    bar.step = '0.01';
    bar.value = '0';
    bar.setAttribute('aria-label', 'Move through the video');
    let dragging = false;
    bar.addEventListener('pointerdown', () => { dragging = true; });
    window.addEventListener('pointerup', () => { dragging = false; });
    bar.addEventListener('input', () => { if (typeof seekTimeline === 'function') seekTimeline(Math.max(0, Number(bar.value)) + 0.001); });
    const time = el('span', 'le-time-read', '0:00.0 / 0:00.0');
    mini.appendChild(pb);
    mini.appendChild(bar);
    mini.appendChild(time);
    const tick = () => {
      if (!root) return;
      const tt = total();
      bar.max = String(tt || 1);
      const now = typeof timelineTime === 'function' ? timelineTime() : 0;
      if (!dragging) bar.value = String(Math.min(now, tt));
      bar.style.setProperty('--fill', (tt ? Math.min(100, (now / tt) * 100) : 0) + '%');
      time.textContent = fmt(now) + ' / ' + fmt(tt);
      const want = typeof playing !== 'undefined' && playing ? pauseSvg : playSvg;
      if (pb.dataset.s !== (want === pauseSvg ? 'p' : 'a')) { pb.innerHTML = want; pb.dataset.s = want === pauseSvg ? 'p' : 'a'; }
      miniRaf = requestAnimationFrame(tick);
    };
    cancelAnimationFrame(miniRaf);
    miniRaf = requestAnimationFrame(tick);
    return mini;
  }

  const stampIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2"/><path d="M9.5 2.5h5"/></svg>';

  function timeBox(row, key) {
    const wrap = el('div', 'le-time');
    const inp = el('input');
    inp.type = 'text';
    inp.value = fmt(row[key]);
    inp.spellcheck = false;
    inp.setAttribute('aria-label', key === 'start' ? 'Start time' : 'End time');
    inp.addEventListener('change', () => {
      const v = parseTime(inp.value);
      if (v === null) { inp.value = fmt(row[key]); return; }
      row[key] = Math.max(0, v);
      inp.value = fmt(row[key]);
    });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
    const st = el('button', 'le-icon');
    st.type = 'button';
    st.title = 'Use the time of the white line';
    st.innerHTML = stampIcon;
    st.addEventListener('click', () => {
      const t = Math.max(0, Math.round(timelineTime() * 10) / 10);
      row[key] = t;
      inp.value = fmt(t);
    });
    wrap.appendChild(inp);
    return { box: wrap, stamp: st };
  }

  function render() {
    if (!listEl) return;
    const keepTop = listEl.scrollTop;
    listEl.replaceChildren();
    rows.forEach((row, i) => {
      const line = el('div', 'le-row');
      const num = el('button', 'le-num', String(i + 1));
      num.type = 'button';
      num.title = 'Go to the start of this line';
      num.addEventListener('click', () => { if (typeof seekTimeline === 'function') seekTimeline(Math.max(0, row.start) + 0.001); });
      line.appendChild(num);
      const a = timeBox(row, 'start');
      line.appendChild(a.box);
      line.appendChild(a.stamp);
      const b = timeBox(row, 'end');
      line.appendChild(b.box);
      line.appendChild(b.stamp);
      const txt = el('input', 'le-text');
      txt.type = 'text';
      txt.value = row.text;
      txt.placeholder = i === 0 && rows.length === 1 ? 'Type a line, or paste all your lines here' : 'Words';
      txt.spellcheck = true;
      txt.addEventListener('input', () => { row.text = txt.value; });
      txt.addEventListener('paste', (e) => {
        const data = (e.clipboardData || window.clipboardData).getData('text');
        if (!/\r?\n/.test(data.trim())) return;
        e.preventDefault();
        splitPaste(i, data);
      });
      txt.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addAfter(i, true); } });
      line.appendChild(txt);
      const act = el('div', 'le-acts');
      const add = el('button', 'le-icon', '+');
      add.type = 'button';
      add.title = 'Add a line below';
      add.addEventListener('click', () => addAfter(i, true));
      const del = el('button', 'le-icon le-del');
      del.type = 'button';
      del.title = 'Delete this line';
      del.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M6.5 7l1 12h9l1-12"/><path d="M9.5 7V4.5h5V7"/></svg>';
      del.addEventListener('click', () => removeRow(i));
      act.appendChild(add);
      act.appendChild(del);
      line.appendChild(act);
      listEl.appendChild(line);
    });
    listEl.scrollTop = keepTop;
  }

  function addAfter(i, focus) {
    const prev = rows[i];
    const tt = total();
    const start = prev ? prev.end : 0;
    const end = Math.min(tt || start + 2, start + 2);
    rows.splice(i + 1, 0, newRow(start, Math.max(end, start + 0.3), ''));
    render();
    if (focus) { const boxes = listEl.querySelectorAll('.le-text'); if (boxes[i + 1]) boxes[i + 1].focus(); }
  }

  function removeRow(i) {
    const r = rows[i];
    if (r.layer && removed.indexOf(r.layer) < 0) removed.push(r.layer);
    rows.splice(i, 1);
    if (!rows.length) rows.push(newRow(0, total(), ''));
    render();
  }

  // several lines pasted into row i: they become rows, spread evenly from this row's start to the next row's start (or the end)
  function splitPaste(i, data) {
    const lines = data.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return;
    const row = rows[i];
    const tt = total();
    const next = rows[i + 1];
    const from = row.start;
    const to = next ? Math.max(next.start, from + 0.5 * lines.length) : (tt || from + 2 * lines.length);
    const made = spread(lines, from, to);
    if (row.text.trim()) rows.splice(i + 1, 0, ...made);
    else {
      // the empty row takes the first line and keeps its own block (if it has one)
      row.start = made[0].start; row.end = made[0].end; row.text = made[0].text;
      rows.splice(i + 1, 0, ...made.slice(1));
    }
    render();
  }

  return { open, done, get isOpen() { return !!mode; } };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = LineEditor;
