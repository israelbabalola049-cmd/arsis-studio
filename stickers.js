// ===================== Arsis Studio: AR stickers =====================
// Pictures that stick to a person in the video (wings on the shoulders, a halo over the head...). They are drawn here
// as small vector pictures, so nothing has to be downloaded and they stay sharp at any size.
//
// Each sticker says where it sticks (pin):
//   to      'head' | 'shoulders' | 'body'  (which part of the person it follows)
//   width   how wide the sticker is, in widths of that part (a halo of 1.15 is a bit wider than the face)
//   behind  true = the person is drawn over it (needs the outline of the person)
//   ox, oy  where the middle of the sticker sits, in widths of that part, from the middle of the part
//           (oy -1 = one width higher up)
// The numbers were worked out for an average face and body. The Up / down and Width sliders fix any video.

const AR_STICKERS = (() => {
  const svg = (w, h, body, defs) =>
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">' +
    (defs ? '<defs>' + defs + '</defs>' : '') + body + '</svg>';

  // ---- angel wings: rows of feathers fanning out from each shoulder ----
  function wings() {
    const feather = (len, wid) =>
      'M0,0 C' + wid * 0.95 + ',' + -len * 0.16 + ' ' + wid + ',' + -len * 0.78 + ' 0,' + -len +
      ' C' + -wid + ',' + -len * 0.78 + ' ' + -wid * 0.95 + ',' + -len * 0.16 + ' 0,0Z';
    const row = (n, from, to, len0, len1, wid, shade) => {
      let out = '';
      for (let k = 0; k < n; k++) {
        const t = n === 1 ? 0 : k / (n - 1);
        const ang = from + (to - from) * t;
        const len = len0 + (len1 - len0) * Math.sin(Math.PI * Math.min(1, t * 1.05));
        out += '<path d="' + feather(len, wid) + '" transform="rotate(' + ang.toFixed(1) + ')" fill="url(#wf' + shade + ')" stroke="rgba(120,165,215,0.55)" stroke-width="2"/>';
      }
      return out;
    };
    // one wing, drawn with its root at the origin; the root is moved to the shoulder
    const one =
      row(9, -22, -104, 250, 400, 46, 0) +
      row(8, -30, -100, 200, 300, 40, 1) +
      row(7, -38, -96, 130, 205, 34, 2) +
      row(6, -46, -92, 90, 130, 28, 2);
    const defs =
      ['#bcd8ff', '#d5e8ff', '#eef6ff'].map((c, i) =>
        '<linearGradient id="wf' + i + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + c + '"/><stop offset="1" stop-color="#ffffff"/></linearGradient>').join('');
    const body =
      '<g transform="translate(420,350)">' + one + '</g>' +
      '<g transform="translate(580,350) scale(-1,1)">' + one + '</g>';
    return svg(1000, 470, body, defs);
  }

  // ---- halo ----
  function halo() {
    const defs =
      '<linearGradient id="hg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff6b0"/><stop offset="0.5" stop-color="#ffd23f"/><stop offset="1" stop-color="#f0a400"/></linearGradient>' +
      '<filter id="hb" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="9"/></filter>';
    const body =
      '<ellipse cx="200" cy="70" rx="165" ry="38" fill="none" stroke="#ffe27a" stroke-width="26" opacity="0.8" filter="url(#hb)"/>' +
      '<ellipse cx="200" cy="70" rx="165" ry="38" fill="none" stroke="url(#hg)" stroke-width="20"/>' +
      '<ellipse cx="196" cy="64" rx="150" ry="31" fill="none" stroke="rgba(255,255,255,0.7)" stroke-width="4"/>';
    return svg(400, 140, body, defs);
  }

  // ---- crown ----
  function crown() {
    const defs =
      '<linearGradient id="cg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe680"/><stop offset="0.55" stop-color="#ffc21a"/><stop offset="1" stop-color="#c98a00"/></linearGradient>';
    const body =
      '<path d="M20,230 L8,60 L98,130 L158,28 L200,120 L242,28 L302,130 L392,60 L380,230 Q200,252 20,230Z" fill="url(#cg)" stroke="#a87000" stroke-width="5" stroke-linejoin="round"/>' +
      '<path d="M26,206 Q200,228 374,206" fill="none" stroke="rgba(255,255,255,0.55)" stroke-width="5"/>' +
      '<circle cx="8" cy="56" r="14" fill="#ff4d6d" stroke="#a87000" stroke-width="3"/>' +
      '<circle cx="158" cy="26" r="14" fill="#4dc3ff" stroke="#a87000" stroke-width="3"/>' +
      '<circle cx="242" cy="26" r="14" fill="#4dc3ff" stroke="#a87000" stroke-width="3"/>' +
      '<circle cx="392" cy="56" r="14" fill="#ff4d6d" stroke="#a87000" stroke-width="3"/>' +
      '<circle cx="200" cy="170" r="17" fill="#ff4d6d" stroke="#a87000" stroke-width="3"/>';
    return svg(428, 260, '<g transform="translate(14,0)">' + body + '</g>', defs);
  }

  // ---- devil horns ----
  function horns() {
    const defs =
      '<linearGradient id="dg" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#8a0010"/><stop offset="1" stop-color="#ff3b3b"/></linearGradient>';
    const horn = '<path d="M30,205 C20,120 70,40 150,10 C120,70 130,130 150,205 Z" fill="url(#dg)" stroke="#5a000a" stroke-width="5" stroke-linejoin="round"/>' +
      '<path d="M60,190 C55,130 80,80 118,48" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="5" stroke-linecap="round"/>';
    return svg(500, 220, horn + '<g transform="translate(500,0) scale(-1,1)">' + horn + '</g>', defs);
  }

  // ---- cat ears ----
  function catEars() {
    const ear = '<path d="M30,215 C26,120 50,50 96,8 C150,40 200,100 226,215 Z" fill="#26262c" stroke="#101014" stroke-width="5" stroke-linejoin="round"/>' +
      '<path d="M72,200 C70,140 84,98 104,66 C136,92 164,136 178,200 Z" fill="#ff9db8"/>';
    return svg(520, 220, ear + '<g transform="translate(520,0) scale(-1,1)">' + ear + '</g>');
  }

  // ---- sunglasses ----
  function glasses() {
    const defs =
      '<linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3a3a46"/><stop offset="1" stop-color="#050507"/></linearGradient>';
    const lens = (x) =>
      '<rect x="' + x + '" y="22" width="190" height="120" rx="46" fill="url(#lg)" stroke="#000" stroke-width="8"/>' +
      '<path d="M' + (x + 28) + ',50 Q' + (x + 60) + ',34 ' + (x + 100) + ',38" fill="none" stroke="rgba(255,255,255,0.55)" stroke-width="7" stroke-linecap="round"/>';
    const body = lens(14) + lens(296) +
      '<path d="M204,62 Q250,38 296,62" fill="none" stroke="#000" stroke-width="9" stroke-linecap="round"/>' +
      '<path d="M14,52 L0,40 M486,52 L500,40" stroke="#000" stroke-width="9" stroke-linecap="round"/>';
    return svg(500, 170, body, defs);
  }

  return [
    { id: 'wings', name: 'Angel wings', art: wings, w: 1000, h: 470, pin: { to: 'shoulders', width: 3.4, ox: 0, oy: -0.44, rot: true, size: true, behind: true } },
    { id: 'halo', name: 'Halo', art: halo, w: 400, h: 140, pin: { to: 'head', width: 1.15, ox: 0, oy: -0.98, rot: true, size: true } },
    { id: 'crown', name: 'Crown', art: crown, w: 428, h: 260, pin: { to: 'head', width: 1.1, ox: 0, oy: -1.0, rot: true, size: true } },
    { id: 'horns', name: 'Devil horns', art: horns, w: 500, h: 220, pin: { to: 'head', width: 1.15, ox: 0, oy: -0.82, rot: true, size: true } },
    { id: 'cat', name: 'Cat ears', art: catEars, w: 520, h: 220, pin: { to: 'head', width: 1.3, ox: 0, oy: -0.78, rot: true, size: true } },
    { id: 'shades', name: 'Sunglasses', art: glasses, w: 500, h: 170, pin: { to: 'head', width: 1.1, ox: 0, oy: -0.1, rot: true, size: true } }
  ];
})();

// the sticker as text of an SVG file, and as an address a picture tag can show
function stickerSvg(st) { return st.art(); }
function stickerUrl(st) { return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(st.art()); }
