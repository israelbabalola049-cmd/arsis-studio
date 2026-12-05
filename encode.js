// ===================== Arsis Studio: how the video file is made =====================
// The app sends raw pictures to FFmpeg. These settings decide what the MP4 looks like and how big it gets.
//
//  quality     what you see in the export window: small file / balanced / high quality
//  crf         the quality target of x264 (lower number = better picture, bigger file)
//  maxrate     a ceiling on the data per second. Busy pictures (glitch, noise, confetti) would otherwise make the file huge
//  preset      how hard the computer works to squeeze the file (veryfast = quick, faster = a bit smaller)
//
// The colors are tagged as "bt709" (the standard for HD video). Without that tag players guess, and the colors come out a bit off.

const QUALITY = {
  small:    { crf: 25, preset: 'veryfast', bitsPerPixel: 0.07 },
  balanced: { crf: 21, preset: 'veryfast', bitsPerPixel: 0.12 },
  high:     { crf: 18, preset: 'faster',   bitsPerPixel: 0.20 }
};

function qualityName(q) {
  return Object.prototype.hasOwnProperty.call(QUALITY, q) ? q : 'balanced';
}

// the data ceiling in kilobits per second for this size, frame rate and quality
function maxrateKbps(width, height, fps, quality) {
  const q = QUALITY[qualityName(quality)];
  return Math.max(500, Math.round((width * height * fps * q.bitsPerPixel) / 1000));
}

// the frames arrive upside down (that is how WebGL reads pixels): flip them back, and turn the RGB picture into
// HD video colors (bt709, limited range) in one clean step
const VIDEO_FILTER = 'vflip,scale=out_color_matrix=bt709:out_range=tv:flags=bicubic,format=yuv420p';

function videoArgs(o) {
  const q = QUALITY[qualityName(o.quality)];
  const rate = maxrateKbps(o.width, o.height, o.fps, o.quality);
  return [
    '-c:v', 'libx264', '-preset', q.preset, '-crf', String(q.crf),
    '-maxrate', rate + 'k', '-bufsize', rate + 'k',
    '-profile:v', 'high', '-pix_fmt', 'yuv420p',
    '-g', String(Math.max(1, Math.round(o.fps * 2))),
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-movflags', '+faststart'
  ];
}

module.exports = { QUALITY, qualityName, maxrateKbps, VIDEO_FILTER, videoArgs };
