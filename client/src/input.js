// 键盘、鼠标和触屏统一成一份输入。
const KEYS = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  ShiftLeft: 'run', ShiftRight: 'run', Space: 'jump',
};

export function createInput(canvas, stick, onAction) {
  const held = new Set();
  const input = { x: 0, z: 0, run: false, jump: false, yaw: 0, pitch: 0.32, distance: 7.5, enabled: false };
  const knob = stick.querySelector('i');
  let stickAt = null;
  let tapJump = false;
  const pointers = new Map();
  let pinch = 0;

  addEventListener('keydown', (e) => {
    if (!input.enabled || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest?.('button') && e.code === 'Space') return;
    if (KEYS[e.code]) {
      held.add(KEYS[e.code]);
      e.preventDefault();
    } else if (!e.repeat && e.code === 'KeyE') onAction('wave');
    else if (!e.repeat && e.code === 'KeyC') onAction('sit');
  });
  addEventListener('keyup', (e) => held.delete(KEYS[e.code]));
  addEventListener('blur', () => held.clear());

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    pinch = 0;
  });
  canvas.addEventListener('pointermove', (e) => {
    const last = pointers.get(e.pointerId);
    if (!last || !input.enabled) return;
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 1) {
      input.yaw -= (e.clientX - last[0]) * 0.006;
      input.pitch = Math.min(1.25, Math.max(0.06, input.pitch + (e.clientY - last[1]) * 0.005));
    } else {
      const [a, b] = [...pointers.values()];
      const gap = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) zoom((pinch - gap) * 0.03);
      pinch = gap;
    }
  });
  const release = (e) => {
    pointers.delete(e.pointerId);
    pinch = 0;
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  const zoom = (d) => (input.distance = Math.min(16, Math.max(3.5, input.distance + d)));
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (input.enabled) zoom(Math.sign(e.deltaY) * 0.8);
  }, { passive: false });

  const moveStick = (e) => {
    const box = stick.getBoundingClientRect();
    let x = (e.clientX - box.left - box.width / 2) / 44;
    let y = (e.clientY - box.top - box.height / 2) / 44;
    const len = Math.hypot(x, y);
    if (len > 1) [x, y] = [x / len, y / len];
    stickAt = [x, y];
    knob.style.transform = `translate(${x * 36}px, ${y * 36}px)`;
  };
  const dropStick = () => {
    stickAt = null;
    knob.style.transform = '';
  };
  stick.addEventListener('pointerdown', (e) => {
    stick.setPointerCapture(e.pointerId);
    moveStick(e);
  });
  stick.addEventListener('pointermove', (e) => stickAt && moveStick(e));
  stick.addEventListener('pointerup', dropStick);
  stick.addEventListener('pointercancel', dropStick);

  return Object.assign(input, {
    tapJump: () => (tapJump = true),
    /** 每帧调用一次，把按键换算成世界坐标里的方向。 */
    read() {
      let x = held.has('right') - held.has('left');
      let y = held.has('down') - held.has('up');
      if (stickAt) [x, y] = stickAt;
      let len = Math.hypot(x, y);
      if (len < 0.15) x = y = len = 0;
      if (len > 1) [x, y] = [x / len, y / len];
      const [s, c] = [Math.sin(input.yaw), Math.cos(input.yaw)];
      input.x = x * c + y * s;
      input.z = -x * s + y * c;
      input.run = held.has('run') || (stickAt !== null && len > 0.92);
      input.jump = held.has('jump') || tapJump;
      tapJump = false;
      return input;
    },
  });
}
