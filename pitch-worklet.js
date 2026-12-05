// ===================== Arsis Studio: pitch shifter (preview) =====================
// Makes a sound higher or lower WITHOUT making it faster or slower. It runs in the browser's sound thread
// (an AudioWorklet), and audio.js loads it the first time a clip or audio file gets a pitch.
//
// How it works (a "two-tap delay line"):
//   - the sound is written into a small ring of memory, all the time
//   - two readers walk through that ring at a different speed than the writer. A reader that walks faster
//     than the writer plays the sound higher, a slower one plays it lower.
//   - a reader cannot walk forever (it would catch up with the writer), so it jumps back every 80 milliseconds.
//     The two readers are half a turn apart, and each one fades out right before its jump,
//     so the jump is never heard.
// It adds about 40 milliseconds of delay, and on a very pure note (a whistle, a sine) the pitch can be a little off
// (usually under 15 cents, a cent = a hundredth of a semitone). Music and voices are less affected.
// A longer run means a more accurate pitch but more delay; 80 ms was the best middle (measured, see the notes).
// audio.js switches it off completely when the pitch is 0.
//
// The export uses FFmpeg for the same job (see main.js). They sound close, not identical.

class PitchShifter extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'ratio', defaultValue: 1, minValue: 0.25, maxValue: 4, automationRate: 'k-rate' }];
  }

  constructor() {
    super();
    this.win = Math.max(64, Math.round(sampleRate * 0.08));   // how long one reader runs before it jumps back (samples)
    this.size = 16384;                                         // the ring of memory (a power of two)
    while (this.size < this.win * 3) this.size *= 2;
    this.mask = this.size - 1;
    this.ring = [new Float32Array(this.size), new Float32Array(this.size)];
    this.w = 0;       // where the writer is
    this.phase = 0;   // where the first reader is in its turn (0 to 1); the second one is half a turn ahead
  }

  process(inputs, outputs, parameters) {
    const out = outputs[0];
    const inp = inputs[0];
    const n = out[0].length;
    const ratio = parameters.ratio[0];
    const step = (1 - ratio) / this.win;                       // how far a reader's turn moves per sample
    const channels = Math.min(out.length, 2);
    const ring = this.ring;
    const mask = this.mask;
    const win = this.win;
    let w = this.w;
    let phase = this.phase;
    for (let i = 0; i < n; i++) {
      for (let ch = 0; ch < channels; ch++) {
        const src = inp && inp[ch] ? inp[ch] : (inp && inp[0] ? inp[0] : null);
        ring[ch][w & mask] = src ? src[i] : 0;
      }
      // the two readers: how far behind the writer each one is (in samples), and how loud it is (Hann window, the two add up to 1)
      let p1 = phase;
      let p2 = phase + 0.5;
      if (p2 >= 1) p2 -= 1;
      const d1 = p1 * win + 2;
      const d2 = p2 * win + 2;
      const g1 = 0.5 - 0.5 * Math.cos(2 * Math.PI * p1);
      const g2 = 0.5 - 0.5 * Math.cos(2 * Math.PI * p2);
      for (let ch = 0; ch < channels; ch++) {
        const buf = ring[ch];
        let a = w - d1;
        let k = Math.floor(a);
        let f = a - k;
        const s1 = buf[k & mask] * (1 - f) + buf[(k + 1) & mask] * f;
        a = w - d2;
        k = Math.floor(a);
        f = a - k;
        const s2 = buf[k & mask] * (1 - f) + buf[(k + 1) & mask] * f;
        out[ch][i] = s1 * g1 + s2 * g2;
      }
      w++;
      phase += step;
      phase -= Math.floor(phase);                              // keep it between 0 and 1
    }
    this.w = w & 0x3fffffff;
    this.phase = phase;
    return true;
  }
}

registerProcessor('arsis-pitch', PitchShifter);
