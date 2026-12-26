import { WebSocketServer } from 'ws';
import { SEND_HZ, parseClientMessage } from '../shared/protocol.js';
import { JUMP_SPEED, GRAVITY, RUN_SPEED, SPAWN, canStand, groundHeight } from '../shared/world.js';

const MAX_PLAYERS = 60;
const MAX_CONNECTIONS = 120;
const MAX_MESSAGES_PER_SECOND = 60;
const JOIN_TIMEOUT_MS = 10_000;
const JUMP_HEIGHT = JUMP_SPEED ** 2 / (2 * GRAVITY);
const round = (n) => Math.round(n * 100) / 100;

/** 把联机服务挂到一个 HTTP 服务器的 /ws 上。 */
export function attachGame(httpServer) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const players = new Map();
  let nextId = 1;

  httpServer.on('upgrade', (req, socket, head) => {
    if (req.url?.split('?')[0] !== '/ws') return; // 其他路径留给开发服务器
    if (wss.clients.size >= MAX_CONNECTIONS) return socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
  });

  const send = (ws, message) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(message));
  const broadcast = (message, except) => {
    const text = JSON.stringify(message);
    for (const p of players.values()) if (p !== except && p.ws.readyState === p.ws.OPEN) p.ws.send(text);
  };
  const publicInfo = ({ id, name, shirt, x, y, z, turn, pose }) => ({ id, name, shirt, x, y, z, turn, pose });

  function move(player, m) {
    // 按经过的时间给“可走距离”，攒着用，这样网络抖动不会误判，瞬移过不去
    const now = performance.now();
    player.budget = Math.min(6, player.budget + ((now - player.movedAt) / 1000) * RUN_SPEED * 1.15);
    player.movedAt = now;
    const distance = Math.hypot(m.x - player.x, m.z - player.z);
    const ground = groundHeight(m.x, m.z);
    const ok =
      distance <= player.budget && canStand(m.x, m.z) && m.y >= ground - 0.3 && m.y <= ground + JUMP_HEIGHT + 1.5;
    if (!ok) return send(player.ws, { t: 'fix', x: player.x, y: player.y, z: player.z });
    player.budget -= distance;
    Object.assign(player, { x: round(m.x), y: round(m.y), z: round(m.z), turn: round(m.turn), pose: m.pose, dirty: true });
  }

  wss.on('connection', (ws) => {
    let player = null;
    let windowStart = 0;
    let count = 0;
    ws.alive = true;
    const joinTimer = setTimeout(() => !player && ws.close(4001, 'join timeout'), JOIN_TIMEOUT_MS);

    ws.on('pong', () => (ws.alive = true));
    ws.on('error', () => ws.terminate());
    ws.on('message', (raw) => {
      const now = performance.now();
      if (now - windowStart > 1000) [windowStart, count] = [now, 0];
      if (++count > MAX_MESSAGES_PER_SECOND) return ws.close(4002, 'too many messages');

      const m = parseClientMessage(raw.toString());
      if (!m) return;
      if (m.t === 'join' && !player) {
        if (players.size >= MAX_PLAYERS) return ws.close(4003, 'full');
        const x = round(SPAWN.x + (Math.random() - 0.5) * 6);
        const z = round(SPAWN.z - Math.random() * 3);
        player = {
          ws, id: nextId++, name: m.name, shirt: m.shirt,
          x, z, y: round(groundHeight(x, z)), turn: Math.PI, pose: 'idle',
          budget: 2, movedAt: now, dirty: false,
        };
        send(ws, { t: 'welcome', now: Date.now(), you: publicInfo(player), players: [...players.values()].map(publicInfo) });
        players.set(player.id, player);
        broadcast({ t: 'enter', player: publicInfo(player) }, player);
      } else if (player && m.t === 'move') move(player, m);
      else if (player && m.t === 'emote') broadcast({ t: 'emote', id: player.id, kind: m.kind }, player);
    });
    ws.on('close', () => {
      clearTimeout(joinTimer);
      if (player && players.delete(player.id)) broadcast({ t: 'leave', id: player.id });
    });
  });

  const tick = setInterval(() => {
    const moved = [];
    for (const p of players.values()) {
      if (!p.dirty) continue;
      p.dirty = false;
      moved.push([p.id, p.x, p.y, p.z, p.turn, p.pose]);
    }
    if (moved.length) broadcast({ t: 'moves', list: moved });
  }, 1000 / SEND_HZ);

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) ws.terminate();
      else {
        ws.alive = false;
        ws.ping();
      }
    }
  }, 20_000);

  return {
    players,
    close() {
      clearInterval(tick);
      clearInterval(heartbeat);
      for (const ws of wss.clients) ws.terminate();
      wss.close();
    },
  };
}
