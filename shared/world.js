// 岛的地形和行走规则。浏览器和服务器共用这一份，两边算出来的必须一样。

export const ISLAND_RADIUS = 62;
export const WALK_SPEED = 4.2;
export const RUN_SPEED = 7.6;
export const JUMP_SPEED = 6.4;
export const GRAVITY = 17;
export const MIN_GROUND = -0.65; // 最深能蹚到的水
export const PLAYER_RADIUS = 0.35;
export const DAY_MS = 12 * 60 * 1000;

const smoothstep = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const bump = (x, z, cx, cz, size, height) =>
  height * Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (2 * size * size));

/** 某一点的地面高度，0 是海平面。 */
export function groundHeight(x, z) {
  const angle = Math.atan2(z, x);
  const edge = ISLAND_RADIUS * (1 + 0.13 * Math.sin(3 * angle + 0.8) + 0.07 * Math.sin(5 * angle + 2.1));
  const inland = 1 - Math.hypot(x, z) / edge;
  if (inland < 0) return Math.max(-7, inland * 14);
  const hills = bump(x, z, -20, -18, 10, 11) + bump(x, z, 20, -20, 9, 4);
  const ripple = 0.35 * Math.sin(x * 0.17) * Math.cos(z * 0.14);
  return inland * 5 + smoothstep(0.18, 0.5, inland) * (1.2 + hills + ripple);
}

/** 上岛的地方：南边沙滩，离水不远。 */
export const SPAWN = (() => {
  let z = 0;
  while (groundHeight(0, z) > 0.6) z += 0.25;
  return { x: 0, z };
})();

function seededRandom(seed) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 树和石头：{ kind, x, z, size, turn, r }，r 是碰撞半径。 */
export const SCENERY = (() => {
  const rand = seededRandom(20261226);
  const list = [];
  for (let i = 0; i < 4000 && list.length < 120; i++) {
    const x = (rand() - 0.5) * ISLAND_RADIUS * 2.3;
    const z = (rand() - 0.5) * ISLAND_RADIUS * 2.3;
    const pick = rand();
    const size = 0.8 + rand() * 0.6;
    const turn = rand() * Math.PI * 2;
    const h = groundHeight(x, z);
    let kind;
    if (h > 0.45 && h < 1.1 && pick < 0.3) kind = 'palm';
    else if (h > 2.2 && h < 9 && pick < 0.75) kind = 'tree';
    else if (h > 0.3 && pick > 0.93) kind = 'rock';
    else continue;
    if (Math.hypot(x - SPAWN.x, z - SPAWN.z) < 7 || Math.hypot(x, z - 8) < 11) continue; // 留出码头和中央空地
    if (list.some((o) => Math.hypot(o.x - x, o.z - z) < 3.6)) continue;
    list.push({ kind, x, z, size, turn, r: kind === 'rock' ? 0.8 * size : 0.3 * size });
  }
  return list;
})();

/** 能不能站在这里。 */
export function canStand(x, z) {
  if (groundHeight(x, z) < MIN_GROUND) return false;
  return !SCENERY.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + PLAYER_RADIUS);
}

/** 推进一步。body: { x, y, z, vy }；input: { x, z, run, jump }，x/z 是长度不超过 1 的方向。 */
export function stepBody(body, input, dt) {
  const speed = input.run ? RUN_SPEED : WALK_SPEED;
  const nx = body.x + input.x * speed * dt;
  const nz = body.z + input.z * speed * dt;
  if (canStand(nx, nz)) {
    body.x = nx;
    body.z = nz;
  } else if (canStand(nx, body.z)) body.x = nx;
  else if (canStand(body.x, nz)) body.z = nz;

  const ground = groundHeight(body.x, body.z);
  const onGround = body.y <= ground + 0.02;
  if (onGround && input.jump) body.vy = JUMP_SPEED;
  body.vy -= GRAVITY * dt;
  body.y += body.vy * dt;
  // 贴着下坡走时不要腾空
  if (body.y <= ground || (onGround && body.vy <= 0)) {
    body.y = ground;
    body.vy = 0;
  }
  return body;
}

/** 一天走到哪了：0 日出，约 0.36 正午，0.72 日落，之后是夜晚。 */
export const dayPhase = (now) => (now % DAY_MS) / DAY_MS;
