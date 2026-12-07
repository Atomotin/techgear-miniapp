/* MOONSCOOP — Night Gelato Atelier
   Every flavour is one entry in FLAVOURS: add an object and drop its images in assets/ */
const FLAVOURS = [
  {
    id: 'pistachio', name: 'Pistachio Eclipse', sub: 'Pistachio & salted caramel', word: 'PISTACHIO',
    title: 'A Quiet Green Orbit', price: '7.40',
    desc: 'Slow-churned Sicilian pistachio under a sky of salted caramel. Gold leaf drifts past like a comet.',
    notes: ['Pistachio', 'Salted caramel', 'Gold leaf'],
    palette: { bg: '#1F3B2C', accent: '#8DB580', ink: '#F2E8C9', spark: '#C9A35B' },
  },
  {
    id: 'raspberry', name: 'Raspberry Nova', sub: 'Raspberry sorbet & rose', word: 'NOVA',
    title: 'Born in a Pink Explosion', price: '6.90',
    desc: 'Wild raspberry sorbet with a breath of rose. Bright, sharp and gone too soon, like a falling star.',
    notes: ['Raspberry', 'Rose petals', 'Pink ice'],
    palette: { bg: '#3A0F2A', accent: '#E0446A', ink: '#FFE9EF', spark: '#FFC2D1' },
  },
  {
    id: 'caramel', name: 'Caramel Dune', sub: 'Salted caramel & caramel popcorn', word: 'DUNE',
    title: 'Golden Sand After Midnight', price: '7.10',
    desc: 'Burnt-sugar caramel and a pinch of sea salt, crowned with caramel popcorn and a waffle sail.',
    notes: ['Caramel', 'Sea salt', 'Popcorn'],
    palette: { bg: '#2B1A10', accent: '#D98A3D', ink: '#FFF4E0', spark: '#F5D3A1' },
  },
  {
    id: 'sesame', name: 'Black Sesame Midnight', sub: 'Black sesame & wild honey', word: 'MIDNIGHT',
    title: 'The Darkest Side of Sweet', price: '7.60',
    desc: 'Toasted black sesame, deep as the sky at 2 a.m., with wild honeycomb glowing at its edge.',
    notes: ['Black sesame', 'Honeycomb', 'Honey'],
    palette: { bg: '#0D0D12', accent: '#6B6B7A', ink: '#E8E3D9', spark: '#F0B429' },
  },
  {
    id: 'mango', name: 'Mango Supernova', sub: 'Mango, passion fruit & chili-lime', word: 'SUPERNOVA',
    title: 'Tropical Heat, Frozen in Time', price: '6.80',
    desc: 'Ripe mango and passion fruit, woken up by lime zest and one slow spark of chili.',
    notes: ['Mango', 'Passion fruit', 'Chili-lime'],
    palette: { bg: '#3D1A00', accent: '#FF8A00', ink: '#FFF6D6', spark: '#FFD23F' },
  },
];

const ASSETS = 'assets/';
const SAT_COUNT = 9;                    // ingredient pieces per flavour sheet
const NEAR = [0, 3, 4, 6, 8, 1];        // pieces that orbit across the cup (desktop)
const FAR = [2, 5, 7, 0];               // pieces on the far orbit, behind and blurred
const MOBILE_NEAR = [0, 3, 4];
const MOBILE_FAR = [2, 7];

(() => {
  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => [...c.querySelectorAll(s)];
  const root = document.documentElement;
  // ?motion=full shows the full choreography even when the OS asks for reduced motion
  const forceMotion = new URLSearchParams(location.search).get('motion') === 'full';
  if (forceMotion) root.classList.add('force-motion');
  const reduce = !forceMotion && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(pointer: fine)').matches;
  const isPhone = () => innerWidth < 760;
  const pad2 = (n) => String(n).padStart(2, '0');
  const rand = (seed) => { const x = Math.sin(seed * 9301 + 49297) * 233280; return x - Math.floor(x); };

  gsap.registerPlugin(ScrollTrigger);
  gsap.defaults({ ease: 'expo.out' });

  /* ── DOM refs ───────────────────────────── */
  const hero = $('.hero');
  const orbit = $('.orbit');
  const glow = $('.glow');
  const cupPar = $('.cup-par');
  const cupFloat = $('.cup-float');
  const cupsEl = $('.cups');
  const wordLayer = $('.word-layer');
  const wordEl = $('.word');
  const titleEl = $('.title');
  const descEl = $('.desc');
  const priceEl = $('.price-val');
  const eyebrowN = $('.eyebrow-n');
  const eyebrowName = $('.eyebrow-name');
  const planetsEl = $('.planets');
  const counterCur = $('.counter-cur span');
  const themeMeta = $('meta[name="theme-color"]');

  let cur = 0;
  let layout = { W: 0, H: 0, cx: 0, cy: 0, cupH: 0, R: 0 };
  const mouse = { x: 0, y: 0, tx: 0, ty: 0 };

  /* ── build hero pieces ──────────────────── */
  const preloadList = [];
  const img = (src, cls, alt = '') => {
    const el = new Image();
    el.src = src; el.alt = alt; el.decoding = 'async'; el.draggable = false;
    if (cls) el.className = cls;
    preloadList.push(el);
    return el;
  };

  FLAVOURS.forEach((f, i) => {
    f.cupEl = img(`${ASSETS}${f.id}_cup.webp`, 'cup', `${f.name}: ${f.sub.toLowerCase()} in a MOONSCOOP glass`);
    cupsEl.append(f.cupEl);

    // satellites: one element per orbit slot
    const mk = (piece, far, slot) => {
      const el = img(`${ASSETS}${f.id}_ing_${piece + 1}.webp`, far ? 'sat far' : 'sat');
      el.setAttribute('aria-hidden', 'true');
      orbit.append(el);
      const s = i * 40 + slot * 3 + (far ? 17 : 0);
      return {
        el, far, slot, piece,
        phase: (slot / (far ? FAR.length : NEAR.length)) * Math.PI * 2 + rand(s) * 0.6,
        speed: (far ? 0.07 : 0.13) + rand(s + 1) * 0.09,
        spin: (rand(s + 2) - 0.5) * 18,
        rot0: rand(s + 3) * 360,
        rxK: far ? 1.75 + rand(s + 4) * 0.35 : 1.08 + rand(s + 4) * 0.32,
        ryK: far ? 0.62 + rand(s + 5) * 0.3 : 0.3 + rand(s + 5) * 0.18,
        tilt: (rand(s + 6) - 0.5) * 0.5,
        sizeK: far ? 0.13 + rand(s + 7) * 0.05 : 0.17 + rand(s + 7) * 0.08,
        yOff: (rand(s + 8) - 0.5) * 0.25,
        k: 3, o: 0, r: 0, w: 0, z: 0, live: false, use: true,
      };
    };
    f.sats = [...NEAR.map((p, n) => mk(p, false, n)), ...FAR.map((p, n) => mk(p, true, n))];

    // planet switcher
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'planet';
    b.setAttribute('aria-label', `${f.name}, flavour ${i + 1} of ${FLAVOURS.length}`);
    b.setAttribute('aria-pressed', i === 0 ? 'true' : 'false');
    b.innerHTML = `<svg viewBox="0 0 76 76" aria-hidden="true"><circle class="ring-base" cx="38" cy="38" r="36"/><circle class="ring" cx="38" cy="38" r="36"/></svg>`;
    const t = img(`${ASSETS}${f.id}_thumb.webp`, '', '');
    b.append(t);
    b.addEventListener('click', () => go(i));
    planetsEl.append(b);
    f.btn = b;
    f.ring = b.querySelector('.ring');
  });
  const RING = 2 * Math.PI * 36;
  FLAVOURS.forEach((f) => gsap.set(f.ring, { strokeDasharray: RING, strokeDashoffset: RING }));
  preloadList.push(...$$('.brand img'));

  /* ── layout ─────────────────────────────── */
  function measure() {
    const W = hero.clientWidth, H = hero.clientHeight;
    const phone = isPhone();
    const cupH = phone ? Math.min(H * 0.34, W * 0.66) : Math.min(H * 0.56, W * 0.34);
    const cx = phone ? W * 0.5 : W * 0.55;
    const cy = phone ? H * 0.3 : H * 0.5;
    layout = { W, H, cx, cy, cupH, R: cupH * 0.5, phone };

    const cupW = cupH * 1.0;
    Object.assign(cupPar.style, { width: `${cupW}px`, height: `${cupH}px`, left: `${cx - cupW / 2}px`, top: `${cy - cupH / 2}px` });
    const g = cupH * 1.7;
    Object.assign(glow.style, { width: `${g}px`, height: `${g}px`, left: `${cx - g / 2}px`, top: `${cy - g / 2 + cupH * 0.05}px` });

    FLAVOURS.forEach((f) => f.sats.forEach((s) => {
      // phone: 3 near + 2 far satellites (the far list repeats piece 0 in its last slot, skip it)
      s.use = !phone || (s.far ? MOBILE_FAR.includes(s.piece) && s.slot < FAR.length - 1 : MOBILE_NEAR.includes(s.piece));
      const nat = Math.max(s.el.naturalWidth, s.el.naturalHeight) || 300;
      const target = cupH * s.sizeK * (phone ? 1.15 : 1) * (nat / 300) ** 0.35;
      s.w = target * (s.el.naturalWidth || 300) / nat;
      s.h = target * (s.el.naturalHeight || 300) / nat;
      s.el.style.width = `${s.w}px`;
      s.el.style.display = s.use ? '' : 'none';
    }));
    fitWord();
  }

  function fitWord() {
    wordEl.style.fontSize = '100px';
    const w = wordEl.scrollWidth || 1;
    const size = Math.min((layout.W * 0.94) / w * 100, layout.H * (layout.phone ? 0.3 : 0.62));
    wordEl.style.fontSize = `${size}px`;
  }

  /* ── text helpers ───────────────────────── */
  const setWord = (f) => {
    wordEl.innerHTML = [...f.word].map((c) => `<span class="l">${c}</span>`).join('');
    fitWord();
    return $$('.l', wordEl);
  };
  const setTitle = (f) => {
    titleEl.innerHTML = f.title.split(' ').map((w) => `<span class="w"><span class="wi">${w}</span></span>`).join(' ');
    return $$('.wi', titleEl);
  };
  const setCopy = (f, i) => {
    descEl.textContent = f.desc;
    priceEl.textContent = f.price;
    eyebrowN.textContent = pad2(i + 1);
    eyebrowName.textContent = f.name;
    $('.taste').dataset.target = f.id;
  };
  const paletteTo = (f, duration) => {
    themeMeta.setAttribute('content', f.palette.bg);
    return gsap.to(root, {
      '--bg': f.palette.bg, '--accent': f.palette.accent, '--ink': f.palette.ink, '--spark': f.palette.spark,
      duration, ease: 'power2.inOut',
    });
  };

  /* ── satellites ─────────────────────────── */
  const liveSats = (f) => f.sats.filter((s) => s.use);
  function satsOut(f, dir) {
    const list = liveSats(f);
    if (reduce) return gsap.to(list, { o: 0, duration: 0.4, ease: 'power3.in', onComplete: () => list.forEach((s) => { s.live = false; }) });
    return gsap.to(list, {
      k: 2.7, o: 0, r: `+=${200 * dir}`, duration: 0.5, ease: 'power3.in', stagger: 0.03,
      onComplete: () => list.forEach((s) => { s.live = false; }),
    });
  }
  function satsIn(f, dir) {
    const list = liveSats(f);
    list.forEach((s) => { s.live = true; s.el.classList.add('is-live'); });
    if (reduce) { gsap.set(list, { k: 1, r: 0 }); return gsap.to(list, { o: 1, duration: 0.6, ease: 'power2.out' }); }
    gsap.set(list, { k: () => 3 + Math.random() * 0.8, o: 0, r: -160 * dir });
    return gsap.to(list, { k: 1, o: 1, r: 0, duration: 1.4, ease: 'expo.out', stagger: 0.05 });
  }

  /* ── choreography ───────────────────────── */
  function leave(f, dir) {
    const tl = gsap.timeline();
    tl.add(satsOut(f, dir), 0);
    if (reduce) {
      tl.to([f.cupEl, wordEl, titleEl, descEl, '.buy', '.eyebrow'], { opacity: 0, duration: 0.35, ease: 'power3.in' }, 0);
      return tl;
    }
    tl.to(f.cupEl, { y: '32%', rotation: -8 * dir, scale: 0.85, opacity: 0, duration: 0.6, ease: 'power3.in' }, 0.1)
      .to($$('.l', wordEl), { yPercent: -100 * dir, duration: 0.45, ease: 'power3.in', stagger: 0.015 * dir > 0 ? 0.015 : { each: 0.015, from: 'end' } }, 0.1)
      .to(wordEl, { x: -0.08 * layout.W * dir, duration: 0.55, ease: 'power3.in' }, 0.1)
      .to($$('.wi', titleEl), { yPercent: -110 * dir, duration: 0.42, ease: 'power3.in', stagger: 0.03 }, 0)
      .to([descEl, '.buy', '.eyebrow'], { opacity: 0, y: -14 * dir, duration: 0.35, ease: 'power3.in', stagger: 0.04 }, 0.05);
    return tl;
  }

  function enter(f, i, dir) {
    const tl = gsap.timeline();
    tl.add(() => setCopy(f, i), 0);
    if (reduce) {
      tl.add(() => { setWord(f); setTitle(f); gsap.set([wordEl, titleEl], { opacity: '' }); }, 0)
        .fromTo(f.cupEl, { opacity: 0 }, { opacity: 1, duration: 0.6, ease: 'power2.out' }, 0)
        .fromTo(wordEl, { opacity: 0 }, { opacity: 0.09, duration: 0.6, ease: 'power2.out' }, 0)
        .fromTo([titleEl, descEl, '.buy', '.eyebrow'], { opacity: 0 }, { opacity: 1, duration: 0.6, ease: 'power2.out' }, 0)
        .add(satsIn(f, dir), 0);
      return tl;
    }
    tl.fromTo(f.cupEl,
      { y: '45%', rotation: 12 * dir, scale: 0.88, opacity: 0 },
      { y: 0, rotation: 0, scale: 1, opacity: 1, duration: 1.15, ease: 'back.out(1.4)' }, 0)
      .add(() => {
        const letters = setWord(f);
        gsap.set(wordEl, { x: 0 });
        gsap.fromTo(letters, { yPercent: 100 * dir }, { yPercent: 0, duration: 1.1, ease: 'expo.out', stagger: dir > 0 ? 0.04 : { each: 0.04, from: 'end' } });
      }, 0.1)
      .add(() => satsIn(f, dir), 0.25)
      .add(() => {
        const words = setTitle(f);
        gsap.fromTo(words, { yPercent: 110 * dir }, { yPercent: 0, duration: 1, ease: 'expo.out', stagger: 0.07 });
      }, 0.3)
      .fromTo([$('.eyebrow'), descEl, $('.buy')], { opacity: 0, y: 18 * dir }, { opacity: 1, y: 0, duration: 0.9, ease: 'expo.out', stagger: 0.07 }, 0.4);
    return tl;
  }

  let tl = null;
  function go(n, dirHint) {
    n = (n + FLAVOURS.length) % FLAVOURS.length;
    if (n === cur) { restartAuto(); return; }
    if (tl) tl.progress(1);
    const dir = dirHint || (n > cur ? 1 : -1);
    const from = FLAVOURS[cur], to = FLAVOURS[n];
    cur = n;

    FLAVOURS.forEach((f, i) => f.btn.setAttribute('aria-pressed', i === n ? 'true' : 'false'));
    gsap.to(counterCur, {
      yPercent: -100 * dir, duration: 0.3, ease: 'power3.in',
      onComplete: () => { counterCur.textContent = pad2(n + 1); gsap.fromTo(counterCur, { yPercent: 100 * dir }, { yPercent: 0, duration: 0.6 }); },
    });

    tl = gsap.timeline()
      .add(leave(from, dir), 0)
      .add(paletteTo(to, 0.9), reduce ? 0.1 : 0.25)
      .add(enter(to, n, dir), reduce ? 0.35 : 0.55);
    restartAuto();
  }
  const next = () => go(cur + 1, 1);
  const prev = () => go(cur - 1, -1);

  /* ── autoplay with orbit-ring progress ──── */
  let auto = null;
  const pauseReasons = new Set();
  function restartAuto() {
    FLAVOURS.forEach((f) => { gsap.killTweensOf(f.ring); gsap.set(f.ring, { strokeDashoffset: RING }); });
    auto = gsap.fromTo(FLAVOURS[cur].ring, { strokeDashoffset: RING }, { strokeDashoffset: 0, duration: 6, ease: 'none', onComplete: next });
    if (pauseReasons.size) auto.pause();
  }
  const pause = (r) => { pauseReasons.add(r); auto && auto.pause(); };
  const resume = (r) => { pauseReasons.delete(r); if (!pauseReasons.size && auto) auto.resume(); };

  if (fine) {
    hero.addEventListener('mouseenter', () => pause('hover'));
    hero.addEventListener('mouseleave', () => resume('hover'));
  }
  document.addEventListener('visibilitychange', () => (document.hidden ? pause('hidden') : resume('hidden')));
  hero.addEventListener('focusin', () => pause('focus'));
  hero.addEventListener('focusout', () => resume('focus'));
  let heroVisible = true;
  new IntersectionObserver(([e]) => {
    heroVisible = e.isIntersecting;
    heroVisible ? resume('offscreen') : pause('offscreen');
  }, { threshold: 0.15 }).observe(hero);

  /* ── input: arrows, keys, swipe ─────────── */
  $('.next').addEventListener('click', next);
  $('.prev').addEventListener('click', prev);
  document.addEventListener('keydown', (e) => {
    if (!heroVisible || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); next(); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); prev(); }
  });
  let sx = null, sy = 0;
  hero.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  hero.addEventListener('touchend', (e) => {
    if (sx === null) return;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    sx = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) (dx < 0 ? next() : prev());
  }, { passive: true });

  if (fine && !reduce) {
    addEventListener('mousemove', (e) => {
      mouse.tx = e.clientX / innerWidth * 2 - 1;
      mouse.ty = e.clientY / innerHeight * 2 - 1;
    });
  }

  /* ── render loop: orbits + parallax ─────── */
  let time = 0;
  function tick(_, dtMs) {
    if (!heroVisible) return;
    const dt = Math.min(dtMs, 50) / 1000;
    time += reduce ? 0 : dt;
    mouse.x += (mouse.tx - mouse.x) * 0.06;
    mouse.y += (mouse.ty - mouse.y) * 0.06;
    const { W, H, cx, cy, R } = layout;
    const mx = mouse.x * W, my = mouse.y * H;

    wordLayer.style.transform = `translate3d(${mx * 0.02}px,${my * 0.02}px,0)`;
    cupPar.style.transform = `translate3d(${mx * 0.035}px,${my * 0.035}px,0)`;

    for (const f of FLAVOURS) {
      for (const s of f.sats) {
        if (!s.live || !s.use) {
          if (s.el.classList.contains('is-live') && !s.live) s.el.classList.remove('is-live');
          continue;
        }
        const a = s.phase + time * s.speed;
        const ex = Math.cos(a) * R * s.rxK * s.k;
        const ey = Math.sin(a) * R * s.ryK * s.k;
        const ct = Math.cos(s.tilt), st = Math.sin(s.tilt);
        const x = ex * ct - ey * st;
        const y = ex * st + ey * ct + R * s.yOff;
        const depth = Math.sin(a);
        const par = s.far ? 0.05 : 0.1;
        const scale = s.far ? 1 : 0.82 + 0.3 * (depth + 1) / 2;
        const rot = s.rot0 + time * s.spin + s.r;
        s.el.style.transform = `translate3d(${cx + x + mx * par - s.w / 2}px,${cy + y + my * par - s.h / 2}px,0) rotate(${rot}deg) scale(${scale})`;
        const op = s.o * (s.far ? 0.7 : 1);
        if (Math.abs(op - s.lastO) > 0.004 || s.lastO === undefined) { s.el.style.opacity = op; s.lastO = op; }
        if (!s.far) {
          const z = depth > 0 ? 20 : 5;
          if (z !== s.z) { s.el.style.zIndex = z; s.z = z; }
        }
      }
    }
  }

  /* ── stars canvas ───────────────────────── */
  const canvas = $('.stars');
  const ctx = canvas.getContext('2d');
  let stars = [];
  function sizeStars() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = hero.clientWidth * dpr;
    canvas.height = hero.clientHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(hero.clientWidth * hero.clientHeight / 5200);
    stars = Array.from({ length: n }, () => ({
      x: Math.random() * hero.clientWidth, y: Math.random() * hero.clientHeight,
      r: Math.random() < 0.08 ? 1.4 + Math.random() : 0.4 + Math.random() * 0.7,
      p: Math.random() * Math.PI * 2, s: 0.6 + Math.random() * 1.8,
    }));
  }
  function drawStars() {
    if (!heroVisible) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#fff';
    const ox = mouse.x * layout.W * 0.012, oy = mouse.y * layout.H * 0.012;
    for (const s of stars) {
      ctx.globalAlpha = reduce ? 0.5 : 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(s.p + time * s.s));
      ctx.beginPath();
      ctx.arc(s.x + ox, s.y + oy, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /* ── cursor & magnetic buttons ──────────── */
  if (fine) {
    const cursor = $('.cursor');
    const cx = gsap.quickTo(cursor, 'x', { duration: 0.45, ease: 'expo.out' });
    const cy = gsap.quickTo(cursor, 'y', { duration: 0.45, ease: 'expo.out' });
    addEventListener('mousemove', (e) => { cx(e.clientX); cy(e.clientY); cursor.classList.add('is-on'); });
    document.addEventListener('mouseleave', () => cursor.classList.remove('is-on'));
    document.addEventListener('mouseover', (e) => {
      const t = e.target;
      cursor.classList.toggle('is-hover', !!t.closest('a, button'));
      cursor.classList.toggle('is-drag', !!t.closest('[data-cursor="drag"]') && !isPhone() && !t.closest('a, button'));
    });

    if (!reduce) {
      $$('.magnetic').forEach((el) => {
        const xTo = gsap.quickTo(el, 'x', { duration: 0.6, ease: 'expo.out' });
        const yTo = gsap.quickTo(el, 'y', { duration: 0.6, ease: 'expo.out' });
        el.addEventListener('mousemove', (e) => {
          const r = el.getBoundingClientRect();
          xTo((e.clientX - (r.left + r.width / 2)) * 0.35);
          yTo((e.clientY - (r.top + r.height / 2)) * 0.35);
        });
        el.addEventListener('mouseleave', () => { xTo(0); yTo(0); });
      });
    }
  }

  /* ── smooth scroll ──────────────────────── */
  let lenis = null;
  if (!reduce && window.Lenis) {
    lenis = new Lenis({ lerp: 0.1, smoothWheel: true });
    lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add((t) => lenis.raf(t * 1000));
    gsap.ticker.lagSmoothing(0);
  }
  const scrollTo = (target) => (lenis ? lenis.scrollTo(target, { duration: 1.4 }) : $(target).scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' }));
  $$('a[href^="#"]').forEach((a) => a.addEventListener('click', (e) => {
    const id = a.getAttribute('href');
    if (id.length < 2) return;
    const el = id === '#top' ? document.body : $(id);
    if (!el) return;
    e.preventDefault();
    if (a.classList.contains('taste')) { scrollToCard(a.dataset.target); return; }
    scrollTo(id === '#top' ? 0 : el);
  }));

  const nav = $('.nav');
  const onScroll = () => nav.classList.toggle('is-glass', scrollY > 30);
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* ── menu: horizontal track ─────────────── */
  const track = $('.track');
  FLAVOURS.forEach((f, i) => {
    const li = document.createElement('li');
    li.className = 'card';
    li.id = `card-${f.id}`;
    const p = f.palette;
    li.style.cssText = `--c-bg:${p.bg};--c-acc:${p.accent};--c-ink:${p.ink};--c-spark:${p.spark}`;
    li.innerHTML = `
      <span class="card-word" aria-hidden="true">${f.word}</span>
      <div class="card-top"><span>${pad2(i + 1)}</span><span>Planet</span></div>
      <img class="card-cup" src="${ASSETS}${f.id}_cup.webp" alt="${f.name} in a MOONSCOOP glass" loading="lazy" decoding="async" draggable="false">
      <div class="card-body">
        <h3 class="card-name">${f.name}</h3>
        <p class="card-sub">${f.sub}</p>
        <div class="card-foot">
          <p class="card-price">$${f.price}</p>
          <ul class="card-notes">${f.notes.map((n) => `<li>${n}</li>`).join('')}</ul>
        </div>
      </div>`;
    track.append(li);
  });

  let menuST = null;
  const mm = gsap.matchMedia();
  mm.add('(min-width: 760px)', () => {
    const dist = () => Math.max(0, track.scrollWidth - innerWidth);
    const tween = gsap.to(track, {
      x: () => -dist(), ease: 'none',
      scrollTrigger: {
        trigger: '.menu', start: 'top top', end: () => `+=${dist()}`, pin: true, scrub: reduce ? true : 1,
        invalidateOnRefresh: true,
      },
    });
    menuST = tween.scrollTrigger;

    // drag the pinned track = scroll the page
    let dragging = false, lastX = 0;
    const down = (e) => { if (e.button !== 0) return; dragging = true; lastX = e.clientX; track.setPointerCapture(e.pointerId); };
    const move = (e) => {
      if (!dragging) return;
      const dx = e.clientX - lastX; lastX = e.clientX;
      const y = (lenis ? lenis.targetScroll : scrollY) - dx * 1.2;
      lenis ? lenis.scrollTo(y, { lerp: 0.2 }) : window.scrollTo(0, y);
    };
    const up = () => { dragging = false; };
    track.addEventListener('pointerdown', down);
    track.addEventListener('pointermove', move);
    track.addEventListener('pointerup', up);
    track.addEventListener('pointercancel', up);
    return () => {
      menuST = null;
      track.removeEventListener('pointerdown', down);
      track.removeEventListener('pointermove', move);
      track.removeEventListener('pointerup', up);
      track.removeEventListener('pointercancel', up);
    };
  });

  function scrollToCard(id) {
    const i = FLAVOURS.findIndex((f) => f.id === id);
    const card = $(`#card-${id}`);
    if (menuST) {
      const maxX = Math.max(0, track.scrollWidth - innerWidth);
      const want = Math.min(maxX, Math.max(0, card.offsetLeft - (innerWidth - card.offsetWidth) / 2));
      const y = menuST.start + (maxX ? want / maxX : 0) * (menuST.end - menuST.start);
      lenis ? lenis.scrollTo(y, { duration: 1.6 }) : window.scrollTo({ top: y });
    } else {
      scrollTo('#menu');
      track.scrollTo({ left: card.offsetLeft - (innerWidth - card.offsetWidth) / 2, behavior: reduce ? 'auto' : 'smooth' });
    }
    return i;
  }

  // 3D tilt following the cursor
  if (fine && !reduce) {
    $$('.card').forEach((card) => {
      gsap.set(card, { transformPerspective: 900 });
      const rx = gsap.quickTo(card, 'rotationX', { duration: 0.7, ease: 'expo.out' });
      const ry = gsap.quickTo(card, 'rotationY', { duration: 0.7, ease: 'expo.out' });
      card.addEventListener('mousemove', (e) => {
        const r = card.getBoundingClientRect();
        ry(((e.clientX - r.left) / r.width - 0.5) * 14);
        rx(-((e.clientY - r.top) / r.height - 0.5) * 12);
      });
      card.addEventListener('mouseleave', () => { rx(0); ry(0); });
    });
  }

  /* ── story: words + growing moon ────────── */
  const line = $('.big-line');
  line.innerHTML = line.textContent.split(' ').map((w) => `<span class="sw">${w}</span>`).join(' ');
  const storyWords = $$('.sw', line);
  if (reduce) {
    gsap.set(storyWords, { opacity: 1 });
    gsap.set('.moon-shadow', { attr: { cx: -90 } });
    gsap.set('.moon-glow', { opacity: 1 });
  } else {
    mm.add('(min-width: 760px)', () => {
      const st = gsap.timeline({ scrollTrigger: { trigger: '.story', start: 'top top', end: '+=120%', pin: true, scrub: 1 } });
      st.to(storyWords, { opacity: 1, stagger: 0.12, duration: 0.3, ease: 'power1.out' }, 0)
        .to('.moon-shadow', { attr: { cx: -90 }, duration: 1.2, ease: 'power1.inOut' }, 0)
        .to('.moon-glow', { opacity: 1, scale: 1.08, duration: 1.2, ease: 'power1.inOut' }, 0)
        .from('.story-body', { opacity: 0, y: 30, duration: 0.3 }, 0.9);
    });
    mm.add('(max-width: 759px)', () => {
      const st = gsap.timeline({ scrollTrigger: { trigger: '.story', start: 'top 75%', end: 'bottom 60%', scrub: 1 } });
      st.to(storyWords, { opacity: 1, stagger: 0.12, duration: 0.3, ease: 'power1.out' }, 0)
        .to('.moon-shadow', { attr: { cx: -90 }, duration: 1.2, ease: 'power1.inOut' }, 0)
        .to('.moon-glow', { opacity: 1, duration: 1.2, ease: 'power1.inOut' }, 0);
    });

    gsap.utils.toArray('.menu-head, .visit-grid > *, .visit-info > div').forEach((el) => {
      gsap.from(el, { opacity: 0, y: 50, duration: 1.2, ease: 'expo.out', scrollTrigger: { trigger: el, start: 'top 88%' } });
    });
    gsap.from('.footer-word', { yPercent: 40, opacity: 0, duration: 1.4, ease: 'expo.out', scrollTrigger: { trigger: '.footer', start: 'top 85%' } });
  }

  /* ── marquee ────────────────────────────── */
  const mq = $('.marquee-track');
  const chunk = Array(6).fill('<span>OPEN ONLY AT NIGHT ✦</span>').join('');
  mq.innerHTML = chunk + chunk;
  if (!reduce) {
    const loop = gsap.to(mq, { xPercent: -50, duration: 26, ease: 'none', repeat: -1 });
    // the strip speeds up with scroll velocity, then settles back
    ScrollTrigger.create({
      trigger: '.visit', start: 'top bottom', end: 'bottom top',
      onUpdate: (self) => {
        const v = gsap.utils.clamp(-6, 6, self.getVelocity() / 300);
        gsap.to(loop, { timeScale: 1 + Math.abs(v), duration: 0.2, overwrite: true, onComplete: () => gsap.to(loop, { timeScale: 1, duration: 1, ease: 'power2.out' }) });
      },
    });
  }

  /* ── idle: float + glow pulse ───────────── */
  if (!reduce) {
    gsap.to(cupFloat, { y: 10, duration: 2.3, ease: 'sine.inOut', yoyo: true, repeat: -1 });
    gsap.fromTo(cupFloat, { rotation: -2 }, { rotation: 2, duration: 4.6, ease: 'sine.inOut', yoyo: true, repeat: -1 });
    gsap.fromTo(glow, { scale: 1 }, { scale: 1.08, duration: 3, ease: 'sine.inOut', yoyo: true, repeat: -1 });
  }

  /* ── preload, then reveal ───────────────── */
  const preFill = $('.pre-fill');
  const preCount = $('.pre-count span');
  let loaded = 0;
  const total = preloadList.length;
  const progress = { v: 0 };
  const bump = () => {
    loaded += 1;
    gsap.to(progress, {
      v: loaded / total, duration: 0.4, ease: 'power2.out', overwrite: true,
      onUpdate: () => { gsap.set(preFill, { scaleY: progress.v }); preCount.textContent = pad2(Math.round(progress.v * 99)); },
    });
  };
  const ready = Promise.all(preloadList.map((el) => (el.decode ? el.decode() : Promise.resolve()).catch(() => {}).then(bump)));
  const fonts = document.fonts ? document.fonts.ready : Promise.resolve();

  // initial palette before reveal
  const f0 = FLAVOURS[0];
  Object.entries(f0.palette).forEach(([k, v]) => root.style.setProperty(`--${k}`, v));
  setCopy(f0, 0);

  Promise.all([ready, fonts]).then(() => {
    measure();
    sizeStars();
    gsap.ticker.add(tick);
    gsap.ticker.add(drawStars);
    gsap.to(progress, { v: 1, duration: 0.3, onUpdate: () => { gsap.set(preFill, { scaleY: progress.v }); preCount.textContent = pad2(Math.round(progress.v * 99)); } });

    const intro = gsap.timeline({ delay: 0.35 });
    intro.to('.pre-count', { opacity: 0, duration: 0.4, ease: 'power3.in' }, 0)
      .to('.pre-moon', reduce ? { opacity: 0, duration: 0.5 } : { scale: 14, opacity: 0, duration: 1.1, ease: 'power3.in' }, 0)
      .to('.preloader', { opacity: 0, duration: 0.6, ease: 'power2.out', onComplete: () => { $('.preloader').remove(); document.body.classList.remove('is-loading'); ScrollTrigger.refresh(); } }, reduce ? 0.3 : 0.7)
      .add(enter(f0, 0, 1), reduce ? 0.4 : 0.8)
      .fromTo('.nav', { y: reduce ? 0 : -30, opacity: 0 }, { y: 0, opacity: 1, duration: 1 }, reduce ? 0.4 : 1)
      .fromTo('.controls, .hero-note', { opacity: 0 }, { opacity: 1, duration: 1, stagger: 0.1 }, reduce ? 0.4 : 1.1)
      .add(restartAuto, 1.4);
  });

  let rt;
  addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(() => { measure(); sizeStars(); ScrollTrigger.refresh(); }, 150);
  });
})();
