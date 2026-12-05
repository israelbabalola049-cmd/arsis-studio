// Launch intro window. main.js opens this see-through window first, and the app loads behind it.
//   1. wait until the picture is decoded, then say "ready" (main.js then shows this window)
//   2. main.js says "start": the picture and words appear and the R flips
//   3. main.js says "leave" once the app has drawn its first picture: the picture fades down, the words fade up, the dark
//      base fades and the app shows through. A click or a key makes it leave as soon as the app is ready, and faster.
(() => {
  const bridge = window.introBridge;
  const body = document.body;
  const img = document.querySelector('.li-pic');
  let started = false;
  let left = false;

  const ready = () => { if (bridge) requestAnimationFrame(() => requestAnimationFrame(() => bridge.ready())); };
  if (img && img.decode) img.decode().then(ready, ready); else ready();

  if (!bridge) { body.classList.add('go'); return; }          // no connection to the app: just show the intro
  bridge.onStart(() => { started = true; body.classList.add('go'); });
  bridge.onLeave((quick) => {
    left = true;
    body.classList.add('go', quick ? 'leave-quick' : 'leave');
  });

  const skip = () => { if (!left) bridge.skip(); };
  window.addEventListener('keydown', skip, true);
  window.addEventListener('pointerdown', skip, true);
})();
