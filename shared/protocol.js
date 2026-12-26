// 浏览器和服务器之间的消息格式。服务器不信任收到的任何内容，全部先过这里。

export const SEND_HZ = 15;
export const MAX_NAME = 12;
export const SHIRTS = ['#d9694a', '#e3a83b', '#5c9a6b', '#3f8fa8', '#6c74b8', '#c56f93'];
export const POSES = ['idle', 'walk', 'run', 'jump', 'sit'];
export const EMOTES = ['wave'];

/** 去掉控制字符、换行和隐形字符，限制长度。 */
export function cleanName(value) {
  const text = typeof value === 'string' ? value.normalize('NFC') : '';
  const name = [...text.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, MAX_NAME).join('').trim();
  return name || '岛民';
}

/** 解析浏览器发来的消息；不合格返回 null。 */
export function parseClientMessage(raw) {
  let m;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!m || typeof m !== 'object') return null;
  if (m.t === 'join') {
    return { t: 'join', name: cleanName(m.name), shirt: SHIRTS.includes(m.shirt) ? m.shirt : SHIRTS[0] };
  }
  if (m.t === 'move') {
    if (![m.x, m.y, m.z, m.turn].every(Number.isFinite) || !POSES.includes(m.pose)) return null;
    return { t: 'move', x: m.x, y: m.y, z: m.z, turn: m.turn, pose: m.pose };
  }
  if (m.t === 'emote' && EMOTES.includes(m.kind)) return { t: 'emote', kind: m.kind };
  return null;
}
