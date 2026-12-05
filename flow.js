// ===================== Arsis Studio: optical flow =====================
// Slow-motion needs pictures that were never filmed. The plain way is to fade between the two nearest pictures of the
// video, which makes fast movement look like a ghost. This finds out HOW things moved between the two pictures, so the
// base shader can slide every spot of the picture along its movement instead of fading it.
//
// How it works, on the graphics card, once for every pair of video pictures (not for every picture on screen):
//   1. both pictures are shrunk to three small grey pictures each (a quarter, an eighth and a sixteenth of the size)
//   2. on the smallest, every spot looks for the nearest small patch of the other picture that looks the same (block
//      matching, a few spots left, right, up and down; each spot is compared as a 5 x 5 patch). That gives a rough movement for every spot.
//   3. on the next sizes it starts from the rough movement of the size before and only fine-tunes it
//   4. the result is smoothed a little, so the movement does not jump from spot to spot
// The movement is measured in "picture widths": 0.01 = one hundredth of the width of the video picture.
// Everything comes back as ONE small picture of numbers (red = sideways, green = up/down) for the base shader.
// If the graphics card cannot make pictures of decimal numbers, supported is false and the editor fades as before.

const OpticalFlow = (() => {
  let gl = null;
  let supported = false;
  let progs = null;
  let numType = 0;               // the kind of number picture the card can draw into
  let levels = null;             // the small pictures, made again when the video's shape changes
  let lastKey = null;
  let lastAspect = 0;
  const BASE_W = 256;            // the width of the biggest small picture

  const VS = `
    attribute vec2 aPos;
    varying vec2 vUv;
    void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

  // shrink a picture to grey: every spot is the average of 9 spots of the bigger picture
  const FS_DOWN = `
    precision highp float;
    varying vec2 vUv;
    uniform sampler2D uSrc;
    uniform vec2 uStep;
    void main() {
      float s = 0.0;
      for (int j = -1; j <= 1; j++) {
        for (int i = -1; i <= 1; i++) {
          vec3 c = texture2D(uSrc, vUv + vec2(float(i), float(j)) * uStep).rgb;
          s += dot(c, vec3(0.299, 0.587, 0.114));
        }
      }
      gl_FragColor = vec4(vec3(s / 9.0), 1.0);
    }`;

  // find the movement: cur(x) should look like prev(x - d). The guess comes from the coarser size.
  const FS_MATCH = `
    precision highp float;
    varying vec2 vUv;
    uniform sampler2D uPrev;
    uniform sampler2D uCur;
    uniform sampler2D uGuess;
    uniform float uHasGuess;
    uniform vec2 uTexel;
    uniform float uRadius;
    void main() {
      vec2 g = uHasGuess > 0.5 ? texture2D(uGuess, vUv).xy : vec2(0.0);
      vec2 gp = floor(g / uTexel + 0.5);
      float best = 1.0e9;
      vec2 bestD = gp;
      for (int j = -4; j <= 4; j++) {
        for (int i = -4; i <= 4; i++) {
          if (abs(float(i)) > uRadius || abs(float(j)) > uRadius) continue;
          vec2 d = gp + vec2(float(i), float(j));
          float sad = 0.0;
          for (int v = -2; v <= 2; v++) {
            for (int u = -2; u <= 2; u++) {
              vec2 o = vec2(float(u), float(v)) * uTexel;
              sad += abs(texture2D(uCur, vUv + o).r - texture2D(uPrev, vUv + o - d * uTexel).r);
            }
          }
          sad += 0.03 * length(vec2(float(i), float(j)));           // when it is a tie, prefer the smaller change
          if (sad < best) { best = sad; bestD = d; }
        }
      }
      gl_FragColor = vec4(bestD * uTexel, best, 1.0);
    }`;

  // smooth the movement a little: the average of the spot and its 8 neighbours
  const FS_SMOOTH = `
    precision highp float;
    varying vec2 vUv;
    uniform sampler2D uFlow;
    uniform vec2 uTexel;
    void main() {
      vec2 s = vec2(0.0);
      for (int j = -1; j <= 1; j++) {
        for (int i = -1; i <= 1; i++) {
          s += texture2D(uFlow, vUv + vec2(float(i), float(j)) * uTexel).xy;
        }
      }
      gl_FragColor = vec4(s / 9.0, 0.0, 1.0);
    }`;

  function program(compile, fs, label, names) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, VS, label));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs, label));
    gl.bindAttribLocation(p, 0, 'aPos');
    gl.linkProgram(p);
    const out = { p };
    names.forEach((n) => { out[n] = gl.getUniformLocation(p, n); });
    return out;
  }

  // a picture to draw into: grey (8 bit) or decimal numbers (float / half float)
  function target(w, h, numbers) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const f = numbers ? gl.NEAREST : gl.LINEAR;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, numbers ? numType : gl.UNSIGNED_BYTE, null);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fb, w, h, ok };
  }

  function free(t) { if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); } }

  // can this graphics card draw into pictures of decimal numbers? (tries half float, then float)
  function findNumberType() {
    const tries = [];
    if (gl.getExtension('OES_texture_half_float') && gl.getExtension('EXT_color_buffer_half_float')) tries.push(gl.getExtension('OES_texture_half_float').HALF_FLOAT_OES);
    if (gl.getExtension('OES_texture_float')) { gl.getExtension('WEBGL_color_buffer_float'); tries.push(gl.FLOAT); }
    for (const t of tries) {
      numType = t;
      const probe = target(4, 4, true);
      const ok = probe.ok;
      free(probe);
      if (ok) return true;
    }
    return false;
  }

  function init(glContext, compile) {
    gl = glContext;
    levels = null;                 // pictures from an older graphics context are gone
    lastKey = null;
    try {
      if (!findNumberType()) { supported = false; return false; }
      progs = {
        down: program(compile, FS_DOWN, 'flow-down', ['uSrc', 'uStep']),
        match: program(compile, FS_MATCH, 'flow-match', ['uPrev', 'uCur', 'uGuess', 'uHasGuess', 'uTexel', 'uRadius']),
        smooth: program(compile, FS_SMOOTH, 'flow-smooth', ['uFlow', 'uTexel'])
      };
      supported = true;
    } catch (e) {
      supported = false;
    }
    return supported;
  }

  function makeLevels(aspect) {
    if (levels) {
      levels.grey.forEach((pair) => { free(pair[0]); free(pair[1]); });
      levels.flow.forEach(free);
      free(levels.out);
    }
    const w4 = BASE_W;
    const h4 = Math.max(16, Math.round(BASE_W / aspect));
    const size = [[w4, h4], [Math.max(8, w4 >> 1), Math.max(8, h4 >> 1)], [Math.max(4, w4 >> 2), Math.max(4, h4 >> 2)]];
    levels = {
      size,
      grey: size.map(([w, h]) => [target(w, h, false), target(w, h, false)]),   // [previous picture, current picture] at each size
      flow: size.map(([w, h]) => target(w, h, true)),
      out: target(size[0][0], size[0][1], true)
    };
    lastKey = null;
    lastAspect = aspect;
  }

  function pass(prog, fb, w, h) {
    gl.useProgram(prog.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.viewport(0, 0, w, h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  const bindTex = (unit, tex) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); };

  // prevTex / curTex = the two video pictures, aspect = their shape, key = names this pair (the same key = the same pair,
  // so the answer from last time is reused). Returns { tex, w, h } (the movement picture) or null.
  function compute(prevTex, curTex, aspect, key) {
    if (!supported || !prevTex || !curTex || !(aspect > 0)) return null;
    if (!levels || Math.abs(aspect - lastAspect) > 0.001) makeLevels(aspect);
    if (levels.flow.some((t) => !t.ok) || !levels.out.ok) return null;
    if (key !== undefined && key === lastKey) return { tex: levels.out.tex, w: levels.out.w, h: levels.out.h };
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);

    // 1. shrink both pictures: video -> 1/4 -> 1/8 -> 1/16
    [[prevTex, 0], [curTex, 1]].forEach(([src, which]) => {
      let from = src;
      for (let l = 0; l < 3; l++) {
        const [w, h] = levels.size[l];
        gl.useProgram(progs.down.p);
        bindTex(0, from);
        gl.uniform1i(progs.down.uSrc, 0);
        gl.uniform2f(progs.down.uStep, 1 / w / 3, 1 / h / 3);
        pass(progs.down, levels.grey[l][which].fb, w, h);
        from = levels.grey[l][which].tex;
      }
    });

    // 2 + 3. find the movement on the smallest picture, then fine-tune it on the two bigger ones
    for (let l = 2; l >= 0; l--) {
      const [w, h] = levels.size[l];
      gl.useProgram(progs.match.p);
      bindTex(0, levels.grey[l][0].tex);
      bindTex(1, levels.grey[l][1].tex);
      gl.uniform1i(progs.match.uPrev, 0);
      gl.uniform1i(progs.match.uCur, 1);
      if (l < 2) {
        bindTex(2, levels.flow[l + 1].tex);
        gl.uniform1i(progs.match.uGuess, 2);
        gl.uniform1f(progs.match.uHasGuess, 1);
      } else {
        gl.uniform1i(progs.match.uGuess, 2);
        gl.uniform1f(progs.match.uHasGuess, 0);
      }
      gl.uniform2f(progs.match.uTexel, 1 / w, 1 / h);
      gl.uniform1f(progs.match.uRadius, l === 2 ? 4 : 2);
      pass(progs.match, levels.flow[l].fb, w, h);
    }

    // 4. smooth it
    const [w0, h0] = levels.size[0];
    gl.useProgram(progs.smooth.p);
    bindTex(0, levels.flow[0].tex);
    gl.uniform1i(progs.smooth.uFlow, 0);
    gl.uniform2f(progs.smooth.uTexel, 1 / w0, 1 / h0);
    pass(progs.smooth, levels.out.fb, w0, h0);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
    lastKey = key === undefined ? null : key;
    return { tex: levels.out.tex, w: w0, h: h0 };
  }

  return { init, compute, get supported() { return supported; } };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = OpticalFlow;
