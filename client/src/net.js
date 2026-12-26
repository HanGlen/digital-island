// 联机：连上服务器，断了自动重连。
export function connect(profile, handlers) {
  let ws;
  let tries = 0;
  const open = () => {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onopen = () => ws.send(JSON.stringify({ t: 'join', ...profile }));
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.t === 'welcome') tries = 0;
      handlers[m.t]?.(m);
    };
    ws.onclose = (e) => {
      const full = e.code === 4003;
      handlers.lost(full);
      setTimeout(open, full ? 10_000 : Math.min(8000, 800 * 2 ** tries++));
    };
  };
  open();
  return (message) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(message));
}
