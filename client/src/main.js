import * as THREE from 'three';
import { SEND_HZ, SHIRTS } from '../../shared/protocol.js';
import { SPAWN, dayPhase, groundHeight, stepBody } from '../../shared/world.js';
import { createInput } from './input.js';
import { createIsland } from './island.js';
import { connect } from './net.js';
import { Person } from './person.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.NeutralToneMapping;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 700);
const island = createIsland(scene);

function resize() {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ---- 登岛页 ----
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* 隐私模式下不记也没关系 */ } },
};
const savedShirt = SHIRTS.includes(store.get('shirt')) ? store.get('shirt') : SHIRTS[Math.floor(Math.random() * SHIRTS.length)];
const shirtNames = ['陶红', '麦黄', '草绿', '海蓝', '藤紫', '花粉'];
SHIRTS.forEach((hex, i) => {
  const el = Object.assign(document.createElement('input'), { type: 'radio', name: 'shirt', value: hex, checked: hex === savedShirt });
  el.style.setProperty('--c', hex);
  el.setAttribute('aria-label', shirtNames[i]);
  $('#shirts').append(el);
});
$('#name').value = store.get('name') ?? '';

// ---- 岛上的状态 ----
let me = null; // { person, body, turn, sitting }
let send = () => {};
let clockOffset = 0;
const others = new Map(); // id -> { person, samples }
const DELAY = 150; // 别人的动作晚 150 毫秒播放，换来平滑

const fixedTime = Number.parseFloat(new URLSearchParams(location.search).get('time')); // 调试：?time=0.8 看夜晚
const showOnline = () => ($('#online').textContent = others.size ? `岛上有 ${others.size + 1} 人` : '岛上只有你一个人');
const notice = (text) => {
  $('#notice').textContent = text;
  $('#notice').hidden = !text;
};

function setSitting(on) {
  me.sitting = on;
  const button = $('[data-action="sit"]');
  button.setAttribute('aria-pressed', on);
  button.firstChild.data = on ? '起来' : '坐下';
}
function act(kind) {
  if (!me) return;
  if (kind === 'wave') {
    me.person.wave(performance.now() / 1000);
    send({ t: 'emote', kind: 'wave' });
  } else if (kind === 'sit') setSitting(!me.sitting);
  else input.tapJump();
}
const input = createInput(canvas, $('#stick'), act);
$('#actions').addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (!button) return;
  act(button.dataset.action);
  if (e.detail) button.blur(); // 鼠标点完把空格键还给跳跃
});

function addOther(p) {
  const person = new Person(p);
  person.root.position.set(p.x, p.y, p.z);
  person.root.rotation.y = p.turn;
  person.pose = p.pose;
  scene.add(person.root);
  others.set(p.id, { person, samples: [{ at: performance.now(), ...p }] });
}
function removeOther(id) {
  others.get(id)?.person.dispose();
  others.delete(id);
}

const handlers = {
  welcome(m) {
    clockOffset = m.now - Date.now();
    notice('');
    [...others.keys()].forEach(removeOther);
    m.players.forEach(addOther);
    if (!me) {
      const person = new Person(m.you);
      scene.add(person.root);
      me = { person, body: { x: m.you.x, y: m.you.y, z: m.you.z, vy: 0 }, turn: m.you.turn, sitting: false };
      $('#welcome').hidden = true;
      $('#hud').hidden = false;
      document.activeElement?.blur();
      input.enabled = true;
      setTimeout(() => $('#help').classList.add('gone'), 12_000);
    } else Object.assign(me.body, { x: m.you.x, y: m.you.y, z: m.you.z, vy: 0 });
    showOnline();
  },
  enter(m) {
    addOther(m.player);
    showOnline();
  },
  leave(m) {
    removeOther(m.id);
    showOnline();
  },
  moves(m) {
    const at = performance.now();
    for (const [id, x, y, z, turn, pose] of m.list) {
      const samples = others.get(id)?.samples;
      if (!samples) continue;
      // 站了一会儿再动时补一个起点，免得从很久以前慢慢滑过来
      const last = samples.at(-1);
      if (at - last.at > 250) samples.push({ ...last, at: at - 1000 / SEND_HZ });
      samples.push({ at, x, y, z, turn, pose });
      if (samples.length > 30) samples.shift();
    }
  },
  emote(m) {
    others.get(m.id)?.person.wave(performance.now() / 1000);
  },
  fix(m) {
    if (me) Object.assign(me.body, { x: m.x, y: m.y, z: m.z, vy: 0 });
  },
  lost(full) {
    notice(full ? '岛上人满了，正在等位置…' : '连接断了，正在重新上岛…');
  },
};

$('#welcome').addEventListener('submit', (e) => {
  e.preventDefault();
  const profile = { name: $('#name').value, shirt: $('#shirts input:checked').value };
  store.set('name', profile.name);
  store.set('shirt', profile.shirt);
  $('#welcome button').disabled = true;
  $('#welcome button').textContent = '正在上岛…';
  send = connect(profile, handlers);
});

// ---- 每一帧 ----
const turnBetween = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

function updateMe(dt) {
  const want = input.read();
  const moving = Math.hypot(want.x, want.z) > 0;
  if (me.sitting && (moving || want.jump)) setSitting(false);
  // 掉帧时拆成小步，结果不受帧率影响
  for (let left = dt; left > 0; left -= 1 / 60) stepBody(me.body, want, Math.min(left, 1 / 60));
  if (moving) me.turn = turnBetween(me.turn, Math.atan2(want.x, want.z), 1 - Math.exp(-12 * dt));
  const airborne = me.body.y > groundHeight(me.body.x, me.body.z) + 0.05;
  me.person.pose = me.sitting ? 'sit' : airborne ? 'jump' : moving ? (want.run ? 'run' : 'walk') : 'idle';
  me.person.root.position.copy(me.body);
  me.person.root.rotation.y = me.turn;
}

let lastSent = '';
setInterval(() => {
  if (!me) return;
  const { x, y, z } = me.body;
  const r = (n) => Math.round(n * 100) / 100;
  const message = { t: 'move', x: r(x), y: r(y), z: r(z), turn: r(me.turn), pose: me.person.pose };
  const text = JSON.stringify(message);
  if (text !== lastSent && send(message) !== false) lastSent = text;
}, 1000 / SEND_HZ);

function updateOther({ person, samples }, now) {
  const at = now - DELAY;
  while (samples.length > 1 && samples[1].at <= at) samples.shift();
  const [a, b] = samples;
  const k = b ? THREE.MathUtils.clamp((at - a.at) / (b.at - a.at), 0, 1) : 0;
  const to = b ?? a;
  person.root.position.set(a.x + (to.x - a.x) * k, a.y + (to.y - a.y) * k, a.z + (to.z - a.z) * k);
  person.root.rotation.y = turnBetween(a.turn, to.turn, k);
  person.pose = to.pose;
}

const focus = new THREE.Vector3(SPAWN.x, groundHeight(SPAWN.x, SPAWN.z) + 1.3, SPAWN.z);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
function updateCamera(t, dt) {
  if (!me) {
    const a = 0.75 + (calm ? 0 : Math.sin(t * 0.05) * 0.35);
    camera.position.set(Math.sin(a) * 88, 27, Math.cos(a) * 88);
    camera.lookAt(0, 3, 0);
    return;
  }
  const target = me.person.root.position;
  const k = 1 - Math.exp(-16 * dt);
  focus.x += (target.x - focus.x) * k;
  focus.y += (target.y + 1.3 - focus.y) * k;
  focus.z += (target.z - focus.z) * k;
  const flat = Math.cos(input.pitch) * input.distance;
  camera.position.set(focus.x + Math.sin(input.yaw) * flat, focus.y + Math.sin(input.pitch) * input.distance, focus.z + Math.cos(input.yaw) * flat);
  camera.position.y = Math.max(camera.position.y, groundHeight(camera.position.x, camera.position.z) + 0.6, 0.6);
  camera.lookAt(focus);
}

let last = performance.now();
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const t = now / 1000;
  if (me) {
    updateMe(dt);
    me.person.animate(t, dt);
  }
  for (const o of others.values()) {
    updateOther(o, now);
    o.person.animate(t, dt);
  }
  updateCamera(t, dt);
  // 登岛页固定用好天气，上岛后按大家共用的时间
  const phase = Number.isFinite(fixedTime) ? fixedTime : me ? dayPhase(Date.now() + clockOffset) : 0.25;
  island.update(t, phase, focus, camera.position, me !== null);
  renderer.render(scene, camera);
});
