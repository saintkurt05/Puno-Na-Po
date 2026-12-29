// MRT-2 Rush: the commuters. Lead-owned. Vector art, cached to small canvases the first time each pose is needed.
// drawCommuter(ctx, look, pose, t, x, footY, scale)
//   pose: 'run' (t = cycle phase 0..1), 'jump', 'fall', 'wait' (idle, umbrella), 'stand' (idle), 'glide' (umbrella up), 'lost' (tumble)
const INK = '#1a1630';
const CW = 92, CH = 128, FX = 46, FY = 121; // cell size and foot point
const RUN_FRAMES = 10;
const SK = ['#c98d62', '#b87a50', '#dba57a', '#a96b45'];

export const LOOKS = [
  { skin: SK[0], hair: '#241a22', cut: 'short', top: '#f4f1e6', leg: '#2f3a5c', bag: '#c8452f', lanyard: '#7b3fb5' },           // office polo
  { skin: SK[2], hair: '#2a1b1b', cut: 'long', top: '#fbfaf4', leg: SK[2], skirt: '#2456b8', bag: '#ffcf2e' },                    // student
  { skin: SK[1], hair: '#1d1820', cut: 'short', top: '#2bb3a3', leg: '#23958a', bag: null, mask: '#e6f4ff' },                   // nurse
  { skin: SK[3], hair: '#1d1820', cut: 'hardhat', hat: '#ffcf2e', top: '#ff7a2f', stripe: '#fff1a8', leg: '#46506e', bag: null }, // construction
  { skin: SK[0], hair: '#2a1b1b', cut: 'hood', hat: '#5b4bd0', top: '#5b4bd0', leg: '#2b2740', bag: '#232038', mask: '#2b2740' }, // night shift
  { skin: SK[1], hair: '#cfc8d6', cut: 'bun', top: '#e4588c', stripe: '#ffd3e2', leg: SK[1], skirt: '#e4588c', bag: null },      // lola
  { skin: SK[3], hair: '#1d1820', cut: 'cap', hat: '#d8262f', top: '#3f9b4f', leg: '#39466b', bag: '#8a5a34' },                  // cap
  { skin: SK[2], hair: '#5a2f22', cut: 'long', top: '#ff9f43', leg: '#364063', bag: '#7b3fb5', mask: '#ffffff' },                // office tita
  { skin: SK[0], hair: '#1d1820', cut: 'short', top: '#d8262f', leg: '#2f3a5c', bag: '#1f7a68' },                                // red shirt
  { skin: SK[1], hair: '#2a1b1b', cut: 'pony', top: '#8fd3ff', leg: '#51407a', bag: '#ff7a9c' },                                 // pony
  { skin: SK[3], hair: '#1d1820', cut: 'short', top: '#fdf6dc', stripe: '#8a86a8', leg: '#46506e', bag: '#46506e' },             // stripes
  { skin: SK[2], hair: '#1d1820', cut: 'cap', hat: '#2456b8', top: '#ffd84a', leg: '#2b2740', bag: '#2456b8', mask: '#e6f4ff' }, // rider
];
export const LOOK_COUNT = LOOKS.length;
export const UMBRELLAS = ['#d8262f', '#ffcf2e', '#2bb3a3', '#7b3fb5', '#ff7a2f', '#2f6fd6'];

function limb(c, x0, y0, x1, y1, x2, y2, w, color) {
  c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.lineTo(x2, y2);
  c.lineWidth = w + 4; c.strokeStyle = INK; c.stroke();
  c.lineWidth = w; c.strokeStyle = color; c.stroke();
}
function shape(c, fill) { c.fillStyle = fill; c.fill(); c.lineWidth = 2.2; c.strokeStyle = INK; c.stroke(); }

function leg(c, L, hx, hy, a, bend, far) {
  const kx = hx + Math.sin(a) * 9.5, ky = hy + Math.cos(a) * 9.5;
  const b = a - bend;
  const ax = kx + Math.sin(b) * 9.5, ay = ky + Math.cos(b) * 9.5;
  limb(c, hx, hy, kx, ky, ax, ay, 6, L.leg);
  const f = b * 0.6;
  c.save(); c.translate(ax, ay); c.rotate(-f);
  c.beginPath(); c.roundRect(-3.5, -2.5, 11, 6, 2.5); shape(c, far ? '#cfcadb' : '#fffdf5');
  c.restore();
}
function arm(c, L, sx, sy, a, bend) {
  const ex = sx + Math.sin(a) * 7.5, ey = sy + Math.cos(a) * 7.5;
  const hx = ex + Math.sin(a + bend) * 7.5, hy = ey + Math.cos(a + bend) * 7.5;
  limb(c, sx, sy, ex, ey, hx, hy, 4.6, L.skin);
  c.beginPath(); c.moveTo(sx, sy); c.lineTo(sx + (ex - sx) * 0.7, sy + (ey - sy) * 0.7);
  c.lineWidth = 6; c.strokeStyle = L.top; c.stroke();
}
function umbrella(c, color, x, y) {
  c.beginPath(); c.moveTo(x, y); c.lineTo(x, y - 42); c.lineWidth = 2.6; c.strokeStyle = INK; c.stroke();
  const ty = y - 38;
  c.beginPath(); c.moveTo(x - 31, ty); c.quadraticCurveTo(x - 26, ty - 25, x, ty - 26); c.quadraticCurveTo(x + 26, ty - 25, x + 31, ty);
  c.quadraticCurveTo(x + 21, ty - 7, x + 11, ty); c.quadraticCurveTo(x, ty - 7, x - 11, ty); c.quadraticCurveTo(x - 21, ty - 7, x - 31, ty);
  c.closePath(); shape(c, color);
  c.beginPath(); c.moveTo(x - 11, ty); c.quadraticCurveTo(x - 9, ty - 18, x, ty - 26); c.quadraticCurveTo(x + 9, ty - 18, x + 11, ty);
  c.lineWidth = 1.4; c.stroke();
}
function head(c, L, x, y, worried) {
  if (L.cut === 'long') { c.beginPath(); c.roundRect(x - 13, y - 8, 15, 25, 7); shape(c, L.hair); }
  if (L.cut === 'pony') { c.beginPath(); c.ellipse(x - 14, y + 1, 5, 9, 0.6, 0, 7); shape(c, L.hair); }
  if (L.cut === 'bun') { c.beginPath(); c.arc(x - 8, y - 12, 5.5, 0, 7); shape(c, L.hair); }
  c.beginPath(); c.arc(x, y, 12, 0, 7); shape(c, L.skin);
  c.save(); c.beginPath(); c.arc(x, y, 11, 0, 7); c.clip();
  c.fillStyle = L.hair;
  c.beginPath(); c.moveTo(x - 14, y + 5); c.lineTo(x - 5, y + 3); c.lineTo(x - 4, y - 3); c.quadraticCurveTo(x + 4, y - 3, x + 13, y - 6); c.lineTo(x + 13, y - 15); c.lineTo(x - 14, y - 15); c.closePath(); c.fill();
  if (L.mask) { c.fillStyle = L.mask; c.beginPath(); c.moveTo(x - 1, y + 3); c.lineTo(x + 13, y + 2); c.lineTo(x + 13, y + 12); c.lineTo(x + 2, y + 12); c.closePath(); c.fill(); c.lineWidth = 1.4; c.strokeStyle = INK; c.stroke(); }
  c.restore();
  c.fillStyle = INK;
  c.beginPath(); c.ellipse(x + 3, y, 1.7, worried ? 2.8 : 2.3, 0, 0, 7); c.ellipse(x + 9, y, 1.5, worried ? 2.8 : 2.3, 0, 0, 7); c.fill();
  if (!L.mask) {
    c.beginPath();
    if (worried) c.ellipse(x + 6.5, y + 6.4, 2.2, 2.6, 0, 0, 7); else { c.moveTo(x + 4, y + 6); c.lineTo(x + 8.5, y + 5.6); }
    c.lineWidth = 1.6; c.strokeStyle = INK; worried ? c.fill() : c.stroke();
  }
  if (L.cut === 'hardhat') {
    c.beginPath(); c.arc(x, y - 3, 13, Math.PI, 0); c.closePath(); shape(c, L.hat);
    c.beginPath(); c.roundRect(x - 13, y - 5.5, 31, 4.5, 2); shape(c, L.hat);
  } else if (L.cut === 'cap') {
    c.beginPath(); c.arc(x - 0.5, y - 3, 12.6, Math.PI, 0); c.closePath(); shape(c, L.hat);
    c.beginPath(); c.roundRect(x + 5, y - 6, 14, 4, 2); shape(c, L.hat);
  } else if (L.cut === 'hood') {
    c.beginPath(); c.arc(x, y, 13.4, Math.PI * 0.62, Math.PI * 1.78); c.quadraticCurveTo(x - 1, y - 5, x - 4, y + 12); c.closePath(); shape(c, L.hat);
  }
}
function paint(c, look, pose, p) {
  const L = LOOKS[look];
  c.lineCap = 'round'; c.lineJoin = 'round';
  c.translate(FX, FY);
  const a = p * Math.PI * 2;
  let bob = 0, lean = 0, l1 = 0.12, b1 = 0.05, l2 = -0.12, b2 = 0.05, m1 = 0.2, m2 = -0.2, mb = 0.4, worried = false, umb = false;
  if (pose === 'run') {
    bob = -Math.abs(Math.sin(a)) * 3.2; lean = 0.13;
    l1 = Math.sin(a) * 0.95; b1 = 0.2 + Math.max(0, Math.cos(a)) * 1.35;
    l2 = -Math.sin(a) * 0.95; b2 = 0.2 + Math.max(0, -Math.cos(a)) * 1.35;
    m1 = -Math.sin(a) * 1.0; m2 = Math.sin(a) * 1.0; mb = 1.35;
  } else if (pose === 'jump') { bob = -3; lean = 0.08; l1 = 1.05; b1 = 1.5; l2 = -0.5; b2 = 0.7; m1 = 1.9; m2 = -1.0; mb = 0.5; }
  else if (pose === 'fall') { bob = -3; l1 = 0.6; b1 = 0.7; l2 = -0.35; b2 = 0.5; m1 = 1.9; m2 = -2.2; mb = 0.4; }
  else if (pose === 'glide') { bob = -3; l1 = 0.35; b1 = 0.8; l2 = -0.1; b2 = 0.7; m1 = 2.75; m2 = -0.4; mb = 0.15; umb = true; }
  else if (pose === 'wait') { m1 = 1.5; mb = 0.6; umb = true; }
  else if (pose === 'lost') { bob = -4; l1 = 1.2; b1 = 0.4; l2 = -1.0; b2 = 0.4; m1 = 2.0; m2 = -2.4; mb = 0.2; worried = true; }
  c.translate(0, bob);
  const hip = -21;
  c.save(); c.translate(0, hip); c.rotate(lean); c.translate(0, -hip);
  arm(c, L, 1, -37, m2, mb);
  c.restore();
  leg(c, L, 0, hip, l2, b2, true);
  leg(c, L, 0, hip, l1, b1, false);
  c.save(); c.translate(0, hip); c.rotate(lean); c.translate(0, -hip);
  if (L.bag) { c.beginPath(); c.roundRect(-16, -41, 12, 18, 5); shape(c, L.bag); }
  if (L.skirt) { c.beginPath(); c.moveTo(-7, -25); c.lineTo(7, -25); c.lineTo(11, -13); c.lineTo(-11, -13); c.closePath(); shape(c, L.skirt); }
  c.beginPath(); c.roundRect(-8.5, -42, 17, 23, 6); shape(c, L.top);
  if (L.stripe) { c.fillStyle = L.stripe; c.fillRect(-7.3, -34, 14.6, 3); c.fillRect(-7.3, -27.5, 14.6, 3); }
  if (L.lanyard) { c.beginPath(); c.moveTo(-1, -41); c.lineTo(3, -31); c.lineWidth = 2; c.strokeStyle = L.lanyard; c.stroke(); c.fillStyle = '#fff'; c.fillRect(0.5, -31, 6, 7); c.lineWidth = 1.2; c.strokeStyle = INK; c.strokeRect(0.5, -31, 6, 7); }
  if (umb) umbrella(c, UMBRELLAS[look % UMBRELLAS.length], pose === 'glide' ? 6 : 13, pose === 'glide' ? -49 : -40);
  const raised = m1 > 1.4; // a raised arm goes behind the face, not over it
  if (raised) arm(c, L, 3, -35, m1, mb);
  head(c, L, 2, -51, worried);
  if (!raised) arm(c, L, 0, -36, m1, mb);
  c.restore();
}

let res = 1.5;
const cache = new Map();
/** Called by game.js on resize. Clears the cache only when sharpness really changes. */
export function setSpriteRes(r) {
  r = Math.min(2.5, Math.max(1, Math.ceil(r * 4) / 4));
  if (r !== res) { res = r; cache.clear(); warm = 0; }
}
const POSES = ['run', 'jump', 'fall', 'wait', 'stand', 'glide', 'lost'];
function cell(look, pose, frame) {
  const key = look * 1000 + POSES.indexOf(pose) * 20 + frame;
  let cv = cache.get(key);
  if (!cv) {
    cv = document.createElement('canvas');
    cv.width = Math.ceil(CW * res); cv.height = Math.ceil(CH * res);
    const c = cv.getContext('2d');
    c.scale(res, res);
    paint(c, look, pose, frame / RUN_FRAMES);
    cache.set(key, cv);
  }
  return cv;
}
export function drawCommuter(ctx, look, pose, t, x, footY, scale = 1) {
  const f = pose === 'run' ? ((Math.floor(t * RUN_FRAMES) % RUN_FRAMES) + RUN_FRAMES) % RUN_FRAMES : 0;
  ctx.drawImage(cell(look % LOOK_COUNT, pose, f), x - FX * scale, footY - FY * scale, CW * scale, CH * scale);
}
/** Warm the cache a little at a time so the first big crowd does not hitch. Returns true when finished. */
let warm = 0;
export function warmSprites(n = 2) {
  const total = LOOK_COUNT * (RUN_FRAMES + 5);
  for (let i = 0; i < n && warm < total; i++, warm++) {
    const look = warm % LOOK_COUNT, k = (warm / LOOK_COUNT) | 0;
    if (k < RUN_FRAMES) cell(look, 'run', k); else cell(look, ['jump', 'fall', 'wait', 'lost', 'glide'][k - RUN_FRAMES], 0);
  }
  return warm >= total;
}
