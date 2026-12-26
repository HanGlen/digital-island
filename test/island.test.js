import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import WebSocket from 'ws';
import { attachGame } from '../server/game.js';
import { cleanName, parseClientMessage } from '../shared/protocol.js';
import { MIN_GROUND, SCENERY, SPAWN, canStand, groundHeight, stepBody } from '../shared/world.js';

test('上岛的地方能站人，也留了空地', () => {
  assert.ok(canStand(SPAWN.x, SPAWN.z));
  assert.ok(SCENERY.length > 60);
  for (let x = -3; x <= 3; x++) for (let z = 0; z <= 3; z++) assert.ok(canStand(SPAWN.x + x, SPAWN.z - z));
});

test('往任何方向一直走都走不出海', () => {
  for (let a = 0; a < 16; a++) {
    const dir = { x: Math.cos((a * Math.PI) / 8), z: Math.sin((a * Math.PI) / 8), run: true };
    const body = { x: 0, y: groundHeight(0, 8), z: 8, vy: 0 };
    for (let i = 0; i < 1800; i++) stepBody(body, dir, 1 / 60);
    assert.ok(groundHeight(body.x, body.z) >= MIN_GROUND);
  }
});

test('跳起来会落回地面', () => {
  const body = { x: 0, y: groundHeight(0, 8), z: 8, vy: 0 };
  stepBody(body, { x: 0, z: 0, jump: true }, 1 / 60);
  assert.ok(body.y > groundHeight(0, 8));
  for (let i = 0; i < 120; i++) stepBody(body, { x: 0, z: 0 }, 1 / 60);
  assert.equal(body.y, groundHeight(0, 8));
});

test('名字和消息会清洗', () => {
  assert.equal(cleanName('  小\n明\u202e  '), '小明');
  assert.equal(cleanName(''), '岛民');
  assert.equal([...cleanName('岛'.repeat(50))].length, 12);
  assert.equal(parseClientMessage('坏的'), null);
  assert.equal(parseClientMessage('null'), null);
  assert.equal(parseClientMessage('{"t":"move","x":null,"y":0,"z":0,"turn":0,"pose":"idle"}'), null);
});

test('两个人同时上岛：互相看见、走动同步、瞬移被拒、离开通知', async (t) => {
  const http = createServer();
  const game = attachGame(http);
  t.after(() => {
    game.close();
    http.close();
  });
  await once(http.listen(0), 'listening');
  const enter = async (name) => {
    const ws = new WebSocket(`ws://localhost:${http.address().port}/ws`);
    const inbox = [];
    const waiting = [];
    ws.on('message', (raw) => {
      const m = JSON.parse(raw);
      const i = waiting.findIndex((w) => w.type === m.t);
      if (i >= 0) waiting.splice(i, 1)[0].done(m);
      else inbox.push(m);
    });
    const next = (type) => {
      const i = inbox.findIndex((m) => m.t === type);
      return i >= 0 ? inbox.splice(i, 1)[0] : new Promise((done) => waiting.push({ type, done }));
    };
    await once(ws, 'open');
    const say = (m) => ws.send(JSON.stringify(m));
    say({ t: 'join', name });
    return { ws, next, say, welcome: await next('welcome') };
  };

  const a = await enter('阿海');
  const b = await enter('小岛');
  assert.deepEqual(b.welcome.players.map((p) => p.name), ['阿海']);
  assert.equal((await a.next('enter')).player.name, '小岛');

  const { x, z } = a.welcome.you;
  a.say({ t: 'move', x, y: groundHeight(x, z - 0.5), z: z - 0.5, turn: 0, pose: 'walk' });
  const { list } = await b.next('moves');
  assert.equal(list[0][0], a.welcome.you.id);
  assert.ok(Math.abs(list[0][3] - (z - 0.5)) < 0.02);

  a.say({ t: 'move', x: 0, y: groundHeight(0, 8), z: 8, turn: 0, pose: 'walk' });
  assert.ok(Math.abs((await a.next('fix')).z - (z - 0.5)) < 0.02);

  a.say({ t: 'emote', kind: 'wave' });
  assert.equal((await b.next('emote')).id, a.welcome.you.id);
  a.ws.close();
  assert.equal((await b.next('leave')).id, a.welcome.you.id);
});
