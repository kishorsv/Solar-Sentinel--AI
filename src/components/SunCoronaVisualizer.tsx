import { useEffect, useRef } from 'react';

interface SunCoronaVisualizerProps {
  fluxWm2?: number;
  className?: string;
}

export function SunCoronaVisualizer({
  fluxWm2 = 1e-6,
  className = '',
}: SunCoronaVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let animId = 0;

    // Normalize log flux (-8 to -3) into flare activity intensity [0.2, 1.0]
    const logFlux = Math.log10(Math.max(1e-8, fluxWm2));
    const intensity = Math.min(1, Math.max(0.25, (logFlux + 8) / 5));

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(240, rect.width * dpr);
      canvas.height = Math.max(240, rect.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const flares = Array.from({ length: 14 }, (_, idx) => ({
      angle: (idx / 14) * Math.PI * 2,
      speed: (idx % 2 === 0 ? 1 : -1) * (0.0025 + (idx % 5) * 0.0007),
      archHeight: 16 + (idx % 4) * 11 * intensity,
      span: 0.22 + (idx % 3) * 0.08,
      phase: idx * 0.9,
    }));

    const windParticles = Array.from({ length: 56 }, () => ({
      angle: Math.random() * Math.PI * 2,
      dist: 0.95 + Math.random() * 0.75,
      speed: 0.0018 + Math.random() * 0.0035,
      size: 0.9 + Math.random() * 1.8,
      alpha: 0.2 + Math.random() * 0.55,
    }));

    let tick = 0;

    const drawFrame = () => {
      const rect = canvas.getBoundingClientRect();
      const w = rect.width;
      const h = rect.height;
      const cx = w / 2;
      const cy = h / 2;
      const sunRadius = Math.min(w, h) * 0.29;

      ctx.clearRect(0, 0, w, h);

      // Outer coronal atmospheric halo
      const outerHalo = ctx.createRadialGradient(
        cx,
        cy,
        sunRadius * 0.85,
        cx,
        cy,
        sunRadius * (1.85 + intensity * 0.25)
      );
      outerHalo.addColorStop(0, 'rgba(255, 200, 87, 0.55)');
      outerHalo.addColorStop(0.32, 'rgba(255, 122, 24, 0.28)');
      outerHalo.addColorStop(0.68, 'rgba(255, 122, 24, 0.06)');
      outerHalo.addColorStop(1, 'rgba(5, 8, 22, 0)');
      ctx.fillStyle = outerHalo;
      ctx.beginPath();
      ctx.arc(cx, cy, sunRadius * 2.1, 0, Math.PI * 2);
      ctx.fill();

      // Animated coronal magnetic flare loops
      for (let i = 0; i < flares.length; i++) {
        const fl = flares[i];
        const a = fl.angle + tick * fl.speed;
        const pulse = 0.8 + 0.25 * Math.sin(tick * 0.03 + fl.phase);
        const startA = a - fl.span * 0.5;
        const endA = a + fl.span * 0.5;

        const sx = cx + Math.cos(startA) * (sunRadius * 0.98);
        const sy = cy + Math.sin(startA) * (sunRadius * 0.98);
        const ex = cx + Math.cos(endA) * (sunRadius * 0.98);
        const ey = cy + Math.sin(endA) * (sunRadius * 0.98);
        const ctrlDist = sunRadius + fl.archHeight * pulse * (1 + intensity * 0.7);
        const mx = cx + Math.cos(a) * ctrlDist;
        const my = cy + Math.sin(a) * ctrlDist;

        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(mx, my, ex, ey);
        ctx.strokeStyle =
          i % 3 === 0
            ? `rgba(255, 200, 87, ${0.35 + intensity * 0.35})`
            : `rgba(255, 122, 24, ${0.28 + intensity * 0.3})`;
        ctx.lineWidth = 1.4 + (i % 2) * 0.9;
        ctx.stroke();
      }

      // Solar photosphere core gradient
      const coreGrad = ctx.createRadialGradient(
        cx - sunRadius * 0.22,
        cy - sunRadius * 0.22,
        sunRadius * 0.08,
        cx,
        cy,
        sunRadius
      );
      coreGrad.addColorStop(0, '#FFF7D6');
      coreGrad.addColorStop(0.35, '#FFC857');
      coreGrad.addColorStop(0.78, '#FF7A18');
      coreGrad.addColorStop(1, '#B93800');

      ctx.beginPath();
      ctx.arc(cx, cy, sunRadius, 0, Math.PI * 2);
      ctx.fillStyle = coreGrad;
      ctx.fill();

      // Subtle active region convection granules rotating across disk
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, sunRadius * 0.98, 0, Math.PI * 2);
      ctx.clip();
      for (let g = 0; g < 9; g++) {
        const ga = (g / 9) * Math.PI * 2 + tick * 0.004;
        const gr = sunRadius * (0.35 + (g % 3) * 0.18);
        const gx = cx + Math.cos(ga) * gr;
        const gy = cy + Math.sin(ga * 0.8) * (gr * 0.65);
        const spot = ctx.createRadialGradient(gx, gy, 1, gx, gy, sunRadius * 0.24);
        spot.addColorStop(0, 'rgba(255, 244, 196, 0.38)');
        spot.addColorStop(1, 'rgba(255, 122, 24, 0)');
        ctx.fillStyle = spot;
        ctx.beginPath();
        ctx.arc(gx, gy, sunRadius * 0.24, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Radial solar wind particles
      for (let p = 0; p < windParticles.length; p++) {
        const wp = windParticles[p];
        if (!prefersReducedMotion) {
          wp.dist += wp.speed * (0.7 + intensity);
          wp.angle += 0.0008;
          if (wp.dist > 1.95) {
            wp.dist = 1.02;
            wp.angle = Math.random() * Math.PI * 2;
          }
        }
        const px = cx + Math.cos(wp.angle) * (sunRadius * wp.dist);
        const py = cy + Math.sin(wp.angle) * (sunRadius * wp.dist);
        const fade = Math.max(0, 1 - (wp.dist - 1) / 0.95);
        ctx.beginPath();
        ctx.arc(px, py, wp.size, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 200, 87, ${wp.alpha * fade})`;
        ctx.fill();
      }

      if (!prefersReducedMotion) {
        tick += 1;
        animId = window.requestAnimationFrame(drawFrame);
      }
    };

    drawFrame();

    return () => {
      window.cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
    };
  }, [fluxWm2]);

  return (
    <canvas
      ref={canvasRef}
      aria-label="Animated solar corona and magnetic flare activity visualizer"
      className={`w-full h-full ${className}`}
    />
  );
}
