/* RAF Garage - scroll choreography.
 *
 * The page is one continuous shot. A single fixed WebGL stage carries the panther from the
 * dark garage in the hero to the final call to action, and every pose, camera move and light
 * change on it is a function of scroll position. Nothing here listens to the scroll event
 * directly; ScrollTrigger owns the timeline.
 */

import { PantherStage, detectTier, WALK, RUN } from './panther-stage.js';

/* ------------------------------------------------------------------------------------ *
 * Tuning.
 *
 * headlightAt: the second in the hero video at which the car's headlights come on.
 * The story seeks the video to `headlightAt - headlightLead` at the moment the reader
 * scrolls into beat 2, so the lamps fire on screen exactly as the page lights up.
 * Measure it once against the real clip and set it here; nothing else needs changing.
 * ------------------------------------------------------------------------------------ */
const CONFIG = Object.assign({
  videoId: 'HE3oDxs9hvE',
  headlightAt: 6.0,
  headlightLead: 1.4,
  loopBackTo: 3.0,
  tier: null,          // force 'low' | 'mid' | 'high'; null auto-detects
}, window.RAF_CONFIG || {});

const gsap = window.gsap;
const ScrollTrigger = window.ScrollTrigger;
gsap.registerPlugin(ScrollTrigger);

const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const TIER = CONFIG.tier || detectTier();
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/* ==== boot ============================================================================ */

const boot = $('#boot');
const bootFill = $('#bootFill');
let bootPct = 0;
const setBoot = (p) => {
  bootPct = Math.max(bootPct, p);
  if (bootFill) bootFill.style.width = `${Math.round(bootPct * 100)}%`;
};

function endBoot() {
  setBoot(1);
  boot?.classList.add('is-done');
  document.body.classList.remove('is-locked');
  gsap.to('.hero__eyebrow', { opacity: 1, duration: 0.8, delay: 0.15, ease: 'power2.out' });
  gsap.from('.hero__title .ln > span', {
    yPercent: 128, duration: 1.15, ease: 'expo.out', stagger: 0.08, delay: 0.1,
  });
  gsap.from('.hero__sub, .hero__btns', {
    opacity: 0, y: 22, duration: 0.9, ease: 'power3.out', stagger: 0.1, delay: 0.45,
  });
  ScrollTrigger.refresh();
}

/* ==== the panther stage =============================================================== */

const canvas = $('#pantherCanvas');
const stage = new PantherStage(canvas, {
  tier: TIER,
  srcFull: 'assets/panther/panther.glb',
  srcMobile: 'assets/panther/panther-mobile.glb',
});

/* One accumulator for the whole page. `cycles` is total gait cycles walked; travel is
   derived from it so the paws stay planted instead of skating. */
function setGait(mode, cycles) {
  const G = mode === 'run' ? RUN : WALK;
  stage.setMode(mode);
  stage.setPhase(cycles);
  stage.setTravel(cycles * (G.stride / G.duty));
}

/* ==== the hero video ================================================================== */
/* The existing YouTube clip is kept as the hero. It is not scrubbed (YouTube cannot seek
   smoothly enough for that); instead it is parked in the dark, then cued so the headlight
   frame lands on the beat where the page turns on. If the player never arrives, a still
   from the same shoot stands in and the rest of the story is unaffected. */

const videoWrap = $('#heroVideo');
let player = null;
let playerReady = false;
let cued = false;

function mountVideo() {
  if (REDUCED) { fallbackVideo(); return; }
  const tag = document.createElement('script');
  tag.src = 'https://www.youtube.com/iframe_api';
  tag.async = true;
  tag.onerror = fallbackVideo;
  document.head.appendChild(tag);

  const timeout = setTimeout(() => { if (!playerReady) fallbackVideo(); }, 6000);

  window.onYouTubeIframeAPIReady = () => {
    player = new window.YT.Player('heroVideoFrame', {
      videoId: CONFIG.videoId,
      playerVars: {
        autoplay: 1, mute: 1, controls: 0, loop: 1, playlist: CONFIG.videoId,
        modestbranding: 1, playsinline: 1, rel: 0, disablekb: 1, fs: 0, iv_load_policy: 3,
      },
      events: {
        onReady: (e) => {
          clearTimeout(timeout);
          playerReady = true;
          e.target.mute();
          e.target.playVideo();
          // Park before the headlight beat and hold there.
          e.target.seekTo(0, true);
          videoWrap.classList.add('is-live');
          setBoot(0.75);
        },
        onStateChange: (e) => {
          // Keep the clip circling the headlight moment once it has fired.
          if (e.data === window.YT.PlayerState.ENDED && cued) e.target.seekTo(CONFIG.loopBackTo, true);
        },
      },
    });
  };
}

function fallbackVideo() {
  if (playerReady || videoWrap.querySelector('.stage__poster')) return;
  const img = document.createElement('img');
  img.className = 'stage__poster';
  img.src = 'assets/images/wallpaperflare.com-wallpaper.jpg';
  img.alt = '';
  img.setAttribute('aria-hidden', 'true');
  videoWrap.appendChild(img);
  videoWrap.classList.add('is-live');
  setBoot(0.75);
}

function cueHeadlights() {
  if (cued) return;
  cued = true;
  if (playerReady && player) {
    const at = Math.max(0, CONFIG.headlightAt - CONFIG.headlightLead);
    try { player.seekTo(at, true); player.playVideo(); } catch (_) { /* player torn down */ }
  }
}

/* ==== act 1: the hero ================================================================= */
/* Four beats over one pinned screen: darkness, headlights, the reveal, the hand-off. */

const BEATS = $$('.beat');
const setBeat = (i) => BEATS.forEach((b, n) => b.classList.toggle('is-on', n === i));

function actHero() {
  const hero = $('#hero');
  if (!hero || REDUCED) { setBeat(0); return; }

  const grade = $('#heroGrade');
  const stageEl = $('#stage');
  const plate = $('#plateGroup');
  const copy = $('.hero__copy');

  ScrollTrigger.create({
    trigger: hero,
    start: 'top top',
    end: 'bottom bottom',
    scrub: true,
    onUpdate: (self) => {
      const p = self.progress;

      /* --- beat 1: darkness (0 - 0.22) ------------------------------------------------
         The car is barely there. The panther is a seated shape at the edge of the light. */
      if (p < 0.22) setBeat(0);
      else if (p < 0.46) setBeat(1);
      else if (p < 0.76) setBeat(2);
      else setBeat(3);

      // The ink over the video thins out as the lamps come up.
      const lift = clamp01((p - 0.16) / 0.26);
      grade.style.opacity = String(0.88 - 0.36 * lift);

      /* --- beat 2: the headlights (0.22 - 0.46) -------------------------------------- */
      if (p > 0.2) cueHeadlights();
      const beam = clamp01((p - 0.2) / 0.24);
      stageEl.style.setProperty('--beam-on', String(beam * 0.9));
      stageEl.style.setProperty('--haze-on', String(clamp01((p - 0.1) / 0.3)));
      stage.setHeadlight(beam);

      /* --- beat 3: the reveal (0.46 - 0.76) ------------------------------------------
         The panther is lit by the same lamps that just came on, and stands into them. */
      const rise = clamp01((p - 0.42) / 0.3);
      stage.setMode('sit');
      stage.setRise(rise);
      stage.setTravel(0);

      // The camera walks in from a wide, low three-quarter to a close head framing.
      const k = clamp01((p - 0.16) / 0.7);
      stage.setCamera(
        [4.4 - 1.1 * k, 1.95 - 0.5 * k, 10.4 - 2.4 * k],
        [-0.75 + 0.2 * k, 1.5 - 0.32 * k, 0.2 + 0.1 * k],
        29 - 1.5 * k
      );
      stage.setExposure(0.72 + 0.5 * beam);

      // Panther fades up out of the dark rather than cutting in.
      canvas.style.opacity = String(clamp01((p - 0.12) / 0.22));

      /* --- beat 4: the hand-off (0.76 - 1) --------------------------------------------
         No cut. The whole composition scales and blurs away while the next act rises
         through it. */
      const out = clamp01((p - 0.76) / 0.24);
      plate.style.transform = `scale(${1 + out * 0.22})`;
      plate.style.filter = out > 0 ? `blur(${out * 16}px)` : '';
      plate.style.opacity = String(1 - out);
      if (copy) {
        copy.style.opacity = String(clamp01(1 - (p - 0.6) / 0.22));
        copy.style.transform = `translateY(${-p * 60}px)`;
      }
    },
  });
}

/* ==== act 2: the services ============================================================= */
/* The six real services, one screen each. The panther walks the length of the sequence in
   the background so the cuts between services read as one camera move, not six cards. */

function actServices() {
  const sec = $('#services');
  if (!sec) return;
  const slides = $$('.svc__slide', sec);
  if (!slides.length) return;
  const counter = $('#svcCount');
  const n = slides.length;

  if (REDUCED) {
    slides.forEach((s) => { s.style.opacity = 1; s.style.visibility = 'visible'; });
    return;
  }

  gsap.set(slides, { opacity: 0, visibility: 'hidden' });
  gsap.set(slides[0], { opacity: 1, visibility: 'visible' });

  ScrollTrigger.create({
    trigger: sec,
    start: 'top top',
    end: () => `+=${n * 90}%`,
    pin: '.svc__pin',
    scrub: 0.6,
    invalidateOnRefresh: true,
    onUpdate: (self) => {
      const t = self.progress * n;          // 0..n across the whole sequence
      const idx = Math.min(n - 1, Math.floor(t));
      const local = t - idx;                // 0..1 within the current service

      slides.forEach((slide, i) => {
        // Each service holds, then hands over in the last third of its own screen.
        let o = 0;
        if (i === idx) o = 1 - clamp01((local - 0.68) / 0.32);
        else if (i === idx + 1) o = clamp01((local - 0.68) / 0.32);
        slide.style.opacity = String(o);
        slide.style.visibility = o > 0.002 ? 'visible' : 'hidden';

        const img = slide.firstElementChild?.querySelector('img');
        if (img && o > 0.002) {
          // Slow push on the live frame; the incoming one starts wider.
          const local2 = i === idx ? local : local - 1;
          img.style.transform = `scale(${1.16 - 0.1 * clamp01(local2 + 0.3)}) translateY(${local2 * -22}px)`;
        }
      });

      if (counter) counter.textContent = `${String(idx + 1).padStart(2, '0')} / ${String(n).padStart(2, '0')}`;

      // The panther walks the whole section, seen from a low lateral tracking position.
      setGait('walk', self.progress * n * 1.35);
      stage.setYaw(0);
      stage.setHeadlight(0.62);
      stage.setExposure(1.05);
      stage.setCamera([11.5, 3.2, 5.0], [-2.6, 2.25, 0.2], 26);
      $('#stage').style.setProperty('--beam-on', '0.1');
      $('#stage').style.setProperty('--haze-on', '0.5');
      canvas.style.opacity = String(0.42 * Math.sin(Math.PI * clamp01(self.progress)) + 0.08);
    },
  });
}

/* ==== act 3: the process ============================================================== */

function actProcess() {
  const steps = $$('.step');
  if (!steps.length) return;

  steps.forEach((step) => {
    ScrollTrigger.create({
      trigger: step,
      start: 'top 72%',
      end: 'bottom 34%',
      onToggle: (self) => step.classList.toggle('is-lit', self.isActive),
    });
  });

  if (REDUCED) return;

  // Precision, read as a steady walk across the stage behind the steps.
  const sec = $('#process');
  ScrollTrigger.create({
    trigger: sec,
    start: 'top bottom',
    end: 'bottom top',
    scrub: true,
    onUpdate: (self) => {
      setGait('walk', 4 + self.progress * 5.5);
      stage.setYaw(0.42);
      stage.setHeadlight(0.45);
      stage.setExposure(0.95);
      stage.setCamera([6.4, 2.6, 6.2], [0, 1.55, 0.2], 31);
      $('#stage').style.setProperty('--beam-on', '0.08');
      canvas.style.opacity = String(0.3 * Math.sin(Math.PI * clamp01(self.progress)));
    },
  });
}

/* ==== act 4: before / after =========================================================== */

function actBeforeAfter() {
  const stageEl = $('#baStage');
  if (!stageEl) return;
  const before = $('#baBefore');
  const after = $('#baAfter');
  const pairs = $$('.ba__pick button');
  let dragging = false;

  const setSplit = (pct) => {
    const v = Math.max(0, Math.min(100, pct));
    stageEl.style.setProperty('--split', `${v}%`);
    // The transformation is not only a wipe: the light comes up with it.
    stageEl.style.setProperty('--lift', String(v / 100));
    after.style.filter = `brightness(${0.9 + 0.16 * (v / 100)})`;
  };

  const fromEvent = (e) => {
    const r = stageEl.getBoundingClientRect();
    const x = (e.touches ? e.touches[0].clientX : e.clientX) - r.left;
    setSplit((x / r.width) * 100);
  };

  stageEl.addEventListener('pointerdown', (e) => {
    dragging = true;
    stageEl.setPointerCapture?.(e.pointerId);
    fromEvent(e);
  });
  stageEl.addEventListener('pointermove', (e) => { if (dragging) fromEvent(e); });
  stageEl.addEventListener('pointerup', () => { dragging = false; });
  stageEl.addEventListener('pointercancel', () => { dragging = false; });
  // Hovering alone nudges the split, so the interaction is discoverable without a drag.
  stageEl.addEventListener('pointermove', (e) => { if (!dragging && e.pointerType === 'mouse') fromEvent(e); });

  stageEl.addEventListener('keydown', (e) => {
    const cur = parseFloat(getComputedStyle(stageEl).getPropertyValue('--split')) || 50;
    if (e.key === 'ArrowLeft') { setSplit(cur - 4); e.preventDefault(); }
    if (e.key === 'ArrowRight') { setSplit(cur + 4); e.preventDefault(); }
  });

  pairs.forEach((btn) => {
    btn.addEventListener('click', () => {
      pairs.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      before.src = btn.dataset.before;
      after.src = btn.dataset.after;
      gsap.fromTo(stageEl, { opacity: 0.35 }, { opacity: 1, duration: 0.55, ease: 'power2.out' });
      setSplit(50);
    });
  });

  setSplit(50);

  if (REDUCED) return;
  // The wipe rides in with the section, so the first thing the reader sees is the reveal.
  ScrollTrigger.create({
    trigger: stageEl,
    start: 'top 80%',
    end: 'top 30%',
    scrub: true,
    onUpdate: (self) => { if (!dragging) setSplit(14 + self.progress * 44); },
  });
}

/* ==== act 5: the gallery ============================================================== */

function actGallery() {
  const sec = $('#work');
  const track = $('#galTrack');
  if (!sec || !track || REDUCED) return;
  if (window.matchMedia('(max-width: 860px)').matches) return;   // native scroll on phones

  const distance = () => Math.max(0, track.scrollWidth - window.innerWidth + 80);

  gsap.to(track, {
    x: () => -distance(),
    ease: 'none',
    scrollTrigger: {
      trigger: sec,
      start: 'top top',
      end: () => `+=${distance()}`,
      pin: '.gal__pin',
      scrub: 0.8,
      invalidateOnRefresh: true,
    },
  });
}

/* ==== act 6: the close ================================================================ */
/* The panther comes back, at a run, and settles as the reader reaches the phone number. */

function actEnd() {
  const sec = $('#contact');
  if (!sec || REDUCED) return;

  ScrollTrigger.create({
    trigger: sec,
    start: 'top bottom',
    end: 'bottom bottom',
    scrub: true,
    onUpdate: (self) => {
      const p = self.progress;
      if (p < 0.62) {
        setGait('run', p * 9);
        stage.setYaw(-0.28);
        stage.setCamera([7.4 - p * 1.6, 1.5, 5.4 - p * 1.2], [0, 0.95, 0.3], 31);
      } else {
        // Arrives, turns in, sits back down: the story closes where it opened.
        const s = clamp01((p - 0.62) / 0.38);
        stage.setMode('sit');
        stage.setRise(1 - s * 0.82);
        stage.setYaw(-0.28 + s * 0.28);
        stage.setCamera([5.8 - s * 0.9, 1.35 - s * 0.2, 6.2 - s * 0.5], [0, 0.85, 0.25], 30);
      }
      stage.setHeadlight(0.3 + 0.6 * p);
      stage.setExposure(0.8 + 0.35 * p);
      $('#stage').style.setProperty('--beam-on', String(0.25 + 0.4 * p));
      const plate = $('#plateGroup');
      plate.style.opacity = String(0.42 * clamp01((p - 0.25) / 0.5));
      plate.style.filter = `blur(${8 * (1 - clamp01((p - 0.25) / 0.5))}px)`;
      plate.style.transform = 'scale(1.06)';
      canvas.style.opacity = String(clamp01(p / 0.18) * (1 - clamp01((p - 0.9) / 0.1) * 0.35));
    },
  });
}

/* ==== ambient chrome ================================================================== */

function chrome() {
  // Nav frosting, once the reader is past the hero's first screen.
  const nav = $('#nav');
  ScrollTrigger.create({
    start: 'top -80',
    end: 99999,
    onToggle: (self) => nav.classList.toggle('is-stuck', self.isActive),
  });

  // Mobile menu.
  const burger = $('#burger');
  burger?.addEventListener('click', () => {
    const open = nav.classList.toggle('is-open');
    burger.setAttribute('aria-expanded', String(open));
  });
  $$('.nav__links a').forEach((a) => a.addEventListener('click', () => {
    nav.classList.remove('is-open');
    burger?.setAttribute('aria-expanded', 'false');
  }));

  // FAQ.
  $$('.faq__q').forEach((q) => {
    q.addEventListener('click', () => {
      const item = q.closest('.faq__item');
      const open = item.classList.toggle('is-open');
      q.setAttribute('aria-expanded', String(open));
    });
  });

  // Reveals.
  $$('.rv').forEach((el) => {
    gsap.to(el, {
      opacity: 1, y: 0, duration: 0.9, ease: 'power3.out',
      scrollTrigger: { trigger: el, start: 'top 86%', once: true },
    });
  });

  $$('.rv-line').forEach((el) => {
    gsap.from(el.firstElementChild, {
      yPercent: 125, duration: 1, ease: 'expo.out',
      scrollTrigger: { trigger: el, start: 'top 88%', once: true },
    });
  });

  if (REDUCED || TIER === 'low') return;

  // Magnetic primary buttons. Pointer-driven, never state-driven.
  $$('[data-magnetic]').forEach((el) => {
    const x = gsap.quickTo(el, 'x', { duration: 0.5, ease: 'power3.out' });
    const y = gsap.quickTo(el, 'y', { duration: 0.5, ease: 'power3.out' });
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      x((e.clientX - (r.left + r.width / 2)) * 0.28);
      y((e.clientY - (r.top + r.height / 2)) * 0.4);
    });
    el.addEventListener('pointerleave', () => { x(0); y(0); });
  });
}

/* ==== run ============================================================================= */

function start() {
  document.body.classList.add('cinematic');

  chrome();
  actHero();
  actServices();
  actProcess();
  actBeforeAfter();
  actGallery();
  actEnd();

  if (REDUCED) {
    endBoot();
    fallbackVideo();
    return;
  }

  mountVideo();
  setBoot(0.25);

  // The model is the heavy asset, so the page is held only until it is ready, then
  // the stage starts and the story is live.
  stage.load().then(() => {
    setBoot(0.95);
    stage.start();
    // Prime the first frame so the reveal never pops in half-posed.
    stage.setMode('sit');
    stage.setRise(0);
    stage.setCamera([4.4, 1.95, 10.4], [-0.75, 1.5, 0.2], 29, true);
    endBoot();
  }).catch((err) => {
    console.warn('[raf] panther stage unavailable:', err);
    canvas.style.display = 'none';
    endBoot();
  });

  // Pause the renderer whenever the stage is off screen or the tab is hidden.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stage.stop();
    else if (stage.loaded) stage.start();
  });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
