// ===================== Arsis Studio: effects, filters, transitions =====================
// Every entry below is a "fragment shader": a tiny program that runs on your GPU for every
// pixel of every frame and decides that pixel's color.
//
//   uTex    = the picture so far (for a transition: the clip that is leaving)
//   uTex2   = transitions only: the clip that is coming in
//   uAmount = the intensity slider, 0.0 to 1.0
//   uTime   = seconds since the effect started (so a punch lands right when the effect begins)
//   uDir    = transitions only: +1 while leaving a clip, -1 while entering the next clip
//   uP      = up to 4 settings of the effect (listed in its "params"), in that order. Shown as sliders in Settings.
//   uRes    = picture size in pixels
//   vUv     = where this pixel sits in the picture (0 to 1, bottom-left is 0,0)
//
// To add your own effect: copy one block, change the id and the name, change the code in main().

const SHADER_HEAD = `
  precision highp float;
  uniform sampler2D uTex;
  uniform sampler2D uTex2;
  uniform float uTime;
  uniform float uAmount;
  uniform float uDir;
  uniform vec4 uP;
  uniform vec2 uRes;
  uniform float uLen;     // effects and filters: how long the block lasts, in seconds (0 when it does not apply)
  varying vec2 vUv;

  // turns every colour around the colour wheel by a angle (radians). The brightness stays the same, so it never flickers.
  const mat3 YIQ_FROM_RGB = mat3(0.299, 0.596, 0.211, 0.587, -0.274, -0.523, 0.114, -0.322, 0.312);
  const mat3 RGB_FROM_YIQ = mat3(1.0, 1.0, 1.0, 0.956, -0.272, -1.106, 0.621, -0.647, 1.703);
  vec3 hueRot(vec3 c, float a) {
    vec3 y = YIQ_FROM_RGB * c;
    float s = sin(a);
    float k = cos(a);
    y.yz = vec2(y.y * k - y.z * s, y.y * s + y.z * k);
    return RGB_FROM_YIQ * y;
  }
  // the rainbow: x from 0 to 1 goes red, orange, yellow, green, blue, indigo, violet
  vec3 spectrum(float x) { return clamp(abs(mod(x * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }

  float rand(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
  float rand2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

  vec2 rot2(vec2 p, float a) {
    float s = sin(a);
    float c = cos(a);
    return vec2(p.x * c - p.y * s, p.x * s + p.y * c);
  }

  // blur = average of 17 samples spread in a circle around the pixel
  vec3 blurSampleTex(sampler2D tex, vec2 uv, float radius) {
    vec3 sum = texture2D(tex, uv).rgb;
    for (int i = 0; i < 16; i++) {
      float fi = float(i);
      float ang = fi * 2.39996;
      float r = sqrt((fi + 1.0) / 16.0) * radius;
      vec2 off = vec2(cos(ang) * r * uRes.y / uRes.x, sin(ang) * r);
      sum += texture2D(tex, uv + off).rgb;
    }
    return sum / 17.0;
  }
  vec3 blurSample(vec2 uv, float radius) { return blurSampleTex(uTex, uv, radius); }

  // the clip that is leaving (A) and the clip that is coming in (B), for transitions
  vec3 texA(vec2 uv) { return texture2D(uTex, uv).rgb; }
  vec3 texB(vec2 uv) { return texture2D(uTex2, uv).rgb; }

  // keeps a picture position inside the picture by mirroring it at the edges, so a picture that is
  // zoomed out or pushed aside has no smeared border
  vec2 mirrorUv(vec2 uv) { return 1.0 - abs(1.0 - mod(uv, 2.0)); }
  vec3 texAm(vec2 uv) { return texture2D(uTex, mirrorUv(uv)).rgb; }
  vec3 texBm(vec2 uv) { return texture2D(uTex2, mirrorUv(uv)).rgb; }

  // smooth random value (0 to 1) that changes gently from place to place
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(rand2(i), rand2(i + vec2(1.0, 0.0)), f.x),
               mix(rand2(i + vec2(0.0, 1.0)), rand2(i + vec2(1.0, 1.0)), f.x), f.y);
  }

  float lumaPx(vec2 uv) { return dot(texture2D(uTex, uv).rgb, vec3(0.299, 0.587, 0.114)); }

  // how strong an edge is at this spot (0 = flat colour, bigger = a sharp edge)
  float sobelEdge(vec2 uv, float scale) {
    vec2 px = scale / uRes;
    float tl = lumaPx(uv + vec2(-px.x, px.y));
    float t  = lumaPx(uv + vec2(0.0, px.y));
    float tr = lumaPx(uv + vec2(px.x, px.y));
    float l  = lumaPx(uv + vec2(-px.x, 0.0));
    float r  = lumaPx(uv + vec2(px.x, 0.0));
    float bl = lumaPx(uv + vec2(-px.x, -px.y));
    float b  = lumaPx(uv + vec2(0.0, -px.y));
    float br = lumaPx(uv + vec2(px.x, -px.y));
    float gx = -tl - 2.0 * l - bl + tr + 2.0 * r + br;
    float gy = -tl - 2.0 * t - tr + bl + 2.0 * b + br;
    return length(vec2(gx, gy));
  }

  // goes past 1 and settles back (a bounce)
  float easeOutBack(float x) {
    float c1 = 1.70158;
    float y = x - 1.0;
    return 1.0 + (c1 + 1.0) * y * y * y + c1 * y * y;
  }

  // speed lines: averages the picture along the line toward the centre. zoom = how big, strength = how long the lines are
  vec3 zoomBlurTex(sampler2D tex, vec2 uv, float zoom, float strength) {
    vec2 c = uv - 0.5;
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 12; i++) {
      float k = float(i) / 11.0;
      sum += texture2D(tex, mirrorUv(0.5 + c / (zoom * (1.0 + strength * k)))).rgb;
    }
    return sum / 12.0;
  }
`;

// a real 3D flip: the picture is a card that turns around its middle (seen with perspective, so the near edge grows and the
// far edge shrinks). The clip that is leaving is on the front, the clip that is coming in is on the back.
// sideways = false: the card turns around a vertical line (left-right flip). sideways = true: around a horizontal line (up-down flip).
function flip3dShader(upDown) {
  const a = upDown ? 'p.y' : 'p.x';
  const b = upDown ? 'p.x' : 'p.y';
  const ca = upDown ? '1.0' : 'asp';
  const cb = upDown ? 'asp' : '1.0';
  // back to texture coordinates (x, y) from (across the turning line, along it)
  const front = upDown ? 'vec2(tb, ta)' : 'vec2(ta, tb)';
  const back = upDown ? 'vec2(tb, 1.0 - ta)' : 'vec2(1.0 - ta, tb)';
  return `
        void main() {
          float asp = uRes.x / uRes.y;
          float th = clamp(uAmount, 0.0, 1.0);
          th = th * th * (3.0 - 2.0 * th) * 3.14159265;     // eases in and out, 0 to half a turn
          float D = 2.4;                                    // how far the camera is (smaller = stronger perspective)
          vec2 p = (vUv - 0.5) * vec2(asp, 1.0);            // the picture in "heights", centred
          float zoom = 1.0 - 0.12 * sin(th);                // the card pulls back a little while it turns
          float a = (${a}) / zoom;
          float b = (${b}) / zoom;
          float c = cos(th);
          float s = sin(th);
          float den = D * c - a * s;
          float t = D * c / (abs(den) < 0.0001 ? 0.0001 : den);
          float u = t * a * c + (D * t - D) * s;            // where on the card this pixel lands
          float v = t * b;
          float ta = u / (${ca}) + 0.5;
          float tb = v / (${cb}) + 0.5;
          float d = min(min(ta, 1.0 - ta) * (${ca}), min(tb, 1.0 - tb) * (${cb}));
          float inside = smoothstep(0.0, 2.0 / uRes.y, d) * step(0.0, t);

          vec3 face = c >= 0.0 ? texA(clamp(${front}, 0.0, 1.0)) : texB(clamp(${back}, 0.0, 1.0));
          float light = mix(0.30, 1.0, pow(abs(c), 0.55));  // the card gets darker the more edge-on it is
          // behind the card: dark, with a soft glow of the clip that is coming in
          vec3 back0 = vec3(0.025) + 0.10 * texB(vUv) * sin(th);
          gl_FragColor = vec4(mix(back0, face * light, inside), 1.0);
        }
      `;
}

// a fast slide with motion blur. The two clips sit one after the other on a strip and the picture rushes along it.
// axis = 'x' or 'y'. sign +1 = the picture travels to the left (x) or down (y), -1 = to the right (x) or up (y)
function swooshShader(axis, sign) {
  const mk = (s) => (axis === 'x' ? `vec2(${s}, vUv.y)` : `vec2(vUv.x, ${s})`);
  const pick = sign > 0
    ? `float s = vUv.${axis} + q + k * blur;
        vec3 c = s < 1.0 ? texA(${mk('max(s, 0.0)')}) : texB(${mk('min(s - 1.0, 1.0)')});`
    : `float s = vUv.${axis} - q - k * blur;
        vec3 c = s >= 0.0 ? texA(${mk('min(s, 1.0)')}) : texB(${mk('max(s + 1.0, 0.0)')});`;
  return `
    void main() {
      float p = uAmount;
      float q = p < 0.5 ? 4.0 * p * p * p : 1.0 - pow(2.0 - 2.0 * p, 3.0) * 0.5;   // slow, then fast in the middle, then slow
      float blur = sin(p * 3.14159) * 0.12;                                          // motion blur is strongest when it is fastest
      vec3 sum = vec3(0.0);
      for (int i = 0; i < 12; i++) {
        float k = float(i) / 11.0 - 0.5;
        ${pick}
        sum += c;
      }
      gl_FragColor = vec4(sum / 12.0, 1.0);
    }
  `;
}

// a whip pan: the camera whips sideways (or up / down) onto the next clip. Quicker and blurrier than a swoosh:
// almost nothing happens at the start and end, and everything happens in the middle.
function whipShader(axis, sign) {
  const mk = (s) => (axis === 'x' ? `vec2(${s}, vUv.y)` : `vec2(vUv.x, ${s})`);
  const pick = sign > 0
    ? `float s = vUv.${axis} + q + k * blur;
        vec3 c = s < 1.0 ? texA(${mk('max(s, 0.0)')}) : texB(${mk('min(s - 1.0, 1.0)')});`
    : `float s = vUv.${axis} - q - k * blur;
        vec3 c = s >= 0.0 ? texA(${mk('min(s, 1.0)')}) : texB(${mk('max(s + 1.0, 0.0)')});`;
  return `
    void main() {
      float p = uAmount;
      float q = p < 0.5 ? 16.0 * p * p * p * p * p : 1.0 - pow(-2.0 * p + 2.0, 5.0) * 0.5;      // very slow, very fast, very slow
      float blur = pow(sin(p * 3.14159), 1.4) * 0.3;                                              // long blur at full speed
      vec3 sum = vec3(0.0);
      for (int i = 0; i < 16; i++) {
        float k = float(i) / 15.0 - 0.5;
        ${pick}
        sum += c;
      }
      sum /= 16.0;
      sum *= 1.0 + 0.18 * sin(p * 3.14159);                                                       // a little extra light at full speed
      gl_FragColor = vec4(sum, 1.0);
    }
  `;
}

// a filter only has to say how a color changes: c = original color, g = brightness
function filterShader(grade) {
  return `
    void main() {
      vec3 c = texture2D(uTex, vUv).rgb;
      float g = dot(c, vec3(0.299, 0.587, 0.114));
      vec3 graded = c;
      ${grade}
      gl_FragColor = vec4(mix(c, clamp(graded, 0.0, 1.0), uAmount), 1.0);
    }
  `;
}

// the groups in the Effects tab (the order here is the order they are shown)
const EFFECT_GROUPS = [
  { id: 'all', name: 'All' },
  { id: 'glitch', name: 'Glitch' },
  { id: 'cinematic', name: 'Cinematic' },
  { id: 'retro', name: 'Retro' },
  { id: 'hype', name: 'Hype' },
  { id: 'soft', name: 'Soft' },
  { id: 'atmos', name: 'Atmosphere' },
  { id: 'flow', name: 'Flowstate' }
];

const LIBRARY = {
  // ---------------- EFFECTS ----------------
  effect: [
    {
      id: 'rgbsplit', name: 'RGB Split', group: 'glitch',
      body: `
        void main() {
          // cut the picture into 24 strips, 8 times a second a few random strips jump sideways
          float strip = floor(vUv.y * 24.0);
          float r = rand(strip + floor(uTime * 8.0) * 31.0);
          float burst = step(0.88, r);
          float push = burst * (r - 0.94) * uAmount * 0.6;
          vec2 uv = vec2(vUv.x + push, vUv.y);

          // red is read from the right, blue from the left, so the colors stop lining up
          float shift = uAmount * 0.02 + burst * uAmount * 0.02;
          float red   = texture2D(uTex, uv + vec2(shift, 0.0)).r;
          float green = texture2D(uTex, uv).g;
          float blue  = texture2D(uTex, uv - vec2(shift, 0.0)).b;
          gl_FragColor = vec4(red, green, blue, 1.0);
        }
      `
    },
    {
      id: 'vhs', name: 'VHS', group: 'retro',
      body: `
        void main() {
          float a = uAmount;

          // every row wobbles left/right by a tiny random amount
          float row = floor(vUv.y * 240.0);
          float wobble = (rand(row + floor(uTime * 12.0) * 17.0) - 0.5) * 0.006 * a;
          wobble += sin(vUv.y * 30.0 + uTime * 2.0) * 0.002 * a;

          // a "bad tracking" band that scrolls across the screen
          float bandPos = fract(1.0 - uTime * 0.12);
          float band = 1.0 - smoothstep(0.0, 0.08, abs(vUv.y - bandPos));
          wobble += band * 0.03 * a * sin(vUv.y * 300.0 + uTime * 40.0);

          vec2 uv = vec2(vUv.x + wobble, vUv.y);

          // color bleeding
          float bleed = 0.004 * a;
          vec3 col = vec3(
            texture2D(uTex, uv + vec2(bleed, 0.0)).r,
            texture2D(uTex, uv).g,
            texture2D(uTex, uv - vec2(bleed, 0.0)).b
          );

          // scanlines, noise, slightly faded colors
          float scan = 0.5 + 0.5 * sin(vUv.y * 240.0 * 6.28318);
          col *= 1.0 - 0.18 * a * scan;
          col += (rand2(vUv * 800.0 + uTime) - 0.5) * 0.12 * a;
          float grey = dot(col, vec3(0.299, 0.587, 0.114));
          col = mix(col, vec3(grey), 0.15 * a);

          gl_FragColor = vec4(col + band * 0.08 * a, 1.0);
        }
      `
    },
    {
      id: 'zoompunch', name: 'Zoom Punch', group: 'hype', thumbTime: 0.05,
      hint: 'Set the BPM of your music to land the punches on the beat. The first punch lands when the effect starts.',
      params: [
        { id: 'bpm', name: 'Beats per minute', min: 40, max: 240, step: 1, def: 120, unit: ' BPM' },
        { id: 'zoom', name: 'Punch size', min: 0, max: 100, step: 1, def: 30, unit: '%', scale: 0.01 },
        { id: 'snap', name: 'Snap back', min: 1, max: 10, step: 0.5, def: 4, unit: 'x' },
        { id: 'split', name: 'Color split', min: 0, max: 100, step: 1, def: 40, unit: '%', scale: 0.01 }
      ],
      body: `
        void main() {
          // one punch per beat (uP.x = beats per minute), the first one lands exactly when the effect starts
          float beat = fract(uTime * uP.x / 60.0);
          float punch = pow(1.0 - beat, uP.z);           // uP.z: how fast it snaps back (higher = sharper)

          float zoom = 1.0 + punch * uP.y * uAmount;     // uP.y: how far it zooms in
          vec2 uv = (vUv - 0.5) / zoom + 0.5;

          float shift = punch * 0.03 * uP.w * uAmount;   // uP.w: how far red and blue split apart
          vec3 col = vec3(
            texture2D(uTex, uv + vec2(shift, 0.0)).r,
            texture2D(uTex, uv).g,
            texture2D(uTex, uv - vec2(shift, 0.0)).b
          );
          gl_FragColor = vec4(col, 1.0);
        }
      `
    },
    {
      id: 'colorflash', name: 'Color Flash', group: 'hype', thumbTime: 0.05,
      hint: 'Set the BPM of your music to flash on the beat.',
      params: [
        { id: 'bpm', name: 'Beats per minute', min: 40, max: 240, step: 1, def: 120, unit: ' BPM' },
        { id: 'snap', name: 'Fade out', min: 1, max: 10, step: 0.5, def: 5, unit: 'x' },
        { id: 'color', name: 'Color strength', min: 0, max: 100, step: 1, def: 80, unit: '%', scale: 0.01 }
      ],
      body: `
        void main() {
          float beat = fract(uTime * uP.x / 60.0);
          float flash = pow(1.0 - beat, uP.y) * uAmount;

          // a new color on every beat
          float idx = floor(uTime * uP.x / 60.0);
          vec3 tint = 0.5 + 0.5 * cos(6.28318 * (idx * 0.23 + vec3(0.0, 0.33, 0.67)));

          vec3 col = texture2D(uTex, vUv).rgb;
          col = col + tint * flash * uP.z;
          col = mix(col, col * tint * 1.6, flash * 0.4);
          gl_FragColor = vec4(col, 1.0);
        }
      `
    },
    {
      id: 'shake', name: 'Shake', group: 'hype',
      body: `
        void main() {
          // 30 times a second the picture jumps to a new random spot
          float t = floor(uTime * 30.0);
          vec2 off = vec2(rand(t) - 0.5, rand(t + 19.0) - 0.5) * 0.04 * uAmount;

          // zoom in a little so the edges never show
          float zoom = 1.0 + 0.08 * uAmount;
          vec2 uv = (vUv - 0.5) / zoom + 0.5 + off;
          gl_FragColor = texture2D(uTex, uv);
        }
      `
    },
    {
      id: 'grain', name: 'Film Grain', group: 'cinematic',
      body: `
        void main() {
          vec3 col = texture2D(uTex, vUv).rgb;

          float grain = rand2(vUv * 900.0 + floor(uTime * 24.0)) - 0.5;
          col += grain * 0.3 * uAmount;

          // darker toward the edges
          float d = distance(vUv, vec2(0.5));
          float vignette = 1.0 - smoothstep(0.25, 0.85, d);
          col *= mix(1.0, vignette, 0.85 * uAmount);

          col *= vec3(1.0 + 0.06 * uAmount, 1.0, 1.0 - 0.06 * uAmount);
          gl_FragColor = vec4(col, 1.0);
        }
      `
    },
    {
      id: 'blur', name: 'Blur', group: 'soft',
      body: `
        void main() {
          gl_FragColor = vec4(blurSample(vUv, uAmount * 0.04), 1.0);
        }
      `
    },
    {
      id: 'pixelate', name: 'Pixelate', group: 'glitch',
      body: `
        void main() {
          // fewer, bigger squares as intensity goes up
          float cells = mix(240.0, 14.0, uAmount);
          vec2 grid = vec2(cells, cells * uRes.y / uRes.x);
          vec2 uv = (floor(vUv * grid) + 0.5) / grid;
          gl_FragColor = texture2D(uTex, uv);
        }
      `
    },
    {
      id: 'mirror', name: 'Mirror', group: 'hype',
      hint: 'Above 50% it also mirrors top and bottom.',
      body: `
        void main() {
          vec2 uv = vUv;
          uv.x = 0.5 - abs(vUv.x - 0.5);
          if (uAmount > 0.5) uv.y = 0.5 - abs(vUv.y - 0.5);
          gl_FragColor = texture2D(uTex, uv);
        }
      `
    },
    {
      id: 'wave', name: 'Wave', group: 'glitch',
      body: `
        void main() {
          vec2 uv = vUv;
          uv.x += sin(vUv.y * 22.0 + uTime * 6.0) * 0.025 * uAmount;
          uv.y += sin(vUv.x * 18.0 + uTime * 5.0) * 0.015 * uAmount;
          gl_FragColor = texture2D(uTex, uv);
        }
      `
    },
    {
      id: 'invert', name: 'Invert', group: 'glitch',
      body: `
        void main() {
          vec3 c = texture2D(uTex, vUv).rgb;
          gl_FragColor = vec4(mix(c, 1.0 - c, uAmount), 1.0);
        }
      `
    },
    {
      id: 'strobe', name: 'Strobe', group: 'glitch', thumbTime: 0.1,
      body: `
        void main() {
          vec3 c = texture2D(uTex, vUv).rgb;
          float on = step(0.5, fract(uTime * 8.0));
          gl_FragColor = vec4(mix(c, vec3(1.0), on * uAmount * 0.85), 1.0);
        }
      `
    },
    {
      id: 'softfade', name: 'Soft fade in-out', group: 'soft', thumbTime: 0.05,
      defaults: { fadeIn: 0, fadeOut: 0 },
      hint: 'The picture eases in softly at the start of the block and eases out at the end (to black, or to white). Turn on "Also apply to the lyrics and text" to fade them too.',
      params: [
        { id: 'len', name: 'Fade time', min: 0.1, max: 3, step: 0.1, def: 0.8, unit: 's' },
        { id: 'to', name: 'Fade to (black to white)', min: 0, max: 100, step: 1, def: 0, unit: '%', scale: 0.01 }
      ],
      body: `
        void main() {
          vec3 c = texture2D(uTex, vUv).rgb;
          float len = max(uLen, 0.2);
          float d = clamp(uP.x, 0.05, len * 0.5);
          float k = smoothstep(0.0, d, uTime) * smoothstep(0.0, d, len - uTime);
          gl_FragColor = vec4(mix(c, vec3(uP.y), (1.0 - k) * uAmount), 1.0);
        }
      `
    },
    {
      id: 'glow', name: 'Glow', group: 'soft',
      body: `
        void main() {
          vec3 c = texture2D(uTex, vUv).rgb;
          vec3 b = blurSample(vUv, 0.03);
          vec3 bright = max(b - 0.45, 0.0);
          gl_FragColor = vec4(c + bright * 2.2 * uAmount + b * 0.15 * uAmount, 1.0);
        }
      `
    },
    {
      id: 'spin', name: 'Spin', group: 'hype',
      body: `
        void main() {
          float ang = sin(uTime * 2.5) * 0.5 * uAmount;
          float zoom = 1.0 + 0.35 * uAmount;
          float aspect = uRes.x / uRes.y;
          vec2 p = vUv - 0.5;
          p.x *= aspect;
          p = rot2(p, ang) / zoom;
          p.x /= aspect;
          gl_FragColor = texture2D(uTex, p + 0.5);
        }
      `
    },

    // ===== new in v0.4 =====
    {
      id: 'chroma', name: 'Chromatic Aberration', group: 'glitch',
      body: `
        void main() {
          // the 3 colors drift apart more and more toward the edges, like a cheap lens
          vec2 dir = vUv - 0.5;
          vec2 off = dir * uAmount * 0.08 * (0.3 + length(dir) * 1.4);
          float r = texture2D(uTex, vUv + off).r;
          float g = texture2D(uTex, vUv).g;
          float b = texture2D(uTex, vUv - off).b;
          gl_FragColor = vec4(r, g, b, 1.0);
        }
      `
    },
    {
      id: 'fisheye', name: 'Fisheye', group: 'hype',
      body: `
        void main() {
          // bends the picture outward like a wide fisheye lens
          vec2 p = (vUv - 0.5) * 2.0;
          float r2 = dot(p, p);
          float k = uAmount * 0.7;
          p = p * (1.0 + k * r2) / (1.0 + k);
          gl_FragColor = texture2D(uTex, p * 0.5 + 0.5);
        }
      `
    },
    {
      id: 'zoomblur', name: 'Zoom Blur', group: 'hype',
      body: `
        void main() {
          // smears the picture outward from the center, like flying forward
          vec2 dir = vUv - 0.5;
          vec3 sum = vec3(0.0);
          for (int i = 0; i < 12; i++) {
            float t = float(i) / 11.0;
            float s = 1.0 - t * 0.25 * uAmount;
            sum += texture2D(uTex, 0.5 + dir * s).rgb;
          }
          gl_FragColor = vec4(sum / 12.0, 1.0);
        }
      `
    },
    {
      id: 'whip', name: 'Whip Pan', group: 'hype', thumbTime: 0.5,
      body: `
        void main() {
          // sideways motion blur that swells and fades once per second, like a fast camera whip
          float pulse = pow(0.5 + 0.5 * sin(uTime * 6.28318 - 1.5708), 4.0);
          float len = (0.03 + 0.14 * pulse) * uAmount;
          vec3 sum = vec3(0.0);
          for (int i = 0; i < 14; i++) {
            float t = float(i) / 13.0 - 0.5;
            sum += texture2D(uTex, vUv + vec2(t * len, 0.0)).rgb;
          }
          gl_FragColor = vec4(sum / 14.0, 1.0);
        }
      `
    },
    {
      id: 'camflash', name: 'Camera Flash', group: 'hype', thumbTime: 0.12,
      body: `
        void main() {
          vec3 c = texture2D(uTex, vUv).rgb;
          // a bright pop once per second that fades out fast
          float f = pow(1.0 - fract(uTime), 8.0) * uAmount;
          vec3 col = mix(c, vec3(1.0), clamp(f * 1.4, 0.0, 1.0));
          col += f * 0.25;
          gl_FragColor = vec4(col, 1.0);
        }
      `
    },
    {
      id: 'duotone', name: 'Duotone', group: 'retro',
      body: `
        void main() {
          vec3 c = texture2D(uTex, vUv).rgb;
          float g = dot(c, vec3(0.299, 0.587, 0.114));
          // dark parts become deep purple, bright parts become warm orange
          vec3 shadow = vec3(0.10, 0.04, 0.30);
          vec3 light = vec3(1.0, 0.60, 0.40);
          vec3 duo = mix(shadow, light, smoothstep(0.05, 0.95, g));
          gl_FragColor = vec4(mix(c, duo, uAmount), 1.0);
        }
      `
    },
    {
      id: 'halftone', name: 'Halftone', group: 'retro',
      body: `
        void main() {
          vec3 orig = texture2D(uTex, vUv).rgb;
          // the picture is rebuilt from dots: bigger dot = brighter spot
          float cells = 70.0;
          vec2 grid = vec2(cells, cells * uRes.y / uRes.x);
          vec2 center = (floor(vUv * grid) + 0.5) / grid;
          vec3 c = texture2D(uTex, center).rgb;
          float g = dot(c, vec3(0.299, 0.587, 0.114));
          float d = length(fract(vUv * grid) - 0.5);
          float radius = sqrt(g) * 0.72;
          float dotMask = 1.0 - smoothstep(radius - 0.1, radius, d);
          gl_FragColor = vec4(mix(orig, c * dotMask * 1.2, uAmount), 1.0);
        }
      `
    },
    {
      id: 'posterize', name: 'Posterize', group: 'retro',
      body: `
        void main() {
          vec3 c = texture2D(uTex, vUv).rgb;
          // fewer and fewer shades per color as intensity goes up
          float levels = mix(16.0, 3.0, uAmount);
          vec3 p = floor(c * levels + 0.5) / levels;
          gl_FragColor = vec4(p, 1.0);
        }
      `
    },
    {
      id: 'sketch', name: 'Sketch', group: 'retro',
      body: `
        float lumAt(vec2 uv) {
          return dot(texture2D(uTex, uv).rgb, vec3(0.299, 0.587, 0.114));
        }

        void main() {
          vec3 orig = texture2D(uTex, vUv).rgb;
          // find the edges (where brightness changes fast) and draw them as ink on paper
          vec2 px = 1.5 / uRes;
          float tl = lumAt(vUv + vec2(-px.x, px.y));
          float t  = lumAt(vUv + vec2(0.0, px.y));
          float tr = lumAt(vUv + vec2(px.x, px.y));
          float l  = lumAt(vUv + vec2(-px.x, 0.0));
          float r  = lumAt(vUv + vec2(px.x, 0.0));
          float bl = lumAt(vUv + vec2(-px.x, -px.y));
          float b  = lumAt(vUv + vec2(0.0, -px.y));
          float br = lumAt(vUv + vec2(px.x, -px.y));
          float gx = -tl - 2.0 * l - bl + tr + 2.0 * r + br;
          float gy = -tl - 2.0 * t - tr + bl + 2.0 * b + br;
          float edge = clamp(length(vec2(gx, gy)) * 3.0, 0.0, 1.0);
          vec3 paper = vec3(0.96, 0.95, 0.92);
          vec3 sketch = mix(paper, vec3(0.06), edge);
          gl_FragColor = vec4(mix(orig, sketch, uAmount), 1.0);
        }
      `
    },
    {
      id: 'letterbox', name: 'Letterbox', group: 'cinematic', thumbTime: 1.0,
      hint: 'Intensity = how thick the black bars are. They slide in when the effect starts.',
      body: `
        void main() {
          vec3 c = texture2D(uTex, vUv).rgb;
          float bar = uAmount * 0.18 * smoothstep(0.0, 0.4, uTime);
          float inside = step(bar, vUv.y) * step(vUv.y, 1.0 - bar);
          gl_FragColor = vec4(c * inside, 1.0);
        }
      `
    },
    {
      id: 'lensflare', name: 'Lens Flare', group: 'cinematic',
      body: `
        void main() {
          vec3 c = texture2D(uTex, vUv).rgb;
          float aspect = uRes.x / uRes.y;

          // a bright light that drifts slowly across the top of the picture
          vec2 src = vec2(mix(0.15, 0.85, 0.5 + 0.5 * sin(uTime * 0.6)), 0.75);
          vec2 d = vUv - src;
          d.x *= aspect;
          float glow = exp(-length(d) * 7.0);
          float streak = exp(-abs(d.y) * 70.0) * exp(-abs(d.x) * 2.5);   // the long horizontal streak

          // a ghost ring on the opposite side of the picture
          vec2 dg = vUv - (vec2(1.0) - src);
          dg.x *= aspect;
          float q = (length(dg) - 0.12) * 22.0;
          float ghost = exp(-q * q);

          vec3 flare = vec3(1.0, 0.85, 0.6) * glow + vec3(0.5, 0.7, 1.0) * streak * 0.6 + vec3(0.9, 0.5, 1.0) * ghost * 0.35;
          gl_FragColor = vec4(c + flare * uAmount * 1.4, 1.0);
        }
      `
    },
    {
      id: 'lightleak', name: 'Light Leak', group: 'cinematic',
      body: `
        void main() {
          vec3 c = texture2D(uTex, vUv).rgb;
          // two soft patches of warm and pink light that drift around
          float t = uTime * 0.35;
          vec2 p1 = vec2(0.15 + 0.25 * sin(t), 0.25 + 0.2 * cos(t * 1.3));
          vec2 p2 = vec2(0.85 - 0.2 * sin(t * 0.8), 0.8 - 0.2 * cos(t));
          float l1 = 1.0 - smoothstep(0.0, 0.9, distance(vUv, p1));
          float l2 = 1.0 - smoothstep(0.0, 0.8, distance(vUv, p2));
          vec3 warm = mix(vec3(1.0, 0.30, 0.08), vec3(1.0, 0.80, 0.30), vUv.y);
          vec3 pink = vec3(1.0, 0.25, 0.55);
          vec3 add = (warm * l1 * l1 + pink * l2 * l2 * 0.8) * uAmount;
          // "screen" blend: only ever makes the picture brighter
          gl_FragColor = vec4(1.0 - (1.0 - c) * (1.0 - clamp(add, 0.0, 1.0)), 1.0);
        }
      `
    },
    {
      id: 'tiltshift', name: 'Tilt-Shift', group: 'soft',
      body: `
        void main() {
          // sharp stripe across the middle, blurry above and below: makes things look like a tiny model
          float d = abs(vUv.y - 0.5);
          float amt = smoothstep(0.1, 0.45, d) * uAmount * 0.05;
          vec3 col = blurSample(vUv, amt);
          float g = dot(col, vec3(0.299, 0.587, 0.114));
          col = mix(vec3(g), col, 1.0 + 0.3 * uAmount);
          gl_FragColor = vec4(col, 1.0);
        }
      `
    }
    ,
    {
      id: 'slicecut', name: 'Slice Glitch', group: 'glitch', thumbTime: 0.3,
      body: `
        void main() {
          // bands of the picture jump sideways and split into colours, 10 times a second
          float t = floor(uTime * 10.0);
          float band = floor(vUv.y * 14.0 + rand(t) * 9.0);
          float on = step(0.62, rand(band * 1.7 + t * 5.3));
          float push = (rand(band * 3.1 + t) - 0.5) * 0.3 * on * uAmount;
          vec2 uv = vec2(vUv.x + push, vUv.y);
          float s = 0.012 * uAmount * on;
          gl_FragColor = vec4(texture2D(uTex, uv + vec2(s, 0.0)).r, texture2D(uTex, uv).g, texture2D(uTex, uv - vec2(s, 0.0)).b, 1.0);
        }
      `
    }
    ,
    {
      id: 'displace', name: 'Block Shift', group: 'glitch', thumbTime: 0.3,
      body: `
        void main() {
          // random blocks of the picture jump to the wrong place
          float t = floor(uTime * 8.0);
          vec2 cell = floor(vUv * vec2(10.0, 18.0));
          float on = step(0.86, rand2(cell + t));
          vec2 off = vec2(rand2(cell + t + 3.0) - 0.5, rand2(cell + t + 7.0) - 0.5) * 0.18 * on * uAmount;
          gl_FragColor = vec4(texture2D(uTex, vUv + off).rgb, 1.0);
        }
      `
    }
    ,
    {
      id: 'static', name: 'TV Static', group: 'glitch', thumbTime: 0.2,
      body: `
        void main() {
          // bursts of TV noise and a few white bars
          vec3 col = texture2D(uTex, vUv).rgb;
          float burst = step(0.55, rand(floor(uTime * 12.0)));
          float n = rand2(vUv * uRes * 0.5 + fract(uTime) * 91.0);
          float bar = step(0.985, rand(floor(vUv.y * 40.0) + floor(uTime * 20.0))) * 0.5;
          col = mix(col, vec3(n), (0.18 * burst + bar) * uAmount);
          gl_FragColor = vec4(col, 1.0);
        }
      `
    }
    ,
    {
      id: 'flicker', name: 'Flicker', group: 'glitch', thumbTime: 0.2,
      body: `
        void main() {
          // the light stutters on and off like a broken bulb
          vec3 col = texture2D(uTex, vUv).rgb;
          float k = floor(uTime * 24.0);
          float drop = step(0.8, rand(k)) * (0.35 + 0.4 * rand(k + 4.0));
          col *= 1.0 - drop * uAmount;
          col += step(0.94, rand(k + 9.0)) * 0.18 * uAmount;
          gl_FragColor = vec4(col, 1.0);
        }
      `
    }
    ,
    {
      id: 'heartbeat', name: 'Heartbeat', group: 'hype', thumbTime: 0.1,
      body: `
        void main() {
          // a double thump: the picture swells twice and flushes red at the edges
          float b = fract(uTime * 1.1);
          float pulse = exp(-pow((b - 0.08) * 14.0, 2.0)) + 0.65 * exp(-pow((b - 0.26) * 14.0, 2.0));
          float zoom = 1.0 + pulse * 0.14 * uAmount;
          vec2 uv = (vUv - 0.5) / zoom + 0.5;
          vec3 col = texture2D(uTex, uv).rgb;
          float v = smoothstep(0.3, 0.85, length(vUv - 0.5));
          col = mix(col, col * vec3(1.0, 0.55, 0.55), v * pulse * uAmount);
          gl_FragColor = vec4(col, 1.0);
        }
      `
    }
    ,
    {
      id: 'kaleido', name: 'Kaleidoscope', group: 'hype',
      body: `
        void main() {
          // the picture is folded into 6 mirrored slices that slowly turn
          float aspect = uRes.x / uRes.y;
          vec2 pc = (vUv - 0.5) * vec2(aspect, 1.0);
          float r = length(pc);
          float a = atan(pc.y, pc.x) + uTime * 0.25;
          float seg = 6.28318 / 6.0;
          a = abs(mod(a, seg) - seg * 0.5);
          vec2 k = vec2(cos(a), sin(a)) * r;
          k.x /= aspect;
          vec3 kal = texture2D(uTex, clamp(0.5 + k, 0.0, 1.0)).rgb;
          gl_FragColor = vec4(mix(texture2D(uTex, vUv).rgb, kal, clamp(uAmount * 1.4, 0.0, 1.0)), 1.0);
        }
      `
    }
    ,
    {
      id: 'mirror4', name: 'Quad Mirror', group: 'hype',
      body: `
        void main() {
          // four mirrored copies of the picture, one in each corner
          vec2 uv = mix(vUv, abs(vUv * 2.0 - 1.0), clamp(uAmount * 1.6, 0.0, 1.0));
          gl_FragColor = vec4(texture2D(uTex, uv).rgb, 1.0);
        }
      `
    }
    ,
    {
      id: 'bulge', name: 'Bulge', group: 'hype',
      body: `
        void main() {
          // the middle of the picture swells out like a magnifying glass
          float aspect = uRes.x / uRes.y;
          vec2 c = (vUv - 0.5) * vec2(aspect, 1.0);
          float r = length(c);
          float f = 1.0 - uAmount * 0.9 * (1.0 - smoothstep(0.0, 0.6, r));
          gl_FragColor = vec4(texture2D(uTex, 0.5 + vec2(c.x / aspect, c.y) * f).rgb, 1.0);
        }
      `
    }
    ,
    {
      id: 'pinch', name: 'Pinch', group: 'hype',
      body: `
        void main() {
          // the middle of the picture is sucked inward
          float aspect = uRes.x / uRes.y;
          vec2 c = (vUv - 0.5) * vec2(aspect, 1.0);
          float r = length(c);
          float f = 1.0 + uAmount * 1.2 * (1.0 - smoothstep(0.0, 0.6, r));
          gl_FragColor = vec4(texture2D(uTex, 0.5 + vec2(c.x / aspect, c.y) * f).rgb, 1.0);
        }
      `
    }
    ,
    {
      id: 'ripple', name: 'Ripple', group: 'soft', thumbTime: 0.3,
      body: `
        void main() {
          // rings spread out from the centre like a drop in water
          float aspect = uRes.x / uRes.y;
          vec2 c = (vUv - 0.5) * vec2(aspect, 1.0);
          float d = length(c);
          vec2 dir = c / max(d, 0.0001);
          float w = sin(d * 38.0 - uTime * 7.0) * 0.012 * uAmount * (1.0 - 0.5 * smoothstep(0.0, 0.9, d));
          gl_FragColor = vec4(texture2D(uTex, vUv + vec2(dir.x / aspect, dir.y) * w).rgb, 1.0);
        }
      `
    }
    ,
    {
      id: 'swirl', name: 'Swirl', group: 'hype', thumbTime: 0.6,
      body: `
        void main() {
          // the middle twists one way, then the other
          float aspect = uRes.x / uRes.y;
          vec2 c = (vUv - 0.5) * vec2(aspect, 1.0);
          float r = length(c);
          float ang = uAmount * 2.4 * (1.0 - smoothstep(0.0, 0.7, r)) * sin(uTime * 1.5);
          vec2 q = rot2(c, ang);
          q.x /= aspect;
          gl_FragColor = vec4(texture2D(uTex, 0.5 + q).rgb, 1.0);
        }
      `
    }
    ,
    {
      id: 'doublevision', name: 'Double Vision', group: 'soft', thumbTime: 0.6,
      body: `
        void main() {
          // ghost copies drift around the picture
          vec2 off = vec2(sin(uTime * 3.0), cos(uTime * 2.3)) * 0.02 * uAmount;
          vec3 a = texture2D(uTex, vUv).rgb;
          vec3 b = texture2D(uTex, vUv + off + vec2(0.012 * uAmount, 0.0)).rgb;
          vec3 c = texture2D(uTex, vUv - off).rgb;
          gl_FragColor = vec4(mix(a, (a + b + c) / 3.0, clamp(uAmount * 1.6, 0.0, 1.0)), 1.0);
        }
      `
    }
    ,
    {
      id: 'heat', name: 'Heat Haze', group: 'atmos', thumbTime: 0.6,
      body: `
        void main() {
          // hot air: the picture wobbles and softens, more at the bottom
          float w = sin(vUv.y * 60.0 + uTime * 6.0) * 0.004 + sin(vUv.y * 23.0 - uTime * 4.0) * 0.003;
          vec2 uv = vUv + vec2(w * uAmount * (1.0 + 2.0 * (1.0 - vUv.y)), 0.0);
          gl_FragColor = vec4(blurSample(uv, 0.003 * uAmount), 1.0);
        }
      `
    }
    ,
    {
      id: 'filmdust', name: 'Old Film', group: 'retro', thumbTime: 0.3,
      body: `
        void main() {
          // flicker, scratches, dust and a warm black-and-white look
          float k = floor(uTime * 12.0);
          vec2 uv = vUv + vec2(rand(k) - 0.5, rand(k + 5.0) - 0.5) * 0.004 * uAmount;
          vec3 col = texture2D(uTex, uv).rgb;
          float g = dot(col, vec3(0.299, 0.587, 0.114));
          col = mix(col, vec3(g) * vec3(1.08, 0.98, 0.82), 0.6 * uAmount);
          col *= 1.0 - 0.12 * uAmount * rand(floor(uTime * 24.0));
          float sx = rand(k + 11.0);
          col += (1.0 - smoothstep(0.0, 0.0015, abs(vUv.x - sx))) * 0.35 * step(0.55, rand(k + 3.0)) * uAmount;
          float dust = step(0.9985, rand2(floor(vUv * uRes * 0.25) + k * 17.0));
          col = mix(col, vec3(0.05), dust * 0.8 * uAmount);
          col *= 1.0 - 0.5 * uAmount * smoothstep(0.35, 0.95, length(vUv - 0.5));
          col += (rand2(vUv * uRes + uTime * 13.0) - 0.5) * 0.08 * uAmount;
          gl_FragColor = vec4(col, 1.0);
        }
      `
    }
    ,
    {
      id: 'crt', name: 'Old TV', group: 'retro',
      body: `
        void main() {
          // a curved tube screen with scan lines, a dark rim and a little colour fringing
          vec2 c = vUv - 0.5;
          float r2 = dot(c, c);
          vec2 uv = 0.5 + c * (1.0 + r2 * 0.35 * uAmount);
          float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
          float s = 0.0015 * uAmount;
          vec3 col = vec3(texture2D(uTex, uv + vec2(s, 0.0)).r, texture2D(uTex, uv).g, texture2D(uTex, uv - vec2(s, 0.0)).b);
          float line = 0.5 + 0.5 * sin(uv.y * uRes.y * 1.6 * 3.14159);
          col *= 1.0 - 0.28 * uAmount * line;
          col *= 1.0 - 0.45 * uAmount * smoothstep(0.25, 0.75, r2 * 2.0);
          col *= 1.0 + 0.04 * uAmount * sin(uTime * 60.0);
          gl_FragColor = vec4(mix(texture2D(uTex, vUv).rgb * (1.0 - clamp(uAmount * 4.0, 0.0, 1.0)), col * inside, clamp(uAmount * 4.0, 0.0, 1.0)), 1.0);
        }
      `
    }
    ,
    {
      id: 'nightvision', name: 'Night Vision', group: 'retro',
      body: `
        void main() {
          // green night-vision goggles: bright, noisy, with a dark circle at the edge
          vec3 c = texture2D(uTex, vUv).rgb;
          float g = clamp(dot(c, vec3(0.299, 0.587, 0.114)) * 1.6 + 0.08, 0.0, 1.0);
          float n = rand2(vUv * uRes + uTime * 17.0);
          vec3 nv = vec3(0.12, 1.0, 0.25) * (g + (n - 0.5) * 0.18);
          nv *= (0.93 + 0.07 * sin(vUv.y * uRes.y * 1.5)) * (1.0 - 0.6 * smoothstep(0.35, 0.8, length(vUv - 0.5)));
          gl_FragColor = vec4(mix(c, nv, clamp(uAmount * 1.5, 0.0, 1.0)), 1.0);
        }
      `
    }
    ,
    {
      id: 'thermal', name: 'Thermal Camera', group: 'retro',
      body: `
        vec3 heatRamp(float t) {
          vec3 c = mix(vec3(0.02, 0.0, 0.2), vec3(0.5, 0.0, 0.6), smoothstep(0.0, 0.3, t));
          c = mix(c, vec3(0.95, 0.15, 0.1), smoothstep(0.3, 0.55, t));
          c = mix(c, vec3(1.0, 0.85, 0.1), smoothstep(0.55, 0.8, t));
          return mix(c, vec3(1.0), smoothstep(0.8, 1.0, t));
        }
        void main() {
          // bright things glow yellow-white, dark things cold purple
          vec3 c = texture2D(uTex, vUv).rgb;
          float g = dot(c, vec3(0.299, 0.587, 0.114));
          gl_FragColor = vec4(mix(c, heatRamp(g), clamp(uAmount * 1.5, 0.0, 1.0)), 1.0);
        }
      `
    }
    ,
    {
      id: 'neonedge', name: 'Neon Edges', group: 'retro',
      body: `
        void main() {
          // the picture goes dark and every edge lights up in glowing cyan and pink
          vec3 c = texture2D(uTex, vUv).rgb;
          float e = clamp(sobelEdge(vUv, 1.6) * 2.2, 0.0, 1.0);
          vec3 neon = mix(vec3(0.0, 0.9, 1.0), vec3(1.0, 0.1, 0.8), clamp(vUv.x + 0.2 * sin(uTime * 2.0), 0.0, 1.0)) * e * 1.6;
          gl_FragColor = vec4(mix(c, c * 0.25 + neon, clamp(uAmount * 1.6, 0.0, 1.0)), 1.0);
        }
      `
    }
    ,
    {
      id: 'emboss', name: 'Emboss', group: 'retro',
      body: `
        void main() {
          // the picture looks carved out of grey stone
          vec2 px = 1.5 / uRes;
          float e = 0.5 + (lumaPx(vUv + px) - lumaPx(vUv - px)) * 2.5;
          gl_FragColor = vec4(mix(texture2D(uTex, vUv).rgb, vec3(e), clamp(uAmount * 1.6, 0.0, 1.0)), 1.0);
        }
      `
    }
    ,
    {
      id: 'comic', name: 'Comic Pop', group: 'retro',
      body: `
        void main() {
          // flat bold colours with black outlines, like a comic book
          vec3 c = texture2D(uTex, vUv).rgb;
          vec3 p = floor(c * 4.0 + 0.5) / 4.0;
          p = mix(vec3(dot(p, vec3(0.299, 0.587, 0.114))), p, 1.4);
          float ink = step(0.35, sobelEdge(vUv, 1.3));
          gl_FragColor = vec4(mix(c, mix(p, vec3(0.0), ink), clamp(uAmount * 1.5, 0.0, 1.0)), 1.0);
        }
      `
    }
    ,
    {
      id: 'vignette', name: 'Vignette', group: 'cinematic',
      body: `
        void main() {
          // the corners fall into darkness and your eye goes to the middle
          vec3 c = texture2D(uTex, vUv).rgb;
          float aspect = uRes.x / uRes.y;
          float v = smoothstep(0.25, 0.95, length((vUv - 0.5) * vec2(aspect * 0.8, 1.0)) * 1.2);
          gl_FragColor = vec4(c * (1.0 - v * uAmount * 1.1), 1.0);
        }
      `
    }
    ,
    {
      id: 'bloom', name: 'Bloom', group: 'cinematic',
      body: `
        void main() {
          // bright parts bleed light into the dark parts around them
          vec3 c = texture2D(uTex, vUv).rgb;
          vec3 hi = max(blurSample(vUv, 0.03) - 0.55, 0.0);
          gl_FragColor = vec4(c + hi * 2.2 * uAmount * vec3(1.0, 0.95, 0.9), 1.0);
        }
      `
    }
    ,
    {
      id: 'anamorphic', name: 'Anamorphic Streaks', group: 'cinematic',
      body: `
        void main() {
          // bright lights stretch into long horizontal blue streaks, like a cinema lens
          vec3 c = texture2D(uTex, vUv).rgb;
          vec3 streak = vec3(0.0);
          for (int i = -8; i <= 8; i++) {
            float fi = float(i);
            vec3 s = texture2D(uTex, vUv + vec2(fi * 0.012, 0.0)).rgb;
            streak += max(s - 0.65, 0.0) * (1.0 - abs(fi) / 9.0);
          }
          gl_FragColor = vec4(c + streak * vec3(0.35, 0.6, 1.0) * 0.6 * uAmount, 1.0);
        }
      `
    }
    ,
    {
      id: 'filmburn', name: 'Film Burn', group: 'cinematic', thumbTime: 0.5,
      body: `
        void main() {
          // orange fire creeps in from the edges, like a roll of film that got too hot
          vec3 c = texture2D(uTex, vUv).rgb;
          float n = vnoise(vUv * 3.0 + uTime * 0.7);
          float edge = smoothstep(0.25, 0.9, length(vUv - 0.5) + (n - 0.5) * 0.7);
          float flick = 0.7 + 0.3 * sin(uTime * 17.0 + n * 6.0);
          vec3 burn = mix(vec3(1.0, 0.25, 0.0), vec3(1.0, 0.85, 0.3), n) * edge * flick;
          gl_FragColor = vec4(c + burn * 0.9 * uAmount, 1.0);
        }
      `
    }
    ,
    {
      id: 'pushin', name: 'Slow Push-In', group: 'cinematic', thumbTime: 1.5,
      body: `
        void main() {
          // the camera creeps closer the whole time the effect lasts
          float z = 1.0 + min(uTime, 8.0) * 0.06 * uAmount * 2.0;
          gl_FragColor = vec4(texture2D(uTex, (vUv - 0.5) / z + 0.5).rgb, 1.0);
        }
      `
    }
    ,
    {
      id: 'handheld', name: 'Handheld Camera', group: 'cinematic', thumbTime: 1.0,
      body: `
        void main() {
          // a gentle, natural camera wobble, as if you were holding it
          float t = uTime * 1.6;
          vec2 off = (vec2(vnoise(vec2(t, 1.0)), vnoise(vec2(t, 7.0))) - 0.5) * 0.04 * uAmount;
          float rot = (vnoise(vec2(t, 13.0)) - 0.5) * 0.04 * uAmount;
          vec2 pc = rot2(vUv - 0.5, rot);
          gl_FragColor = vec4(texture2D(uTex, pc / (1.0 + 0.04 * clamp(uAmount * 2.0, 0.0, 1.0)) + 0.5 + off).rgb, 1.0);
        }
      `
    }
    ,
    {
      id: 'redpop', name: 'Red Pop', group: 'cinematic',
      body: `
        void main() {
          // everything goes black and white except the reds
          vec3 c = texture2D(uTex, vUv).rgb;
          float g = dot(c, vec3(0.299, 0.587, 0.114));
          float red = smoothstep(0.1, 0.3, c.r - max(c.g, c.b));
          gl_FragColor = vec4(mix(c, mix(vec3(g), c * 1.1, red), clamp(uAmount * 1.6, 0.0, 1.0)), 1.0);
        }
      `
    }
    ,
    {
      id: 'softfocus', name: 'Soft Focus', group: 'soft',
      body: `
        void main() {
          // a dreamy, gently blurred glow over a sharp picture
          vec3 c = texture2D(uTex, vUv).rgb;
          vec3 b = blurSample(vUv, 0.012);
          gl_FragColor = vec4(mix(c, b * 1.05 + 0.03, 0.55 * uAmount), 1.0);
        }
      `
    }
    ,
    {
      id: 'rain', name: 'Rain', group: 'atmos', thumbTime: 0.8,
      body: `
        float rainLayer(vec2 uv, float cols, float speed, float seed) {
          float x = uv.x * cols;
          float id = floor(x);
          float fx = fract(x) - 0.5;
          float r = rand(id + seed);
          float head = fract(uv.y + uTime * speed * (0.8 + r * 0.6) + rand(id * 7.3 + seed));
          float tail = smoothstep(0.0, 0.18, head) * (1.0 - smoothstep(0.18, 0.2, head));
          float line = 1.0 - smoothstep(0.0, 0.06, abs(fx - (r - 0.5) * 0.3));
          return step(0.55, r) * tail * line;
        }
        void main() {
          // streaks of rain fall over a slightly darker, bluer picture
          vec3 c = texture2D(uTex, vUv).rgb;
          float rain = rainLayer(vUv, 70.0, 1.6, 1.0) + rainLayer(vUv, 110.0, 2.1, 5.0) * 0.7 + rainLayer(vUv, 160.0, 2.8, 9.0) * 0.5;
          c = mix(c, c * vec3(0.88, 0.93, 1.0), uAmount);
          gl_FragColor = vec4(c + rain * vec3(0.75, 0.82, 0.95) * 0.5 * uAmount, 1.0);
        }
      `
    }
    ,
    {
      id: 'snow', name: 'Snow', group: 'atmos', thumbTime: 0.8,
      body: `
        float snowLayer(vec2 uv, float scale, float speed, float seed) {
          vec2 p = uv * vec2(uRes.x / uRes.y, 1.0) * scale;
          p.y += uTime * speed;
          p.x += sin(p.y * 0.8 + seed) * 0.4;
          vec2 id = floor(p);
          vec2 f = fract(p) - 0.5;
          vec2 off = vec2(rand2(id + seed + 3.0) - 0.5, rand2(id + seed + 7.0) - 0.5) * 0.5;
          return step(0.45, rand2(id + seed)) * (1.0 - smoothstep(0.05, 0.14, length(f - off)));
        }
        void main() {
          // soft white flakes drift down in three depths
          vec3 c = texture2D(uTex, vUv).rgb;
          float s = snowLayer(vUv, 9.0, 0.5, 1.0) + snowLayer(vUv, 16.0, 0.8, 4.0) * 0.8 + snowLayer(vUv, 28.0, 1.2, 8.0) * 0.6;
          gl_FragColor = vec4(c + vec3(s) * 0.9 * uAmount, 1.0);
        }
      `
    }
    ,
    {
      id: 'sparkle', name: 'Sparkles', group: 'atmos', thumbTime: 0.9,
      body: `
        void main() {
          // little stars twinkle on and off across the picture
          vec3 c = texture2D(uTex, vUv).rgb;
          vec2 p = vUv * vec2(uRes.x / uRes.y, 1.0) * 14.0;
          vec2 id = floor(p);
          vec2 f = fract(p) - 0.5;
          float r = rand2(id);
          float tw = pow(max(0.0, sin(uTime * (2.0 + r * 4.0) + r * 40.0)), 8.0);
          vec2 d = abs(f - (vec2(rand2(id + 3.0), rand2(id + 7.0)) - 0.5) * 0.6);
          float core = 1.0 - smoothstep(0.0, 0.1, length(d));
          float rays = (1.0 - smoothstep(0.0, 0.02, d.x)) * (1.0 - smoothstep(0.0, 0.25, d.y)) + (1.0 - smoothstep(0.0, 0.02, d.y)) * (1.0 - smoothstep(0.0, 0.25, d.x));
          gl_FragColor = vec4(c + vec3(1.0, 0.95, 0.85) * (core + rays) * tw * step(0.65, r) * 1.3 * uAmount, 1.0);
        }
      `
    }
    ,
    {
      id: 'snapzoom', name: 'Snap Zoom', group: 'glitch', thumbTime: 0.05,
      body: `
        void main() {
          // a sharp zoom "snap" about twice a second (like a beat), with a colour split and a small twist, settling fast
          float b = fract(uTime * 2.0);
          float hit = exp(-b * 9.0) * uAmount * 2.0;
          float zoom = 1.0 + hit * 0.22;
          float ang = sin(floor(uTime * 2.0) * 12.9898) * 0.05 * hit;
          vec2 uv = rot2(vUv - 0.5, ang) / zoom + 0.5;
          float s = 0.02 * hit;
          gl_FragColor = vec4(texture2D(uTex, uv + vec2(s, 0.0)).r, texture2D(uTex, uv).g, texture2D(uTex, uv - vec2(s, 0.0)).b, 1.0);
        }
      `
    }
    ,
    {
      id: 'rgbjump', name: 'Jump Cut Glitch', group: 'glitch', thumbTime: 0.3,
      body: `
        void main() {
          // the picture jumps to a new spot at random moments and its colours split apart for a split second
          float k = floor(uTime * 7.0);
          float on = step(0.45, rand(k));
          vec2 off = (vec2(rand(k + 1.0), rand(k + 2.0)) - 0.5) * 0.12 * on * uAmount * 2.0;
          float s = 0.03 * on * (1.0 - fract(uTime * 7.0)) * uAmount * 2.0;
          vec2 uv = vUv + off;
          gl_FragColor = vec4(texture2D(uTex, uv + vec2(s, 0.0)).r, texture2D(uTex, uv).g, texture2D(uTex, uv - vec2(s, 0.0)).b, 1.0);
        }
      `
    }
    ,
    {
      id: 'tear', name: 'Digital Tear', group: 'glitch', thumbTime: 0.3,
      body: `
        void main() {
          // thin horizontal strips of the picture tear sideways
          float t = floor(uTime * 12.0);
          float band = floor(vUv.y * 24.0);
          float on = step(0.82, rand(band * 1.3 + t * 3.7)) * uAmount * 1.6;
          vec2 uv = vec2(vUv.x + (rand(band + t) - 0.5) * 0.4 * on, vUv.y);
          float s = 0.02 * on;
          gl_FragColor = vec4(texture2D(uTex, uv + vec2(s, 0.0)).r, texture2D(uTex, uv).g, texture2D(uTex, uv - vec2(s, 0.0)).b, 1.0);
        }
      `
    }
    ,
    {
      id: 'smear', name: 'Pixel Smear', group: 'glitch', thumbTime: 0.3,
      body: `
        void main() {
          // some columns of the picture get dragged downward, like a broken video file
          float t = floor(uTime * 6.0);
          float col = floor(vUv.x * 60.0);
          float on = step(0.88, rand(col * 2.1 + t)) * clamp(uAmount * 1.5, 0.0, 1.0);
          gl_FragColor = vec4(texture2D(uTex, vec2(vUv.x, mix(vUv.y, rand(col + t * 5.0), on))).rgb, 1.0);
        }
      `
    }
    ,
    {
      id: 'mosaicpulse', name: 'Mosaic Pulse', group: 'glitch', thumbTime: 0.05,
      body: `
        void main() {
          // the picture turns to big blocks for an instant on every beat
          float hit = clamp(exp(-fract(uTime * 2.5) * 8.0) * uAmount * 2.0, 0.0, 1.0);
          float cells = mix(600.0, 18.0, hit);
          vec2 grid = vec2(cells, cells * uRes.y / uRes.x);
          vec2 uv = mix(vUv, (floor(vUv * grid) + 0.5) / grid, smoothstep(0.0, 0.1, hit));
          gl_FragColor = vec4(texture2D(uTex, uv).rgb, 1.0);
        }
      `
    }
    ,
    {
      id: 'scanjump', name: 'Vertical Roll', group: 'glitch', thumbTime: 0.4,
      body: `
        void main() {
          // the picture rolls vertically in bursts, like a TV that lost its signal
          float k = floor(uTime * 5.0);
          float on = step(0.6, rand(k)) * clamp(uAmount * 2.0, 0.0, 1.0);
          float roll = fract(uTime * 5.0) * on * 0.6;
          float y = fract(vUv.y + roll);
          vec3 col = texture2D(uTex, vec2(vUv.x, y)).rgb;
          col *= mix(1.0, smoothstep(0.0, 0.02, y) * smoothstep(0.0, 0.02, 1.0 - y), on);
          gl_FragColor = vec4(col, 1.0);
        }
      `
    }
    ,
    {
      id: 'lipglitch', name: 'Lip Glitch', group: 'glitch', thumbTime: 0.3,
      body: `
        void main() {
          // a strip in the lower middle of the picture (where a mouth usually is) stutters sideways and doubles
          float k = floor(uTime * 14.0);
          float band = smoothstep(0.28, 0.32, vUv.y) * (1.0 - smoothstep(0.46, 0.5, vUv.y));
          float j = (rand(k) - 0.5) * 0.06 * band * uAmount * 2.0;
          float dbl = step(0.5, rand(k + 3.0)) * band * clamp(uAmount, 0.0, 1.0);
          vec3 a = texture2D(uTex, vUv + vec2(j, 0.0)).rgb;
          vec3 b = texture2D(uTex, vUv + vec2(j - 0.03, 0.0)).rgb;
          gl_FragColor = vec4(mix(a, (a + b) * 0.5, dbl), 1.0);
        }
      `
    }
    ,
    {
      id: 'ghostjump', name: 'Ghost Jump', group: 'glitch', thumbTime: 0.3,
      body: `
        void main() {
          // a faint copy of the picture flickers to a different spot, over and over
          float k = floor(uTime * 9.0);
          float on = step(0.5, rand(k)) * clamp(uAmount * 2.0, 0.0, 1.0);
          vec2 off = vec2(rand(k + 4.0) - 0.5, rand(k + 8.0) - 0.5) * 0.08;
          vec3 a = texture2D(uTex, vUv).rgb;
          vec3 b = texture2D(uTex, vUv + off).rgb;
          gl_FragColor = vec4(mix(a, max(a, b * 0.9), on), 1.0);
        }
      `
    },
    {
      id: 'rainbowdrift', name: 'Rainbow Drift', group: 'flow', thumbTime: 1.5,
      hint: 'The colours slowly turn around the colour wheel, with soft coloured ghosts around the picture. The brightness never changes, so nothing flashes.',
      params: [
        { id: 'speed', name: 'Colour speed', min: 5, max: 50, step: 1, def: 15, unit: '%', scale: 0.01 },
        { id: 'echo', name: 'Ghost echo', min: 0, max: 100, step: 1, def: 50, unit: '%', scale: 0.01 },
        { id: 'spread', name: 'Ghost spread', min: 0, max: 100, step: 1, def: 40, unit: '%', scale: 0.01 }
      ],
      body: `
        void main() {
          float ph = uTime * uP.x * 6.2831853;
          vec3 base = texture2D(uTex, vUv).rgb;
          vec3 col = hueRot(base, ph);
          // two ghosts: a slightly smaller and a slightly bigger copy, each in another colour
          float sp = uP.z * 0.07;
          vec2 c = vUv - 0.5;
          vec3 g1 = hueRot(texture2D(uTex, 0.5 + c * (1.0 - sp)).rgb, ph + 2.094);
          vec3 g2 = hueRot(texture2D(uTex, 0.5 + c * (1.0 + sp)).rgb, ph + 4.189);
          vec3 ghost = clamp(max(g1, g2) * uP.y * 0.6, 0.0, 1.0);
          col = 1.0 - (1.0 - clamp(col, 0.0, 1.0)) * (1.0 - ghost);
          gl_FragColor = vec4(mix(base, clamp(col, 0.0, 1.0), clamp(uAmount * 1.6, 0.0, 1.0)), 1.0);
        }
      `
    },
    {
      id: 'prism', name: 'Prism Split', group: 'flow', thumbTime: 1.0,
      hint: 'The picture splits into the colours of the rainbow, like light through a prism. It turns slowly. Raise "From the middle" to make it spread out from the centre.',
      params: [
        { id: 'size', name: 'Split size', min: 0, max: 100, step: 1, def: 40, unit: '%', scale: 0.01 },
        { id: 'spin', name: 'Turn speed', min: 0, max: 100, step: 1, def: 20, unit: '%', scale: 0.01 },
        { id: 'radial', name: 'From the middle', min: 0, max: 100, step: 1, def: 50, unit: '%', scale: 0.01 }
      ],
      body: `
        void main() {
          float ang = uTime * uP.y * 0.8;
          vec2 dir = mix(vec2(cos(ang), sin(ang)), (vUv - 0.5) * 2.5, uP.z);
          dir.x *= uRes.y / uRes.x;
          float reach = uP.x * 0.03 * uAmount * 2.0;
          vec3 sum = vec3(0.0);
          vec3 wsum = vec3(0.0);
          // seven slices of the picture, one for each colour of the rainbow, each moved a little further
          for (int i = 0; i < 7; i++) {
            float k = float(i) / 6.0;
            vec3 w = spectrum(k * 0.8) + 0.02;
            sum += texture2D(uTex, vUv + dir * (k - 0.5) * reach).rgb * w;
            wsum += w;
          }
          gl_FragColor = vec4(clamp(sum / wsum, 0.0, 1.0), 1.0);
        }
      `
    },
    {
      id: 'liquid', name: 'Liquid Warp', group: 'flow', thumbTime: 1.0,
      hint: 'The picture ripples slowly, like looking through water. Small amounts look dreamy.',
      params: [
        { id: 'size', name: 'Wave size', min: 0, max: 100, step: 1, def: 50, unit: '%', scale: 0.01 },
        { id: 'speed', name: 'Flow speed', min: 0, max: 100, step: 1, def: 30, unit: '%', scale: 0.01 },
        { id: 'fringe', name: 'Rainbow edges', min: 0, max: 100, step: 1, def: 40, unit: '%', scale: 0.01 }
      ],
      body: `
        void main() {
          float t = uTime * (0.2 + uP.y * 1.2);
          vec2 p = vUv * vec2(uRes.x / uRes.y, 1.0) * (2.0 + uP.x * 4.0);
          vec2 w = vec2(sin(p.y * 1.7 + t + sin(p.x * 1.3 + t * 0.7)), cos(p.x * 1.5 + t * 0.9 + sin(p.y * 1.1 + t * 0.6)));
          vec2 off = w * 0.018 * uAmount * 2.0;
          vec2 f = off * uP.z * 0.6;
          gl_FragColor = vec4(texture2D(uTex, vUv + off + f).r, texture2D(uTex, vUv + off).g, texture2D(uTex, vUv + off - f).b, 1.0);
        }
      `
    },
    {
      id: 'mirrorbloom', name: 'Mirror Bloom', group: 'flow', thumbTime: 1.0,
      hint: 'The picture is mirrored left and right, and its bright parts glow softly in colours that drift slowly.',
      params: [
        { id: 'mirror', name: 'Mirror', min: 0, max: 100, step: 1, def: 60, unit: '%', scale: 0.01 },
        { id: 'bloom', name: 'Bloom', min: 0, max: 100, step: 1, def: 50, unit: '%', scale: 0.01 },
        { id: 'tint', name: 'Rainbow glow', min: 0, max: 100, step: 1, def: 50, unit: '%', scale: 0.01 }
      ],
      body: `
        void main() {
          vec2 uv = vUv;
          float m = uP.x * clamp(uAmount * 2.0, 0.0, 1.0);
          uv.x = mix(vUv.x, 0.5 - abs(vUv.x - 0.5), m);
          vec3 base = texture2D(uTex, uv).rgb;
          vec3 blur = blurSampleTex(uTex, uv, 0.012 + 0.03 * uP.y);
          vec3 bright = max(blur - 0.4, 0.0);
          vec3 tint = mix(vec3(1.0), spectrum(fract(uTime * 0.07)), uP.z);
          vec3 glow = clamp(bright * tint * (0.7 + uP.y * 1.6), 0.0, 1.0);
          gl_FragColor = vec4(1.0 - (1.0 - clamp(base, 0.0, 1.0)) * (1.0 - glow), 1.0);
        }
      `
    },
    {
      id: 'revglitch', name: 'Reverse Glitch', group: 'glitch', thumbTime: 0.3,
      defaults: { fadeIn: 0, fadeOut: 0 },
      hint: 'Starts as a wild scramble and pulls in tighter and tighter until it lands as a hit at the very end of the block. Put your cut or a sound hit at the end of the block.',
      params: [
        { id: 'bands', name: 'Bands', min: 4, max: 30, step: 1, def: 14, unit: '' },
        { id: 'size', name: 'Scramble size', min: 0, max: 100, step: 1, def: 40, unit: '%', scale: 0.01 },
        { id: 'hit', name: 'Hit strength', min: 0, max: 100, step: 1, def: 60, unit: '%', scale: 0.01 }
      ],
      body: `
        void main() {
          // p = how far through the block we are (0 to 1). The scramble gets weaker as p grows, and changes faster.
          float p = clamp(uTime / max(uLen, 0.1), 0.0, 1.0);
          float pull = pow(1.0 - p, 1.6);
          float t = floor(uTime * mix(7.0, 20.0, p));
          float band = floor(vUv.y * uP.x + rand(t) * 9.0);
          float on = step(0.45, rand(band * 1.7 + t * 5.3));
          float push = (rand(band * 3.1 + t) - 0.5) * uP.y * 0.8 * on * pull * clamp(uAmount * 2.0, 0.0, 1.0);
          // the hit: a short punch in and a soft white flash just before the block ends
          float hit = exp(-pow((p - 0.94) / 0.035, 2.0)) * uP.z;
          vec2 uv = vec2(vUv.x + push, vUv.y);
          uv.x = 0.5 + (uv.x - 0.5) * (1.0 + 0.12 * pull * uAmount);          // squeezed in, then released
          uv = 0.5 + (uv - 0.5) * (1.0 - 0.06 * hit);
          float s = 0.04 * pull * on * uAmount;
          vec3 col = vec3(texture2D(uTex, uv + vec2(s, 0.0)).r, texture2D(uTex, uv).g, texture2D(uTex, uv - vec2(s, 0.0)).b);
          gl_FragColor = vec4(clamp(col + hit * 0.3, 0.0, 1.0), 1.0);
        }
      `
    }
  ],

  // ---------------- FILTERS (color looks) ---------------- ----------------
  filter: [
    { id: 'bw', name: 'Black & White',
      body: filterShader('graded = vec3((g - 0.5) * 1.15 + 0.5);') },
    { id: 'sepia', name: 'Sepia',
      body: filterShader('graded = vec3(dot(c, vec3(0.393, 0.769, 0.189)), dot(c, vec3(0.349, 0.686, 0.168)), dot(c, vec3(0.272, 0.534, 0.131)));') },
    { id: 'warm', name: 'Warm',
      body: filterShader('graded = c * vec3(1.12, 1.02, 0.86) + vec3(0.02, 0.01, 0.0);') },
    { id: 'cool', name: 'Cool',
      body: filterShader('graded = c * vec3(0.86, 1.0, 1.15);') },
    { id: 'vivid', name: 'Vivid',
      body: filterShader('graded = mix(vec3(g), c, 1.7); graded = (graded - 0.5) * 1.1 + 0.5;') },
    { id: 'cinematic', name: 'Cinematic',
      body: filterShader('vec3 shadow = c * vec3(0.82, 1.0, 1.1); vec3 light = c * vec3(1.15, 1.02, 0.85); graded = mix(shadow, light, smoothstep(0.2, 0.8, g)); graded = (graded - 0.5) * 1.12 + 0.5;') },
    { id: 'faded', name: 'Faded',
      body: filterShader('graded = mix(vec3(g), c, 0.8) * 0.86 + 0.1;') },
    { id: 'neon', name: 'Neon Night',
      body: filterShader('graded = mix(vec3(g), c, 1.9); graded = pow(clamp(graded, 0.0, 1.0), vec3(1.25)) * vec3(1.15, 0.9, 1.3);') },
    { id: 'golden', name: 'Golden Hour',
      body: filterShader('graded = c * vec3(1.18, 1.05, 0.78) + vec3(0.03, 0.015, -0.01); graded = mix(vec3(g), graded, 1.15);') },
    { id: 'tealorange', name: 'Teal & Orange',
      body: filterShader('vec3 sh = c * vec3(0.8, 1.0, 1.1); vec3 hi = c * vec3(1.18, 1.0, 0.82); graded = mix(sh, hi, smoothstep(0.25, 0.75, g)); graded = mix(vec3(g), graded, 1.25);') },
    { id: 'moody', name: 'Moody',
      body: filterShader('graded = mix(vec3(g), c, 0.65) * vec3(0.9, 0.97, 1.08); graded = (graded - 0.5) * 1.15 + 0.46;') },
    { id: 'matte', name: 'Matte',
      body: filterShader('graded = c * 0.86 + 0.08; graded = mix(vec3(g), graded, 0.9);') },
    { id: 'vintage', name: 'Vintage Film',
      body: filterShader('graded = c * vec3(1.05, 1.0, 0.82) * 0.92 + vec3(0.06, 0.04, 0.02); graded = mix(vec3(g), graded, 0.8);') },
    { id: 'polaroid', name: 'Polaroid',
      body: filterShader('vec3 sh = c * vec3(0.9, 1.05, 1.05) + 0.04; vec3 hi = c * vec3(1.1, 1.0, 0.9); graded = mix(sh, hi, g); graded = (graded - 0.5) * 0.9 + 0.52;') },
    { id: 'noir', name: 'Noir',
      body: filterShader('float k = smoothstep(0.12, 0.88, g); graded = vec3(pow(k, 1.1));') },
    { id: 'cyberpunk', name: 'Cyberpunk',
      body: filterShader('vec3 sh = vec3(0.1, 0.0, 0.25) + c * vec3(0.5, 0.6, 1.4); vec3 hi = c * vec3(1.4, 0.7, 1.1); graded = mix(sh, hi, smoothstep(0.2, 0.8, g)); graded = (graded - 0.5) * 1.15 + 0.5;') },
    { id: 'sunset', name: 'Sunset',
      body: filterShader('graded = c * mix(vec3(1.15, 0.8, 0.7), vec3(1.2, 1.0, 0.8), vUv.y) + vec3(0.04, 0.0, 0.03) * (1.0 - vUv.y);') },
    { id: 'mint', name: 'Mint',
      body: filterShader('graded = mix(vec3(g), c, 0.8) * vec3(0.88, 1.08, 1.0) + vec3(0.0, 0.03, 0.02);') },
    { id: 'dreamy', name: 'Dreamy',
      body: filterShader('vec3 b = blurSample(vUv, 0.012); graded = 1.0 - (1.0 - c) * (1.0 - b * 0.6); graded = graded * vec3(1.05, 0.98, 1.08) + 0.03;') },
    { id: 'hdr', name: 'HDR Pop',
      body: filterShader('vec3 b = blurSample(vUv, 0.006); graded = c + (c - b) * 1.6; graded = mix(vec3(g), graded, 1.3);') },
    { id: 'iceblue', name: 'Ice Blue',
      body: filterShader('graded = c * vec3(0.78, 0.95, 1.25) + vec3(0.0, 0.01, 0.04);') },
    { id: 'retro80', name: 'Retro 80s',
      body: filterShader('graded = c * vec3(1.15, 0.85, 1.2) + vec3(0.05, 0.0, 0.1) * (1.0 - g); graded = (graded - 0.5) * 1.1 + 0.5;') },
    { id: 'bleach', name: 'Bleach Bypass',
      body: filterShader('graded = mix(vec3(g), c, 0.5); graded = (graded - 0.5) * 1.35 + 0.5; graded = mix(graded, vec3(g), 0.15);') },
    { id: 'crossproc', name: 'Cross Process',
      body: filterShader('graded = vec3(smoothstep(0.0, 1.0, c.r) * 1.1, c.g, smoothstep(0.0, 1.0, c.b) * 0.85 + 0.08);') },
    { id: 'rose', name: 'Rose Gold',
      body: filterShader('graded = c * vec3(1.12, 0.96, 0.98) + vec3(0.04, 0.0, 0.02); graded = mix(vec3(g), graded, 0.95);') },
    { id: 'emerald', name: 'Emerald',
      body: filterShader('graded = mix(vec3(g), c, 1.2) * vec3(0.82, 1.12, 0.9);') },
    { id: 'highkey', name: 'High Key',
      body: filterShader('graded = c * 1.15 + 0.08; graded = mix(vec3(g) + 0.08, graded, 0.9);') },
    { id: 'lowkey', name: 'Low Key',
      body: filterShader('graded = pow(c, vec3(1.35)) * 1.05;') }
  ],

  // ---------------- TRANSITIONS ----------------
  // These BLEND two clips: uAmount goes from 0 (all of the clip that is leaving, "A")
  // to 1 (all of the clip that is coming in, "B"). The transition sits right on the cut,
  // so the video never gets shorter and nothing ever dips to black.
  transition: [
    {
      id: 'tr_fade', name: 'Crossfade',
      body: `
        void main() {
          float q = smoothstep(0.0, 1.0, uAmount);
          gl_FragColor = vec4(mix(texA(vUv), texB(vUv), q), 1.0);
        }
      `
    },
    {
      id: 'tr_flash', name: 'Flash',
      body: `
        void main() {
          // the clips swap in the middle while a white pulse covers the swap
          float q = smoothstep(0.35, 0.65, uAmount);
          vec3 col = mix(texA(vUv), texB(vUv), q);
          float pulse = 1.0 - abs(2.0 * uAmount - 1.0);
          col = mix(col, vec3(1.0), pulse * pulse * 0.85);
          gl_FragColor = vec4(col, 1.0);
        }
      `
    },
    {
      id: 'tr_blur', name: 'Blur',
      body: `
        void main() {
          // both clips get blurrier toward the middle, then sharpen again
          float e = sin(uAmount * 3.14159);
          float r = e * 0.05;
          vec3 a = blurSampleTex(uTex, vUv, r);
          vec3 b = blurSampleTex(uTex2, vUv, r);
          gl_FragColor = vec4(mix(a, b, smoothstep(0.2, 0.8, uAmount)), 1.0);
        }
      `
    },
    {
      id: 'tr_zoom', name: 'Zoom',
      body: `
        void main() {
          // the old clip zooms in while it fades out, the new clip settles into place
          float p = uAmount;
          vec2 c = vUv - 0.5;
          vec3 a = texA(0.5 + c / (1.0 + p * 0.6));
          vec3 b = texB(0.5 + c / (1.0 + (1.0 - p) * 0.5));
          gl_FragColor = vec4(mix(a, b, smoothstep(0.15, 0.85, p)), 1.0);
        }
      `
    },
    {
      id: 'tr_slide', name: 'Push',
      body: `
        void main() {
          // the new clip pushes the old one out to the left
          float q = smoothstep(0.0, 1.0, uAmount);
          float edge = 1.0 - q;
          vec3 a = texA(vec2(vUv.x + q, vUv.y));
          vec3 b = texB(vec2(vUv.x - edge, vUv.y));
          gl_FragColor = vec4(mix(b, a, step(vUv.x, edge)), 1.0);
        }
      `
    },
    {
      id: 'tr_glitch', name: 'Glitch',
      body: `
        void main() {
          // strips of the picture tear sideways and switch to the new clip one by one
          float p = uAmount;
          float e = sin(p * 3.14159);
          float strip = floor(vUv.y * 30.0);
          float r = rand(strip + floor(p * 14.0) * 13.0);
          float push = (r - 0.5) * 0.35 * e;
          float shift = 0.035 * e;
          vec2 uv = vec2(vUv.x + push, vUv.y);
          vec3 a = vec3(texA(uv + vec2(shift, 0.0)).r, texA(uv).g, texA(uv - vec2(shift, 0.0)).b);
          vec3 b = vec3(texB(uv + vec2(shift, 0.0)).r, texB(uv).g, texB(uv - vec2(shift, 0.0)).b);
          gl_FragColor = vec4(mix(a, b, step(r, p)), 1.0);
        }
      `
    },
    {
      id: 'tr_spin', name: 'Spin',
      body: `
        void main() {
          float aspect = uRes.x / uRes.y;
          float e = smoothstep(0.0, 1.0, uAmount);
          vec2 pc = vUv - 0.5;
          pc.x *= aspect;
          vec2 pa = rot2(pc, e * 1.2) / (1.0 + e * 0.5);
          vec2 pb = rot2(pc, (e - 1.0) * 1.2) / (1.0 + (1.0 - e) * 0.5);
          pa.x /= aspect;
          pb.x /= aspect;
          gl_FragColor = vec4(mix(texA(pa + 0.5), texB(pb + 0.5), smoothstep(0.25, 0.75, uAmount)), 1.0);
        }
      `
    }
    ,
    {
      id: 'tr_pullin', name: 'Pull In',
      body: `
        void main() {
          // the old clip rushes toward you with speed lines, then the new clip settles in from a close-up
          float p = uAmount;
          float e1 = smoothstep(0.0, 0.5, p);
          float e2 = smoothstep(0.5, 1.0, p);
          vec3 a = zoomBlurTex(uTex, vUv, 1.0 + e1 * 0.9, e1 * 0.5);
          vec3 b = zoomBlurTex(uTex2, vUv, 1.0 + (1.0 - e2) * 0.9, (1.0 - e2) * 0.5);
          gl_FragColor = vec4(mix(a, b, smoothstep(0.42, 0.58, p)), 1.0);
        }
      `
    },
    {
      id: 'tr_pullout', name: 'Pull Out',
      body: `
        void main() {
          // the old clip pulls away and shrinks, then the new clip grows into the frame
          float p = uAmount;
          float e1 = smoothstep(0.0, 0.5, p);
          float e2 = smoothstep(0.5, 1.0, p);
          vec3 a = zoomBlurTex(uTex, vUv, 1.0 - e1 * 0.45, -e1 * 0.45);
          vec3 b = zoomBlurTex(uTex2, vUv, 1.0 - (1.0 - e2) * 0.45, -(1.0 - e2) * 0.45);
          gl_FragColor = vec4(mix(a, b, smoothstep(0.42, 0.58, p)), 1.0);
        }
      `
    },
    {
      id: 'tr_bounce', name: 'Bounce In',
      body: `
        void main() {
          // the new clip slides in from the right, overshoots and bounces back into place
          float p = uAmount;
          float q = easeOutBack(clamp(p, 0.0, 1.0));
          float edge = 1.0 - q;
          vec3 a = texAm(vec2(vUv.x + q * 0.25, vUv.y)) * (1.0 - 0.5 * smoothstep(0.0, 1.0, p));
          vec3 b = texBm(vec2(vUv.x - edge, vUv.y));
          float inB = max(smoothstep(edge - 0.004, edge + 0.004, vUv.x), smoothstep(0.96, 1.0, p));
          float shadow = 1.0 - 0.35 * exp(-max(vUv.x - edge, 0.0) * 18.0) * step(0.0, edge);
          gl_FragColor = vec4(mix(a, b * shadow, inB), 1.0);
        }
      `
    },
    {
      id: 'tr_shake', name: 'Shake In',
      body: `
        void main() {
          // the picture is thrown around, switches to the new clip with a quick flash, and the shaking dies down
          float p = uAmount;
          float amp = smoothstep(0.0, 0.1, p) * pow(1.0 - p, 2.0);
          float t = p * 40.0;
          vec2 sh = vec2(sin(t * 1.7) + 0.6 * sin(t * 3.1 + 1.3), cos(t * 2.3 + 0.7) + 0.5 * sin(t * 4.3)) * 0.05 * amp;
          float cutq = smoothstep(0.12, 0.2, p);
          vec2 uv = vUv + sh;
          float split = 0.014 * amp;
          vec3 a = vec3(texAm(uv + vec2(split, 0.0)).r, texAm(uv).g, texAm(uv - vec2(split, 0.0)).b);
          vec3 b = vec3(texBm(uv + vec2(split, 0.0)).r, texBm(uv).g, texBm(uv - vec2(split, 0.0)).b);
          vec3 col = mix(a, b, cutq);
          float pulse = exp(-pow((p - 0.16) * 16.0, 2.0));
          gl_FragColor = vec4(mix(col, vec3(1.0), 0.28 * pulse), 1.0);
        }
      `
    },
    { id: 'tr_swl', name: 'Swoosh Left', body: swooshShader('x', 1) },
    { id: 'tr_swr', name: 'Swoosh Right', body: swooshShader('x', -1) },
    { id: 'tr_swu', name: 'Swoosh Up', body: swooshShader('y', -1) },
    { id: 'tr_swd', name: 'Swoosh Down', body: swooshShader('y', 1) },
    { id: 'tr_whipl', name: 'Whip Left', defDur: 0.3, body: whipShader('x', 1) },
    { id: 'tr_whipr', name: 'Whip Right', defDur: 0.3, body: whipShader('x', -1) },
    { id: 'tr_whipu', name: 'Whip Up', defDur: 0.3, body: whipShader('y', -1) },
    { id: 'tr_whipd', name: 'Whip Down', defDur: 0.3, body: whipShader('y', 1) },
    {
      id: 'tr_flashcut', name: 'Flash Cut', defDur: 0.2,
      body: `
        void main() {
          // a hard cut hidden by a very short white flash, with a small punch-in on both sides of it
          float p = uAmount;
          float spike = exp(-pow((p - 0.5) * 7.0, 2.0));
          vec2 uv = (vUv - 0.5) / (1.0 + 0.09 * spike) + 0.5;
          vec3 col = p < 0.5 ? texAm(uv) : texBm(uv);
          col = mix(col, vec3(1.0), clamp(spike * 1.1, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }
      `
    },
    {
      id: 'tr_strobecut', name: 'Strobe Cut', defDur: 0.3,
      body: `
        void main() {
          // five quick frames: old clip, white, new clip, a flipped flash, new clip
          float p = uAmount;
          float slot = floor(clamp(p, 0.0, 0.999) * 5.0);
          vec3 col;
          if (slot < 0.5) col = texA(vUv);
          else if (slot < 1.5) col = vec3(0.95);
          else if (slot < 2.5) col = texB(vUv);
          else if (slot < 3.5) col = vec3(1.0) - texB(vUv);
          else col = texB(vUv);
          gl_FragColor = vec4(col, 1.0);
        }
      `
    },
    {
      id: 'tr_flashzoom', name: 'Flash Zoom', defDur: 0.4,
      body: `
        void main() {
          // the old clip punches in fast with speed lines, a white flash hides the swap, the new clip lands from a zoom
          float p = uAmount;
          float s1 = clamp(p * 2.0, 0.0, 1.0);
          float s2 = clamp(p * 2.0 - 1.0, 0.0, 1.0);
          vec3 col;
          if (p < 0.5) col = zoomBlurTex(uTex, vUv, 1.0 + 0.4 * s1 * s1, 0.6 * s1 * s1);
          else col = zoomBlurTex(uTex2, vUv, 1.0 + 0.4 * (1.0 - s2) * (1.0 - s2), 0.6 * (1.0 - s2) * (1.0 - s2));
          float flash = exp(-pow((p - 0.5) * 6.0, 2.0));
          col = mix(col, vec3(1.0), clamp(flash * 1.05, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }
      `
    },
    {
      id: 'tr_zblur', name: 'Zoom Blur',
      body: `
        void main() {
          // speed lines burst from the centre while the clips swap
          float p = uAmount;
          float e = sin(p * 3.14159);
          vec3 a = zoomBlurTex(uTex, vUv, 1.0, e * 0.7);
          vec3 b = zoomBlurTex(uTex2, vUv, 1.0, e * 0.7);
          gl_FragColor = vec4(mix(a, b, smoothstep(0.3, 0.7, p)), 1.0);
        }
      `
    },
    {
      id: 'tr_whirl', name: 'Whirl',
      body: `
        void main() {
          // the picture twists into a whirl and untwists into the new clip
          float aspect = uRes.x / uRes.y;
          float p = uAmount;
          float e = sin(p * 3.14159);
          vec2 pc = vUv - 0.5;
          pc.x *= aspect;
          float r = length(pc);
          float ang = e * 3.2 * (1.0 - smoothstep(0.0, 0.75, r));
          vec2 q = rot2(pc, ang);
          q.x /= aspect;
          gl_FragColor = vec4(mix(texAm(q + 0.5), texBm(q + 0.5), smoothstep(0.3, 0.7, p)), 1.0);
        }
      `
    },
    {
      id: 'tr_iris', name: 'Circle Reveal',
      body: `
        void main() {
          // the new clip opens like an iris from the centre
          float aspect = uRes.x / uRes.y;
          float p = smoothstep(0.0, 1.0, uAmount);
          vec2 pc = (vUv - 0.5) * vec2(aspect, 1.0);
          float R = p * (length(vec2(aspect, 1.0)) * 0.5 + 0.05);
          float m = (1.0 - smoothstep(R - 0.025, R + 0.025, length(pc))) * smoothstep(0.0, 0.03, p);
          vec3 a = texA(vUv) * (1.0 - 0.25 * p);
          vec3 col = mix(a, texB(vUv), m);
          float ring = exp(-pow((length(pc) - R) * 30.0, 2.0)) * (1.0 - uAmount) * smoothstep(0.0, 0.1, uAmount);
          gl_FragColor = vec4(col + ring * 0.25, 1.0);
        }
      `
    },
    {
      id: 'tr_wipe', name: 'Wipe',
      body: `
        void main() {
          // a soft diagonal edge sweeps across and reveals the new clip
          float d = (vUv.x + vUv.y) * 0.5;
          float edge = mix(-0.08, 1.08, smoothstep(0.0, 1.0, uAmount));
          float m = 1.0 - smoothstep(edge - 0.07, edge + 0.07, d);
          gl_FragColor = vec4(mix(texA(vUv), texB(vUv), m), 1.0);
        }
      `
    },
    {
      id: 'tr_dip', name: 'Dip to Black',
      body: `
        void main() {
          // the old clip fades to black, then the new clip fades up out of it
          float p = uAmount;
          vec3 a = texA(vUv) * (1.0 - smoothstep(0.0, 0.5, p));
          vec3 b = texB(vUv) * smoothstep(0.5, 1.0, p);
          gl_FragColor = vec4(a + b, 1.0);
        }
      `
    }
    ,
    {
      id: 'tr_over', name: 'Slide Over',
      body: `
        void main() {
          // the new clip slides over the old one, which drifts away and darkens
          float q = smoothstep(0.0, 1.0, uAmount);
          float edge = 1.0 - q;
          float inB = step(edge, vUv.x);
          vec3 a = texAm(vec2(vUv.x + q * 0.3, vUv.y)) * (1.0 - 0.45 * q);
          a *= 1.0 - 0.4 * exp(-(edge - vUv.x) * 10.0) * (1.0 - inB) * smoothstep(0.0, 0.1, q);
          gl_FragColor = vec4(mix(a, texB(vec2(vUv.x - edge, vUv.y)), inB), 1.0);
        }
      `
    }
    ,
    {
      id: 'tr_split', name: 'Open Doors',
      body: `
        void main() {
          // the old clip splits down the middle and the two halves slide apart
          float q = smoothstep(0.0, 1.0, uAmount);
          float gap = q * 0.5;
          float d = abs(vUv.x - 0.5);
          float sgn = vUv.x < 0.5 ? 1.0 : -1.0;
          vec3 a = texA(vec2(vUv.x + sgn * gap, vUv.y));
          a *= 1.0 - 0.35 * exp(-(d - gap) * 18.0) * smoothstep(0.0, 0.1, q);
          vec3 b = texB(vUv) * (0.7 + 0.3 * q);
          gl_FragColor = vec4(mix(b, a, step(gap, d)), 1.0);
        }
      `
    }
    ,
    {
      id: 'tr_blinds', name: 'Blinds',
      body: `
        void main() {
          // 8 window blinds turn and show the new clip
          float f = fract(vUv.y * 8.0);
          float t = uAmount * 1.1 - 0.05;
          float m = 1.0 - smoothstep(t - 0.03, t + 0.03, f);
          gl_FragColor = vec4(mix(texA(vUv), texB(vUv), m), 1.0);
        }
      `
    }
    ,
    {
      id: 'tr_clock', name: 'Clock Wipe',
      body: `
        void main() {
          // a clock hand sweeps around and uncovers the new clip
          vec2 c = vUv - 0.5;
          float a = atan(c.x, c.y) / 6.28318 + 0.5;
          float edge = uAmount * 1.04 - 0.02;
          float m = 1.0 - smoothstep(edge - 0.015, edge + 0.015, a);
          gl_FragColor = vec4(mix(texA(vUv), texB(vUv), m), 1.0);
        }
      `
    }
    ,
    {
      id: 'tr_pixel', name: 'Pixel Dissolve',
      body: `
        void main() {
          // the picture breaks into big blocks and rebuilds as the new clip
          float e = sin(uAmount * 3.14159);
          float cells = mix(900.0, 14.0, e);
          vec2 grid = vec2(cells, cells * uRes.y / uRes.x);
          vec2 uv = mix(vUv, (floor(vUv * grid) + 0.5) / grid, smoothstep(0.0, 0.08, e));
          gl_FragColor = vec4(mix(texA(uv), texB(uv), smoothstep(0.35, 0.65, uAmount)), 1.0);
        }
      `
    }
    ,
    {
      id: 'tr_ripple', name: 'Water Ripple',
      body: `
        void main() {
          // the picture ripples like water while it changes
          float aspect = uRes.x / uRes.y;
          float e = sin(uAmount * 3.14159);
          vec2 c = (vUv - 0.5) * vec2(aspect, 1.0);
          float d = length(c);
          vec2 dir = c / max(d, 0.0001);
          float w = sin(d * 45.0 - uAmount * 22.0) * 0.035 * e;
          vec2 uv = vUv + vec2(dir.x / aspect, dir.y) * w;
          gl_FragColor = vec4(mix(texAm(uv), texBm(uv), smoothstep(0.3, 0.7, uAmount)), 1.0);
        }
      `
    }
    ,
    {
      id: 'tr_burn', name: 'Film Burn',
      body: `
        void main() {
          // the old clip burns away with glowing orange edges
          float n = vnoise(vUv * 4.0 + 3.0) * 0.6 + vnoise(vUv * 11.0) * 0.4;
          float t = uAmount * 1.4 - 0.2;
          float m = 1.0 - smoothstep(t - 0.05, t + 0.05, n);
          float burn = exp(-pow((n - t) * 9.0, 2.0));
          vec3 glow = mix(vec3(1.0, 0.35, 0.05), vec3(1.0, 0.9, 0.5), burn) * burn;
          gl_FragColor = vec4(mix(texA(vUv), texB(vUv), m) + glow * 1.4 * sin(uAmount * 3.14159), 1.0);
        }
      `
    }
    ,
    {
      id: 'tr_leak', name: 'Light Leak',
      body: `
        void main() {
          // a warm wash of light sweeps across while the clips swap
          float e = sin(uAmount * 3.14159);
          float swept = vUv.x * 0.6 + vUv.y * 0.4;
          float band = 1.0 - smoothstep(0.0, 0.5, abs(swept - (uAmount * 1.6 - 0.3)));
          vec3 leak = mix(vec3(1.0, 0.45, 0.15), vec3(1.0, 0.9, 0.7), band * band) * band;
          vec3 col = mix(texA(vUv), texB(vUv), smoothstep(0.3, 0.7, uAmount));
          gl_FragColor = vec4(col + leak * e * 1.4, 1.0);
        }
      `
    }
    ,
    {
      id: 'tr_noise', name: 'Noise Dissolve',
      body: `
        void main() {
          // the new clip appears in random speckles with a bright edge
          float n = rand2(floor(vUv * uRes * 0.5));
          float t = uAmount * 1.12 - 0.06;
          float m = 1.0 - smoothstep(t - 0.01, t + 0.01, n);
          float edge = (1.0 - smoothstep(0.0, 0.06, abs(n - t))) * sin(uAmount * 3.14159);
          gl_FragColor = vec4(mix(texA(vUv), texB(vUv), m) + vec3(edge * 0.6), 1.0);
        }
      `
    }
    ,
    {
      id: 'tr_flip3d', name: '3D Flip',
      body: flip3dShader(false)
    },
    {
      id: 'tr_flip3dup', name: '3D Flip Up',
      body: flip3dShader(true)
    },
    {
      id: 'tr_zflip', name: 'Zoom Out Flip', defDur: 1.0, backdrop: true,
      body: `
        void main() {
          // 1) the old clip zooms out into a card, 2) the card flips over like a coin and shows the new clip on its back,
          // 3) the new clip zooms in until it fills the picture. What the card floats over comes from the transition's
          // settings: uP.rgb = a colour, uP.w = 1 for that colour, 0 for a blurred, darkened copy of the clips.
          float asp = uRes.x / uRes.y;
          float p = clamp(uAmount, 0.0, 1.0);
          float e1 = smoothstep(0.0, 0.30, p);
          float e2 = smoothstep(0.30, 0.70, p);
          float e3 = smoothstep(0.70, 1.0, p);
          float sc = 1.0 - 0.40 * e1 + 0.40 * e3;             // the card's size: 1 -> 0.6 -> 1
          float th = e2 * 3.14159265;                          // 0 to half a turn
          float D = 2.4;                                       // how far the camera is (smaller = stronger perspective)
          vec2 q = (vUv - 0.5) * vec2(asp, 1.0);
          float a = q.x / sc;
          float b = q.y / sc;
          float c = cos(th);
          float s = sin(th);
          float den = D * c - a * s;
          float t = D * c / (abs(den) < 0.0001 ? 0.0001 : den);
          float u = t * a * c + (D * t - D) * s;               // where on the card this pixel lands
          float v = t * b;
          float ta = u / asp + 0.5;
          float tb = v + 0.5;
          // rounded corners that grow while the card is small
          float rr = 0.06 * clamp((1.0 - sc) / 0.4, 0.0, 1.0);
          vec2 e = abs(vec2((ta - 0.5) * asp, tb - 0.5)) - (vec2(asp, 1.0) * 0.5 - vec2(rr));
          float dd = -(length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - rr);
          float inside = smoothstep(0.0, 2.0 / uRes.y, dd) * step(0.0, t);

          vec3 face = c >= 0.0 ? texA(clamp(vec2(ta, tb), 0.0, 1.0)) : texB(clamp(vec2(1.0 - ta, tb), 0.0, 1.0));
          float light = mix(0.35, 1.0, pow(abs(c), 0.55));     // the card gets darker the more edge-on it is

          vec3 back;
          if (uP.w > 0.5) {
            back = uP.rgb;
          } else {
            back = mix(blurSampleTex(uTex, vUv, 0.06), blurSampleTex(uTex2, vUv, 0.06), smoothstep(0.35, 0.65, p)) * 0.5;
          }
          // a soft shadow around the card while it floats
          float sh = (1.0 - smoothstep(0.0, 0.16, -dd)) * step(0.0, t) * (1.0 - inside);
          back *= 1.0 - 0.5 * sh * smoothstep(0.0, 0.1, p) * (1.0 - smoothstep(0.9, 1.0, p));
          gl_FragColor = vec4(mix(back, face * light, inside), 1.0);
        }
      `
    },
    {
      id: 'tr_flip', name: 'Card Flip',
      body: `
        void main() {
          // the picture flips over like a card and shows the new clip on its back
          float cs = cos(uAmount * 3.14159);
          float w = max(abs(cs), 0.002);
          float x = (vUv.x - 0.5) / w + 0.5;
          float inside = step(0.0, x) * step(x, 1.0);
          vec3 face = cs > 0.0 ? texA(vec2(clamp(x, 0.0, 1.0), vUv.y)) : texB(vec2(clamp(x, 0.0, 1.0), vUv.y));
          gl_FragColor = vec4(mix(vec3(0.03), face * (0.55 + 0.45 * w), inside), 1.0);
        }
      `
    }
    ,
    {
      id: 'tr_stretch', name: 'Stretch Snap',
      body: `
        void main() {
          // the old clip stretches wide and snaps into the new one
          float p = uAmount;
          float e1 = smoothstep(0.0, 0.5, p);
          float e2 = smoothstep(0.5, 1.0, p);
          vec3 a = texAm(vec2(0.5 + (vUv.x - 0.5) / (1.0 + e1 * 3.0), vUv.y));
          vec3 b = texBm(vec2(0.5 + (vUv.x - 0.5) / (1.0 + (1.0 - e2) * 3.0), vUv.y));
          gl_FragColor = vec4(mix(a, b, smoothstep(0.45, 0.55, p)), 1.0);
        }
      `
    }
    ,
    {
      id: 'tr_squeeze', name: 'Squeeze',
      body: `
        void main() {
          // the old clip is squeezed flat to the left while the new clip widens in
          float q = smoothstep(0.0, 1.0, uAmount);
          float edge = 1.0 - q;
          vec3 a = texA(vec2(vUv.x / max(edge, 0.001), vUv.y));
          vec3 b = texB(vec2((vUv.x - edge) / max(q, 0.001), vUv.y));
          gl_FragColor = vec4(vUv.x < edge ? a : b, 1.0);
        }
      `
    }
    ,
    {
      id: 'tr_prism', name: 'Prism Slide',
      body: `
        vec3 stripAt(vec2 uv, float q) {
          float s = uv.x + q;
          return s < 1.0 ? texA(vec2(max(s, 0.0), uv.y)) : texB(vec2(min(s - 1.0, 1.0), uv.y));
        }
        void main() {
          // a fast slide where red, green and blue split apart while it moves
          float p = uAmount;
          float q = p < 0.5 ? 4.0 * p * p * p : 1.0 - pow(2.0 - 2.0 * p, 3.0) * 0.5;
          float sp = sin(p * 3.14159) * 0.07;
          gl_FragColor = vec4(stripAt(vUv + vec2(sp, 0.0), q).r, stripAt(vUv, q).g, stripAt(vUv - vec2(sp, 0.0), q).b, 1.0);
        }
      `
    }
    ,
    {
      id: 'tr_glitchjump', name: 'Glitch Jump',
      body: `
        void main() {
          // the picture tears into strips and colour-splits, and jumps to the new clip somewhere around the middle
          float p = uAmount;
          float e = sin(p * 3.14159);
          float k = floor(p * 14.0);
          float band = floor(vUv.y * 18.0);
          float on = step(0.45, rand(band + k * 3.0)) * e;
          vec2 uv = vec2(vUv.x + (rand(band * 2.0 + k) - 0.5) * 0.35 * on, vUv.y);
          float s = 0.03 * e;
          float flip = step(0.5, p + (rand(k) - 0.5) * 0.25);
          vec3 a = vec3(texAm(uv + vec2(s, 0.0)).r, texAm(uv).g, texAm(uv - vec2(s, 0.0)).b);
          vec3 b = vec3(texBm(uv + vec2(s, 0.0)).r, texBm(uv).g, texBm(uv - vec2(s, 0.0)).b);
          gl_FragColor = vec4(mix(a, b, flip), 1.0);
        }
      `
    }
    ,
    {
      id: 'tr_rgbsnap', name: 'RGB Snap',
      body: `
        void main() {
          // a fast zoom snap with the colours split apart, and a white flash right on the cut
          float p = uAmount;
          float e = sin(p * 3.14159);
          vec2 uv = (vUv - 0.5) / (1.0 + e * 0.5) + 0.5;
          float s = 0.06 * e;
          float flip = smoothstep(0.42, 0.58, p);
          vec3 a = vec3(texAm(uv + vec2(s, 0.0)).r, texAm(uv).g, texAm(uv - vec2(s, 0.0)).b);
          vec3 b = vec3(texBm(uv + vec2(s, 0.0)).r, texBm(uv).g, texBm(uv - vec2(s, 0.0)).b);
          gl_FragColor = vec4(mix(a, b, flip) + vec3(0.25 * exp(-pow((p - 0.5) * 8.0, 2.0))), 1.0);
        }
      `
    }
    ,
    {
      id: 'tr_tear', name: 'Tear Away',
      body: `
        void main() {
          // strips of the old clip slide off sideways, each at its own moment, uncovering the new clip
          float band = floor(vUv.y * 14.0);
          float r = rand(band + 1.0);
          float t = clamp(uAmount * 1.6 - r * 0.6, 0.0, 1.0);
          float x = vUv.x - (r > 0.5 ? 1.0 : -1.0) * t * 1.1;
          float inside = step(0.0, x) * step(x, 1.0);
          gl_FragColor = vec4(mix(texB(vUv), texA(vec2(clamp(x, 0.0, 1.0), vUv.y)), inside), 1.0);
        }
      `
    }
    ,
    {
      id: 'tr_stutter', name: 'Stutter Cut',
      body: `
        void main() {
          // the picture flips between the two clips faster and faster, with a little zoom jitter, then lands on the new one
          float p = uAmount;
          float f = floor(pow(p, 1.5) * 12.0);
          float useB = p > 0.85 ? 1.0 : mod(f, 2.0);
          vec2 uv = (vUv - 0.5) / (1.0 + 0.04 * mod(f, 3.0) * sin(p * 3.14159)) + 0.5;
          gl_FragColor = vec4(mix(texAm(uv), texBm(uv), useB), 1.0);
        }
      `
    }
    ,
    {
      id: 'tr_datamosh', name: 'Datamosh',
      body: `
        void main() {
          // blocks of the picture slide out of place and melt into the new clip
          vec2 cell = floor(vUv * vec2(12.0, 20.0));
          float t = clamp(uAmount * 1.8 - rand2(cell) * 0.8, 0.0, 1.0);
          vec2 off = (vec2(rand2(cell + 3.0), rand2(cell + 7.0)) - 0.5) * 0.3 * sin(t * 3.14159);
          gl_FragColor = vec4(mix(texAm(vUv + off), texBm(vUv - off), smoothstep(0.4, 0.6, t)), 1.0);
        }
      `
    }
  ],

  // ---------------- how the WHOLE video starts and ends (not shown as tiles; chosen in the "Whole video" panel) ----------------
  // uAmount = how much of the "hidden" look there is: 1 = fully hidden, 0 = normal
  inout: [
    { id: 'io_black', name: 'Fade (black)', body: `
        void main() { gl_FragColor = vec4(texture2D(uTex, vUv).rgb * (1.0 - uAmount), 1.0); }` },
    { id: 'io_white', name: 'Fade (white)', body: `
        void main() { gl_FragColor = vec4(mix(texture2D(uTex, vUv).rgb, vec3(1.0), uAmount), 1.0); }` },
    { id: 'io_blur', name: 'Blur', body: `
        void main() { gl_FragColor = vec4(blurSample(vUv, 0.045 * uAmount) * (1.0 - 0.3 * uAmount), 1.0); }` },
    { id: 'io_zoom', name: 'Zoom', body: `
        void main() {
          vec3 c = zoomBlurTex(uTex, vUv, 1.0 + uAmount * 0.7, uAmount * 0.5);
          gl_FragColor = vec4(c * (1.0 - 0.6 * uAmount), 1.0);
        }` },
    { id: 'io_flash', name: 'Flash', body: `
        void main() { gl_FragColor = vec4(mix(texture2D(uTex, vUv).rgb, vec3(1.0), pow(uAmount, 2.0)), 1.0); }` },
    { id: 'io_glitch', name: 'Glitch', body: `
        void main() {
          float k = floor(uTime * 14.0);
          float band = floor(vUv.y * 16.0);
          float on = step(0.4, rand(band + k * 3.0)) * uAmount;
          vec2 uv = vec2(vUv.x + (rand(band + k) - 0.5) * 0.3 * on, vUv.y);
          float s = 0.03 * uAmount;
          vec3 c = vec3(texture2D(uTex, uv + vec2(s, 0.0)).r, texture2D(uTex, uv).g, texture2D(uTex, uv - vec2(s, 0.0)).b);
          gl_FragColor = vec4(c * (1.0 - 0.8 * uAmount * uAmount), 1.0);
        }` },
    { id: 'io_spin', name: 'Spin', body: `
        void main() {
          float a = uAmount * 0.9;
          vec2 pc = rot2(vUv - 0.5, a) / (1.0 + uAmount * 0.4) + 0.5;
          gl_FragColor = vec4(texture2D(uTex, clamp(pc, 0.0, 1.0)).rgb * (1.0 - 0.85 * uAmount), 1.0);
        }` }
  ]
};

// ---- shapes (a clip, or a picture / video on top, can be cut to a shape) ----
// shapeAlpha: how much a shape covers one spot. p = the spot inside the shown rectangle (-1 to 1 each way),
// box = half the size of that rectangle in pixels, shape = 0 rectangle (rad = how round its corners are, in pixels),
// 1 circle / oval, 2 squircle, 3 diamond, 4 hexagon. The answer is 1 inside and 0 outside, with a soft edge about one pixel wide.
const SHAPE_FN_GLSL = `
  float shapeAlpha(vec2 p, vec2 box, float shape, float rad) {
    vec2 q = p * box;
    float d;
    if (shape < 0.5) {
      vec2 e = abs(q) - (box - vec2(rad));
      d = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - rad;
    } else if (shape < 1.5) {
      float k0 = length(q / box);
      float k1 = length(q / (box * box));
      d = k1 > 0.0 ? k0 * (k0 - 1.0) / k1 : -min(box.x, box.y);
    } else if (shape < 2.5) {
      vec2 a = abs(q / box);
      float k = pow(pow(a.x, 4.0) + pow(a.y, 4.0), 0.25);
      d = (k - 1.0) * min(box.x, box.y);
    } else if (shape < 3.5) {
      vec2 a = abs(q);
      d = (a.x / box.x + a.y / box.y - 1.0) / sqrt(1.0 / (box.x * box.x) + 1.0 / (box.y * box.y));
    } else {
      vec2 a = abs(q / box);
      float d1 = (a.y - 1.0) * box.y;
      float d2 = (a.x + 0.5 * a.y - 1.0) / sqrt(1.0 / (box.x * box.x) + 0.25 / (box.y * box.y));
      d = max(d1, d2);
    }
    return clamp(0.5 - d, 0.0, 1.0);
  }
`;
// for the clip shaders: uShape / uRound come from the clip (uRound 0 to 1 = how round the rectangle's corners are, 1 = a pill)
const SHAPE_GLSL = SHAPE_FN_GLSL + `
  uniform float uShape;
  uniform float uRound;
  // uv = the spot across the kept part of the picture (0 to 1), s = the clip's size on the canvas, as in the shaders below.
  // With the plain rectangle this is the same hard edge as always.
  float rectInside(vec2 uv, float s, float vidAspect) {
    if (uShape < 0.5 && uRound < 0.001) return step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
    vec2 box = 0.5 * vec2(s * vidAspect, s) * uRes.y;
    return shapeAlpha(uv * 2.0 - 1.0, box, uShape, uRound * min(box.x, box.y));
  }
`;

// quick lookup by id, plus the "base" and "do nothing" shaders used by the editor itself
const SHADERS = {
  // base = the first step of every frame: puts a video on the canvas, whatever shape the video is.
  //   uFit = 0 fills the whole frame (the video is cropped), uFit = 1 fits the whole video inside
  //   (the empty sides get a blurred, darker copy of the same picture)
  base: {
    id: 'base', name: 'Base',
    body: `
      uniform float uVidAspect;   // video width / video height
      uniform float uZoom;        // 1 = normal, 2 = twice as big
      uniform vec2 uPos;          // moves the video: -1 to 1
      uniform float uFit;
      uniform vec4 uCrop;         // how much of the picture is cut away: left, right, top, bottom (0 to 1)
      uniform float uNeedBg;      // 1 when the video might not cover the whole canvas
      uniform float uOpacity;     // 1 = solid, 0 = invisible (what is behind it shows through)
      uniform float uBgOn;        // 1 when the user put a picture or video behind the clips
      uniform sampler2D uBg;
      uniform float uBgAspect;
      uniform sampler2D uPrev;    // the frame BEFORE this one (for smooth slow-motion)
      uniform float uBlendOn;
      uniform float uBlend;       // 0 = the frame before, 1 = this frame
      uniform sampler2D uFlow;    // optical flow between the two pictures (see flow.js): red = sideways, green = up/down, in picture widths
      uniform float uFlowOn;
      uniform vec2 uFlowSize;
      // the movement at a spot of the picture, smoothly between the small flow picture's pixels
      vec2 flowAt(vec2 uv) {
        vec2 p = uv * uFlowSize - 0.5;
        vec2 i = floor(p);
        vec2 f = p - i;
        vec2 t = 1.0 / uFlowSize;
        vec2 a = texture2D(uFlow, (i + 0.5) * t).xy;
        vec2 b = texture2D(uFlow, (i + vec2(1.5, 0.5)) * t).xy;
        vec2 c = texture2D(uFlow, (i + vec2(0.5, 1.5)) * t).xy;
        vec2 d = texture2D(uFlow, (i + 1.5) * t).xy;
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      uniform float uBgMode;      // what shows around the video: 0 = a blurred copy of it, 1 = one colour, 2 = a gradient
      uniform vec3 uBgCol1;
      uniform vec3 uBgCol2;
      uniform float uBgAngle;     // the direction of the gradient, in degrees (0 = from left to right)
      uniform sampler2D uBehind;  // text, pictures and videos the user put BEHIND the video (see through where there is nothing)
      uniform float uBehindOn;
      ${SHAPE_GLSL}

      void main() {
        float canvasAspect = uRes.x / uRes.y;
        // the part of the picture that stays after the crop, and its shape
        vec2 keep = max(vec2(0.04), vec2(1.0 - uCrop.x - uCrop.y, 1.0 - uCrop.z - uCrop.w));
        float vidAspect = uVidAspect * keep.x / keep.y;
        vec2 cropFrom = vec2(uCrop.x, uCrop.w);                // bottom-left corner of the kept part
        float cover = max(1.0, canvasAspect / vidAspect);      // big enough to fill the canvas
        float contain = min(1.0, canvasAspect / vidAspect);    // small enough to fit inside it
        float s = mix(cover, contain, uFit) * uZoom;

        vec2 centered = (vUv - 0.5 - uPos * 0.5) * vec2(canvasAspect, 1.0);
        vec2 uv = centered / (s * vec2(vidAspect, 1.0)) + 0.5;   // 0 to 1 across the kept part

        vec3 bg = vec3(0.0);
        vec3 behind = vec3(0.0);
        if (uBgOn > 0.5) {
          // the picture / video the user put behind the clip, scaled to fill the whole canvas
          float bgCover = max(1.0, canvasAspect / uBgAspect);
          vec2 customUv = (vUv - 0.5) * vec2(canvasAspect, 1.0) / (bgCover * vec2(uBgAspect, 1.0)) + 0.5;
          bg = texture2D(uBg, clamp(customUv, 0.0, 1.0)).rgb;
          behind = bg;
        } else if (uNeedBg > 0.5) {
          if (uBgMode > 1.5) {
            float ang = radians(uBgAngle);
            vec2 dir = vec2(cos(ang), -sin(ang));
            vec2 pc = (vUv - 0.5) * vec2(canvasAspect, 1.0);
            float reach = 0.5 * (abs(dir.x) * canvasAspect + abs(dir.y));
            bg = mix(uBgCol1, uBgCol2, clamp(dot(pc, dir) / reach * 0.5 + 0.5, 0.0, 1.0));
            behind = bg;
          } else if (uBgMode > 0.5) {
            bg = uBgCol1;
            behind = bg;
          } else {
            vec2 bgUv = (vUv - 0.5) * vec2(canvasAspect, 1.0) / (cover * vec2(vidAspect, 1.0)) + 0.5;
            bg = blurSample(cropFrom + clamp(bgUv, 0.0, 1.0) * keep, 0.04) * 0.55;
          }
        }
        if (uBehindOn > 0.5 && (uNeedBg > 0.5 || uBgOn > 0.5)) {
          // what the user put behind the video sits on top of the background and under the video
          vec4 bl = texture2D(uBehind, vUv);
          bg = bg * (1.0 - bl.a) + bl.rgb;
          behind = behind * (1.0 - bl.a) + bl.rgb;
        }

        float inside = rectInside(uv, s, vidAspect);
        vec2 src = cropFrom + clamp(uv, 0.0, 1.0) * keep;        // the same spot in the whole, uncropped picture
        vec3 c = texture2D(uTex, src).rgb;
        if (uBlendOn > 0.5) {
          vec3 plain = mix(texture2D(uPrev, src).rgb, c, uBlend);
          if (uFlowOn > 0.5) {
            // slide every spot along its movement: the old picture forward, the new picture back, then mix them.
            // Where the two do not agree (something appeared or was covered) fade like before.
            vec2 fl = flowAt(src);
            vec3 a = texture2D(uPrev, clamp(src - fl * uBlend, 0.0, 1.0)).rgb;
            vec3 b = texture2D(uTex, clamp(src + fl * (1.0 - uBlend), 0.0, 1.0)).rgb;
            float err = abs(dot(a - b, vec3(0.299, 0.587, 0.114)));
            c = mix(mix(a, b, uBlend), plain, smoothstep(0.08, 0.22, err));
          } else {
            c = plain;
          }
        }
        gl_FragColor = vec4(mix(behind, mix(bg, c, inside), uOpacity), 1.0);
      }
    `
  },
  // maskmix = used after an effect that is limited to the person (or to everything except the person):
  //   uTex = the picture before the effect, uTex2 = the picture after it. Mixes the two through the outline.
  maskmix: {
    id: 'maskmix', name: 'Outline mix',
    body: `
      uniform sampler2D uMask;      // the outline of the person: bright = person (a small picture of the video)
      uniform float uMaskMode;      // 1 = the effect shows on the person, 0 = it shows everywhere except the person
      uniform float uVidAspect;
      uniform float uZoom;
      uniform vec2 uPos;
      uniform float uFit;
      uniform vec4 uCrop;
      ${SHAPE_GLSL}

      // how much "person" there is at this spot of the canvas (0 to 1). The spot is found the same way the "base"
      // shader finds it: through the clip's zoom, position, fit and crop.
      float personAt(vec2 at) {
        float canvasAspect = uRes.x / uRes.y;
        vec2 keep = max(vec2(0.04), vec2(1.0 - uCrop.x - uCrop.y, 1.0 - uCrop.z - uCrop.w));
        float vidAspect = uVidAspect * keep.x / keep.y;
        float cover = max(1.0, canvasAspect / vidAspect);
        float contain = min(1.0, canvasAspect / vidAspect);
        float s = mix(cover, contain, uFit) * uZoom;
        vec2 centered = (at - 0.5 - uPos * 0.5) * vec2(canvasAspect, 1.0);
        vec2 uv = centered / (s * vec2(vidAspect, 1.0)) + 0.5;
        float inside = rectInside(uv, s, vidAspect);
        vec2 src = vec2(uCrop.x, uCrop.w) + clamp(uv, 0.0, 1.0) * keep;
        float m = texture2D(uMask, src).r * inside;
        return smoothstep(0.3, 0.7, m);      // the outline is a small picture: sharpen its soft edge a little
      }

      void main() {
        float m = personAt(vUv);
        float k = mix(1.0 - m, m, uMaskMode);
        gl_FragColor = mix(texture2D(uTex, vUv), texture2D(uTex2, vUv), k);
      }
    `
  },
  // maskrestore = used after stickers that go BEHIND the person: draws the saved picture (uTex) back over them,
  //   only where the person is. (It draws on top of what is on the canvas, so blending must be switched on.)
  maskrestore: {
    id: 'maskrestore', name: 'Outline restore',
    body: `
      uniform sampler2D uMask;      // the outline of the person: bright = person (a small picture of the video)
      uniform float uMaskMode;      // 1 = the effect shows on the person, 0 = it shows everywhere except the person
      uniform float uVidAspect;
      uniform float uZoom;
      uniform vec2 uPos;
      uniform float uFit;
      uniform vec4 uCrop;
      ${SHAPE_GLSL}

      // how much "person" there is at this spot of the canvas (0 to 1). The spot is found the same way the "base"
      // shader finds it: through the clip's zoom, position, fit and crop.
      float personAt(vec2 at) {
        float canvasAspect = uRes.x / uRes.y;
        vec2 keep = max(vec2(0.04), vec2(1.0 - uCrop.x - uCrop.y, 1.0 - uCrop.z - uCrop.w));
        float vidAspect = uVidAspect * keep.x / keep.y;
        float cover = max(1.0, canvasAspect / vidAspect);
        float contain = min(1.0, canvasAspect / vidAspect);
        float s = mix(cover, contain, uFit) * uZoom;
        vec2 centered = (at - 0.5 - uPos * 0.5) * vec2(canvasAspect, 1.0);
        vec2 uv = centered / (s * vec2(vidAspect, 1.0)) + 0.5;
        float inside = rectInside(uv, s, vidAspect);
        vec2 src = vec2(uCrop.x, uCrop.w) + clamp(uv, 0.0, 1.0) * keep;
        float m = texture2D(uMask, src).r * inside;
        return smoothstep(0.3, 0.7, m);      // the outline is a small picture: sharpen its soft edge a little
      }

      void main() {
        float m = personAt(vUv);
        gl_FragColor = vec4(texture2D(uTex, vUv).rgb, 1.0) * m;
      }
    `
  },
  none: {
    id: 'none', name: 'None',
    body: `
      void main() {
        gl_FragColor = texture2D(uTex, vUv);
      }
    `
  }
};
Object.keys(LIBRARY).forEach((kind) => {
  LIBRARY[kind].forEach((entry) => {
    entry.kind = kind;
    SHADERS[entry.id] = entry;
  });
});

// what a new item starts with when you add it
const DEFAULTS = {
  effect: { amount: 0.5, dur: 2 },
  filter: { amount: 1.0, dur: 3 },
  transition: { dur: 1.0 }
};
