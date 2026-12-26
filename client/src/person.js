// 岛上的人：外形、名字和动作。
import * as THREE from 'three';

const GEO = {
  torso: new THREE.CylinderGeometry(0.21, 0.29, 0.62, 8),
  head: new THREE.IcosahedronGeometry(0.25, 2),
  hair: new THREE.SphereGeometry(0.27, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5),
  arm: new THREE.CapsuleGeometry(0.07, 0.38, 3, 7).translate(0, -0.22, 0),
  leg: new THREE.CapsuleGeometry(0.09, 0.36, 3, 7).translate(0, -0.25, 0),
  eye: new THREE.SphereGeometry(0.032, 6, 6),
};
const MAT = Object.fromEntries(
  Object.entries({ skin: '#eab98f', hair: '#4a372d', pants: '#4b6470', eye: '#2b2b2b' }).map(([k, c]) => [
    k, new THREE.MeshStandardMaterial({ color: c, roughness: 1 }),
  ]),
);

function nameLabel(text) {
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d');
  const font = '600 44px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
  g.font = font;
  canvas.width = Math.ceil(g.measureText(text).width) + 48;
  canvas.height = 72;
  g.font = font;
  g.fillStyle = 'rgba(255,250,240,.88)';
  g.beginPath();
  g.roundRect(0, 0, canvas.width, 72, 36);
  g.fill();
  g.fillStyle = '#26424a';
  g.textBaseline = 'middle';
  g.fillText(text, 24, 39);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, fog: false }));
  sprite.scale.set((canvas.width / 72) * 0.36, 0.36, 1);
  sprite.position.y = 2.05;
  return sprite;
}

export class Person {
  constructor({ name, shirt }) {
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.shirt = new THREE.MeshStandardMaterial({ color: shirt, roughness: 1 });
    const part = (geo, material, x, y, z = 0) => {
      const m = new THREE.Mesh(geo, material);
      m.position.set(x, y, z);
      m.castShadow = true;
      this.body.add(m);
      return m;
    };
    part(GEO.torso, this.shirt, 0, 0.88);
    part(GEO.head, MAT.skin, 0, 1.42);
    part(GEO.hair, MAT.hair, 0, 1.46, -0.03).rotation.x = -0.25;
    part(GEO.eye, MAT.eye, -0.09, 1.43, 0.23);
    part(GEO.eye, MAT.eye, 0.09, 1.43, 0.23);
    this.arms = [part(GEO.arm, this.shirt, -0.3, 1.12), part(GEO.arm, this.shirt, 0.3, 1.12)];
    this.legs = [part(GEO.leg, MAT.pants, -0.12, 0.58), part(GEO.leg, MAT.pants, 0.12, 0.58)];
    this.label = nameLabel(name);
    this.root.add(this.body, this.label);
    this.stride = 0;
    this.waveUntil = 0;
    this.pose = 'idle';
  }

  wave(t) {
    this.waveUntil = t + 2;
  }

  animate(t, dt) {
    const ease = 1 - Math.exp(-14 * dt);
    const moving = this.pose === 'walk' || this.pose === 'run';
    this.stride += dt * (this.pose === 'run' ? 13 : 8.5);
    const swing = moving ? Math.sin(this.stride) * (this.pose === 'run' ? 1 : 0.6) : 0;
    const sit = this.pose === 'sit';
    const to = (o, axis, v) => (o.rotation[axis] += (v - o.rotation[axis]) * ease);
    const jump = this.pose === 'jump';
    to(this.legs[0], 'x', sit ? -1.5 : jump ? -0.6 : swing);
    to(this.legs[1], 'x', sit ? -1.5 : jump ? 0.3 : -swing);
    const waving = t < this.waveUntil;
    to(this.arms[0], 'x', sit ? -0.5 : -swing);
    to(this.arms[1], 'x', waving ? 0 : sit ? -0.5 : swing);
    to(this.arms[0], 'z', jump ? -1.1 : -0.12);
    to(this.arms[1], 'z', waving ? 2.6 + Math.sin(t * 13) * 0.35 : jump ? 1.1 : 0.12);
    const bob = moving ? Math.abs(Math.sin(this.stride)) * 0.05 : Math.sin(t * 2) * 0.008;
    this.body.position.y += ((sit ? -0.47 : bob) - this.body.position.y) * ease;
  }

  dispose() {
    this.root.removeFromParent();
    this.shirt.dispose();
    this.label.material.map.dispose();
    this.label.material.dispose();
  }
}
