// Adapted from Expo's LiveBackground: theme-aware particles and nearby connections.
(() => {
  const background = document.createElement('div');
  background.id = 'classio-live-background';
  background.setAttribute('aria-hidden', 'true');
  const canvas = document.createElement('canvas');
  background.append(canvas);
  document.body.prepend(background);
  const context = canvas.getContext('2d', {alpha: true});
  if (!context) { background.remove(); return; }
  const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
  let width = 0, height = 0, particles = [], frame = 0, lastDraw = 0;
  const rgba = (hex, alpha) => {
    const color = hex.trim().replace('#', '');
    const parts = color.length === 3 ? color.split('').map(part => parseInt(part + part, 16)) : [0, 2, 4].map(index => parseInt(color.slice(index, index + 2), 16));
    return `rgba(${parts.join(',')},${alpha})`;
  };
  const resize = () => {
    width = innerWidth; height = innerHeight;
    const ratio = Math.min(devicePixelRatio || 1, 1.8);
    canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const mobile = width < 768;
    const count = motionQuery.matches ? (mobile ? 10 : 16) : (mobile ? 18 : 34);
    particles = Array.from({length: count}, (_, index) => particles[index] || {
      x: Math.random() * width, y: Math.random() * height,
      vx: (Math.random() - .5) * (mobile ? .09 : .14),
      vy: (Math.random() - .5) * (mobile ? .07 : .11),
      radius: Math.random() * (mobile ? 1.6 : 2.1) + .8,
      alternate: Math.random() > .64
    });
    if (motionQuery.matches) draw(performance.now());
  };
  const draw = time => {
    if (!motionQuery.matches) frame = requestAnimationFrame(draw);
    if (document.hidden || (!motionQuery.matches && time - lastDraw < 32)) return;
    lastDraw = time;
    const dark = document.documentElement.dataset.theme === 'dark';
    const primary = dark ? '#60a5fa' : '#2563eb';
    const success = dark ? '#34d399' : '#059669';
    context.clearRect(0, 0, width, height);
    const mobile = width < 768;
    for (const particle of particles) {
      if (!motionQuery.matches) {
        particle.x += particle.vx * (dark ? 1 : 1.55);
        particle.y += particle.vy * (dark ? 1 : 1.55);
        if (particle.x < -20) particle.x = width + 20;
        if (particle.x > width + 20) particle.x = -20;
        if (particle.y < -20) particle.y = height + 20;
        if (particle.y > height + 20) particle.y = -20;
      }
    }
    const maxDistance = mobile ? 120 : 160;
    for (let first = 0; first < particles.length; first++) {
      for (let second = first + 1; second < particles.length; second++) {
        const a = particles[first], b = particles[second];
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        if (distance > maxDistance) continue;
        context.beginPath(); context.moveTo(a.x, a.y); context.lineTo(b.x, b.y);
        context.strokeStyle = rgba(a.alternate ? success : primary, (1 - distance / maxDistance) * (dark ? .19 : .24));
        context.lineWidth = dark ? 1 : 1.25;
        context.stroke();
      }
    }
    for (const particle of particles) {
      context.beginPath(); context.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2);
      context.fillStyle = rgba(particle.alternate ? success : primary, dark ? .72 : .62);
      context.fill();
    }
  };
  resize();
  if (!motionQuery.matches) frame = requestAnimationFrame(draw);
  addEventListener('resize', resize, {passive: true});
  motionQuery.addEventListener?.('change', () => { cancelAnimationFrame(frame); resize(); if (!motionQuery.matches) frame = requestAnimationFrame(draw); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && motionQuery.matches) draw(performance.now()); });
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if (motionQuery.matches) draw(performance.now()); });
  new MutationObserver(() => { if (motionQuery.matches) draw(performance.now()); }).observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']});
})();
