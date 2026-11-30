import {
  absDiff,
  averageGray,
  grayscaleFromRGBA,
  gridMeans,
  meanAbs,
  poseMatches,
  stepEnergy,
} from './vision-math.js';

const WIDTH = 96;
const HEIGHT = 72;

function boot() {
  if (typeof document === 'undefined') return;

  const slug = document.body.dataset.slug || '';
  const mission = document.body.dataset.mission || '';
  let config = {};
  try {
    config = JSON.parse(document.body.dataset.config || '{}');
  } catch {
    config = {};
  }

  let release = document.body.dataset.clearance === '1';
  if (!release) {
    window.addEventListener('beforeunload', (event) => {
      if (release) return;
      event.preventDefault();
      event.returnValue = '';
    });
  }

  document.addEventListener('submit', () => {
    release = true;
  });

  if (location.search.includes('miss=')) {
    history.replaceState({}, '', location.pathname);
  }

  const root = document.querySelector('#mission-root');
  if (!root || release) return;

  const finish = (fields) => report(slug, fields, () => {
    release = true;
  }, () => {
    release = false;
  });

  if (mission === 'dancing-censor') mountDance(root, config, finish);
  else if (mission === 'funny-pose') mountPose(root, config, finish);
  else if (mission === 'moving-target') mountTarget(root, config, finish);
}

async function report(slug, fields, arm, disarm) {
  arm();
  let response;
  try {
    response = await fetch(`/c/${encodeURIComponent(slug)}/complete`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams(fields),
    });
  } catch {
    disarm();
    setStatus('The page could not reach the booth. Try again.');
    return;
  }
  if (response.ok) {
    location.assign(`/c/${encodeURIComponent(slug)}`);
    return;
  }
  disarm();
  let message = 'Not yet.';
  try {
    const data = await response.json();
    if (data.error) message = data.error;
  } catch {
    message = 'Not yet.';
  }
  setStatus(message);
}

function setStatus(text) {
  const el = document.querySelector('#mission-status');
  if (el) el.textContent = text;
}

function analyzer() {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return {
    snap(video) {
      ctx.drawImage(video, 0, 0, WIDTH, HEIGHT);
      return grayscaleFromRGBA(ctx.getImageData(0, 0, WIDTH, HEIGHT).data);
    },
  };
}

async function openCamera() {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera');
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 } },
  });
}

function stopStream(stream) {
  if (!stream) return;
  for (const track of stream.getTracks()) track.stop();
}

function cameraMarkup(kind) {
  const overlay = kind === 'dance'
    ? '<div class="censor-bar" aria-hidden="true"></div>'.repeat(4)
    : '<div class="pose-guide" hidden></div>';
  return `<div class="monitor"><video playsinline muted></video>${overlay}</div>
    <p class="caption">Preview only. Not recorded.</p>
    <p id="mission-status" class="meter-label" aria-live="polite">The camera stays in this browser. Nothing is uploaded.</p>
    <progress id="mission-meter" max="100" value="0"></progress>
    <button type="button" class="paper-button" id="arm">Open the camera</button>`;
}

function mountDance(root, config, finish) {
  root.innerHTML = cameraMarkup('dance');
  const goal = Number(config.motionGoal) || 80;
  armCamera(root, (ctx) => {
    let prev = null;
    let energy = 0;
    let done = false;
    const bars = [...root.querySelectorAll('.censor-bar')];
    const meter = root.querySelector('progress');
    const loop = () => {
      if (done) return;
      const frame = ctx.eye.snap(ctx.video);
      if (prev) {
        const step = stepEnergy(energy, meanAbs(absDiff(prev, frame)), { goal });
        energy = step.energy;
        meter.value = Math.round(step.progress * 100);
        setStatus(step.progress >= 1 ? 'The censors gave up.' : 'Keep moving. The bars are watching.');
        bars.forEach((bar, index) => {
          const local = Math.min(1, Math.max(0, step.progress * 1.2 - index * 0.06));
          bar.style.transform = `scaleY(${(1 - local).toFixed(3)})`;
        });
        if (step.progress >= 1) {
          done = true;
          ctx.stop();
          finish({ local: 'passed' });
          return;
        }
      }
      prev = frame;
      ctx.timer = window.setTimeout(loop, 100);
    };
    loop();
  });
}

function mountPose(root, config, finish) {
  root.innerHTML = cameraMarkup('pose');
  const pose = config.pose === 'peekaboo' ? 'peekaboo' : 'hands-up';
  const need = Math.max(1, Number(config.holdSeconds) || 2) * 1000;
  armCamera(root, (ctx) => {
    const meter = root.querySelector('progress');
    const guide = root.querySelector('.pose-guide');
    const samples = [];
    let baseline = null;
    let held = 0;
    let last = performance.now();
    const armUntil = performance.now() + 1600;
    let done = false;
    const loop = () => {
      if (done) return;
      const now = performance.now();
      const frame = ctx.eye.snap(ctx.video);
      if (!baseline) {
        samples.push(frame);
        setStatus('Stand in frame with your hands down.');
        if (now >= armUntil && samples.length >= 8) {
          baseline = averageGray(samples);
          if (guide) {
            guide.hidden = false;
            guide.classList.add(pose);
          }
          setStatus(pose === 'peekaboo' ? 'Cover your face and hold.' : 'Both hands up. Hold it.');
        }
      } else {
        const means = gridMeans(absDiff(baseline, frame), WIDTH, HEIGHT);
        const dt = Math.min(250, now - last);
        if (poseMatches(means, pose)) held += dt;
        else held = Math.max(0, held - dt * 0.75);
        meter.value = Math.min(100, Math.round((held / need) * 100));
        setStatus(held > 0 ? 'Holding the pose.' : 'The pose slipped.');
        if (held >= need) {
          done = true;
          ctx.stop();
          finish({ local: 'passed' });
          return;
        }
      }
      last = now;
      ctx.timer = window.setTimeout(loop, 100);
    };
    loop();
  });
}

function armCamera(root, begin) {
  const button = root.querySelector('#arm');
  button.addEventListener('click', async function arm() {
    button.removeEventListener('click', arm);
    button.disabled = true;
    let stream;
    try {
      stream = await openCamera();
    } catch {
      button.disabled = false;
      button.addEventListener('click', arm);
      setStatus('Camera unavailable. Nothing was uploaded. The word you were given still works.');
      return;
    }
    const video = root.querySelector('video');
    video.srcObject = stream;
    video.muted = true;
    const ctx = {
      video,
      eye: analyzer(),
      timer: 0,
      stop() {
        window.clearTimeout(this.timer);
        stopStream(stream);
      },
    };
    window.addEventListener('pagehide', () => ctx.stop(), { once: true });
    const start = () => {
      button.hidden = true;
      begin(ctx);
    };
    try {
      await video.play();
      start();
    } catch {
      button.hidden = false;
      button.disabled = false;
      button.textContent = 'Start preview';
      setStatus('Tap once more to start the preview. It stays on this page.');
      button.addEventListener('click', async function preview() {
        button.removeEventListener('click', preview);
        try {
          await video.play();
        } catch {
          setStatus('The preview did not start. The word you were given still works.');
          return;
        }
        start();
      });
    }
  });
}

function mountTarget(root, config, finish) {
  const need = Math.max(1, Number(config.hits) || 5);
  let hits = 0;
  root.innerHTML = `<div class="yard"><button type="button" class="moth">moth</button></div>
    <p id="mission-status" class="meter-label" aria-live="polite">0 / ${need}</p>`;
  const yard = root.querySelector('.yard');
  const moth = root.querySelector('.moth');
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const place = () => {
    const roomX = Math.max(0, yard.clientWidth - moth.offsetWidth);
    const roomY = Math.max(0, yard.clientHeight - moth.offsetHeight);
    moth.style.left = `${Math.random() * roomX}px`;
    moth.style.top = `${Math.random() * roomY}px`;
  };
  place();
  const timer = window.setInterval(place, calm ? 1400 : 700);
  if (!calm) {
    moth.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'mouse' && Math.random() < 0.4) place();
    });
  }
  moth.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    hits += 1;
    setStatus(`${hits} / ${need}`);
    if (hits >= need) {
      window.clearInterval(timer);
      moth.disabled = true;
      finish({ hits: String(hits) });
      return;
    }
    place();
  });
}

boot();
