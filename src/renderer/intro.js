'use strict';

/**
 * intro.js - 原创「鸿毛」启动动画
 * 画布羽毛粒子汇聚 / 飘散 + 时间轴事件，通过安全 IPC 与主进程协同。
 * 不含任何第三方素材或代码。
 */

const canvas = document.getElementById('feathers');
const ctx = canvas.getContext('2d');
const stage = document.getElementById('stage');
const statusEl = document.getElementById('status');
const skipEl = document.getElementById('skip');

const api = window.goose;
const START = performance.now();
const DURATION = 3600;      // 动画总时长
const REVEAL_AT = 2900;     // 通知主进程揭示桌面层
const FADE_AT = 3050;       // 自身开始淡出（与桌面层揭示交叠）

let W = 0, H = 0, dpr = 1;
let particles = [];
let revealed = false;
let finished = false;
let skipped = false;

const PALETTE = ['#fff8e6', '#ffd98a', '#c9d8ff', '#9db9e8', '#ffffff', '#ffe9bd'];

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  canvas.style.width = W + 'px';
  canvas.style.height = H + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function makeParticles() {
  const count = Math.min(96, Math.max(52, Math.round(W / 18)));
  const cx = W / 2, cy = H * 0.46;
  particles = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + (i % 5) * 0.4;
    const ring = 70 + (i % 8) * 26;
    const spawnR = Math.max(W, H) * (0.45 + Math.random() * 0.45);
    particles.push({
      x: cx + Math.cos(a) * spawnR * (0.8 + Math.random() * 0.5),
      y: cy + Math.sin(a) * spawnR * (0.6 + Math.random() * 0.5),
      tx: cx + Math.cos(a) * ring,
      ty: cy + Math.sin(a) * ring * 0.72,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.02,
      size: 7 + Math.random() * 15,
      alpha: 0,
      peak: 0.22 + Math.random() * 0.42,
      color: PALETTE[i % PALETTE.length],
      rise: 0.25 + Math.random() * 0.75,
      seed: Math.random() * 100
    });
  }
}

function drawFeather(p) {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.angle);
  ctx.scale(p.size, p.size);
  ctx.globalAlpha = p.alpha;
  ctx.beginPath();
  ctx.moveTo(0, -1);
  ctx.bezierCurveTo(0.58, -0.62, 0.6, 0.36, 0, 1);
  ctx.bezierCurveTo(-0.6, 0.36, -0.58, -0.62, 0, -1);
  ctx.closePath();
  ctx.fillStyle = p.color;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, -0.92);
  ctx.lineTo(0, 0.94);
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 0.035;
  ctx.stroke();
  ctx.restore();
}

function frame(now) {
  const t = now - START;
  const scatter = t > 2200;

  ctx.clearRect(0, 0, W, H);
  for (const p of particles) {
    if (!scatter) {
      p.x += (p.tx - p.x) * 0.016;
      p.y += (p.ty - p.y) * 0.016;
      p.angle += p.spin;
      p.alpha = Math.min(p.peak, p.alpha + 0.004);
    } else {
      p.angle += p.spin * 1.6;
      p.y -= p.rise;
      p.x += Math.sin(t / 850 + p.seed) * 0.45;
      p.alpha *= 0.994;
    }
    if (p.alpha > 0.004) drawFeather(p);
  }
  requestAnimationFrame(frame);
}

// ---------- 时间轴 ----------
function tickStatus() {
  const t = performance.now() - START;
  if (t < 1100) statusEl.textContent = '正在织就羽翼…';
  else if (t < 2200) statusEl.textContent = '正在铺展桌面…';
  else statusEl.textContent = '即将就绪';
}

function reveal() {
  if (revealed) return;
  revealed = true;
  if (api && api.introReveal) api.introReveal();
}

function finish() {
  if (finished) return;
  finished = true;
  if (api && api.introFinished) api.introFinished();
}

function skip() {
  if (skipped) return;
  skipped = true;
  skipEl.textContent = '正在进入…';
  reveal();
  document.body.classList.add('fading');
  setTimeout(finish, 180);
}

// ---------- 启动 ----------
resize();
makeParticles();
requestAnimationFrame(frame);
window.addEventListener('resize', () => { resize(); makeParticles(); });

if (api && api.introReady) api.introReady();
setInterval(tickStatus, 220);
setTimeout(reveal, REVEAL_AT);
setTimeout(() => document.body.classList.add('fading'), FADE_AT);
setTimeout(finish, DURATION);

document.addEventListener('click', skip);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') skip(); });
