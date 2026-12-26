// 岛的样子：地形、海、树、天空和昼夜。
import * as THREE from 'three';
import { SCENERY, groundHeight } from '../../shared/world.js';

const color = (hex) => new THREE.Color(hex);
const mat = (hex) => new THREE.MeshStandardMaterial({ color: hex, flatShading: true, roughness: 1 });

// 挡在镜头和自己之间的树会镂空，免得看不见人。镜头总是对着自己，所以只看画面中心那一圈。
const seeThrough = { value: 0 };
const treeMat = (hex) => {
  const m = mat(hex);
  m.onBeforeCompile = (shader) => {
    shader.uniforms.personAt = seeThrough;
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform float personAt;\nvoid main() {')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        if (vViewPosition.z < personAt - 0.5) {
          float off = length(vViewPosition.xy) / max(vViewPosition.z, 0.01) * personAt;
          float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          if (off < 1.5 + grain * 0.9) discard;
        }`);
  };
  return m;
};

function buildTerrain() {
  const geo = new THREE.PlaneGeometry(190, 190, 126, 126).rotateX(-Math.PI / 2).toNonIndexed();
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, groundHeight(pos.getX(i), pos.getZ(i)));
  const sand = color('#f0d9a4'), wet = color('#d3b783'), grass = color('#8fbf62'), deep = color('#639c50'), rock = color('#a39a8a');
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i += 3) {
    const ys = [pos.getY(i), pos.getY(i + 1), pos.getY(i + 2)];
    const h = (ys[0] + ys[1] + ys[2]) / 3;
    const slope = Math.max(...ys) - Math.min(...ys);
    const vary = Math.sin(pos.getX(i) * 12.9 + pos.getZ(i) * 78.2) * 0.5 + 0.5;
    if (h < 0.12) c.copy(wet);
    else if (h < 1.05 + vary * 0.25) c.copy(sand);
    else if (slope > 1.9 || h > 12) c.copy(rock);
    else c.copy(grass).lerp(deep, Math.min(1, h / 11) * 0.6 + vary * 0.3);
    for (let k = 0; k < 3; k++) c.toArray(colors, (i + k) * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  mesh.receiveShadow = true;
  return mesh;
}

function buildSea() {
  const geo = new THREE.PlaneGeometry(190, 190, 95, 95).rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const foam = color('#e4f6ee'), shallow = color('#7fd6cf'), deep = color('#2f93ac');
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const depth = -groundHeight(pos.getX(i), pos.getZ(i));
    c.copy(shallow).lerp(deep, THREE.MathUtils.smoothstep(depth, 0.5, 6.5));
    if (depth < 0.35) c.lerp(foam, 0.7);
    c.toArray(colors, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.45, transparent: true, opacity: 0.86 });
  const near = new THREE.Mesh(geo, material);
  const far = new THREE.Mesh(
    new THREE.RingGeometry(94, 600, 48).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: deep, roughness: 0.6 }),
  );
  far.position.y = -0.3;
  const group = new THREE.Group().add(near, far);
  group.userData.update = (t) => {
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      pos.setY(i, Math.sin(x * 0.35 + t * 1.1) * 0.07 + Math.cos(z * 0.42 + t * 0.9) * 0.07);
    }
    pos.needsUpdate = true;
  };
  return group;
}

/** 同一种零件合成一个 InstancedMesh，几百棵树也只画几次。 */
function instanced(geo, material, items, place) {
  const mesh = new THREE.InstancedMesh(geo, material, items.length);
  const o = new THREE.Object3D();
  items.forEach((item, i) => {
    o.position.set(0, 0, 0);
    o.rotation.set(0, 0, 0);
    o.scale.setScalar(1);
    place(o, item);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

function buildScenery() {
  const group = new THREE.Group();
  const of = (kind) => SCENERY.filter((s) => s.kind === kind);
  const base = (o, s, lift) => o.position.set(s.x, groundHeight(s.x, s.z) + lift * s.size, s.z);

  const trees = of('tree');
  group.add(instanced(new THREE.CylinderGeometry(0.16, 0.26, 1.6, 6), treeMat('#8a6242'), trees, (o, s) => {
    base(o, s, 0.6);
    o.scale.setScalar(s.size);
  }));
  [[1.5, 2.4, '#4f8f4c'], [1.15, 3.5, '#5fa354'], [0.75, 4.5, '#75b85f']].forEach(([r, y, hex]) =>
    group.add(instanced(new THREE.ConeGeometry(r, 1.9, 7), treeMat(hex), trees, (o, s) => {
      base(o, s, y);
      o.rotation.y = s.turn;
      o.scale.setScalar(s.size);
    })));

  const palms = of('palm');
  const trunk = new THREE.CylinderGeometry(0.12, 0.22, 4.4, 6, 5).translate(0, 2.2, 0);
  const tp = trunk.attributes.position;
  for (let i = 0; i < tp.count; i++) tp.setX(i, tp.getX(i) + (tp.getY(i) / 4.4) ** 2 * 1.1);
  trunk.computeVertexNormals();
  group.add(instanced(trunk, treeMat('#a87f55'), palms, (o, s) => {
    base(o, s, -0.1);
    o.rotation.y = s.turn;
    o.scale.setScalar(s.size);
  }));
  const leaf = new THREE.ConeGeometry(0.42, 2.5, 4).scale(1, 1, 0.22).rotateX(Math.PI / 2).translate(0, 0, 1.2);
  const leaves = palms.flatMap((s) => Array.from({ length: 7 }, (_, i) => ({ ...s, i })));
  group.add(instanced(leaf, treeMat('#5aa556'), leaves, (o, s) => {
    base(o, s, 4.3);
    o.position.x += Math.cos(s.turn) * 1.1 * s.size;
    o.position.z -= Math.sin(s.turn) * 1.1 * s.size;
    o.rotation.set(0.42, s.turn + (s.i / 7) * Math.PI * 2, 0, 'YXZ');
    o.scale.setScalar(s.size);
  }));

  group.add(instanced(new THREE.DodecahedronGeometry(0.95), mat('#9b978d'), of('rock'), (o, s) => {
    base(o, s, 0.2);
    o.rotation.y = s.turn;
    o.scale.set(s.size, s.size * 0.75, s.size);
  }));
  return group;
}

function buildClouds() {
  const group = new THREE.Group();
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const material = new THREE.MeshStandardMaterial({ color: '#ffffff', flatShading: true, roughness: 1, fog: false, emissive: '#ffffff', emissiveIntensity: 0.5 });
  for (let i = 0; i < 9; i++) {
    const cloud = new THREE.Group();
    [[0, 0, 5], [5, -0.6, 3.6], [-5, -0.8, 3.4], [1.5, 1.6, 3.6]].forEach(([x, y, r]) => {
      const puff = new THREE.Mesh(geo, material);
      puff.position.set(x, y, (i % 3) - 1);
      puff.scale.set(r, r * 0.55, r * 0.8);
      cloud.add(puff);
    });
    const a = (i / 9) * Math.PI * 2;
    cloud.position.set(Math.cos(a) * (110 + (i % 3) * 30), 38 + (i % 4) * 7, Math.sin(a) * (110 + (i % 3) * 30));
    cloud.rotation.y = a;
    group.add(cloud);
  }
  group.userData.material = material;
  return group;
}

// 一天里天空的颜色：[太阳高度, 天顶, 地平线, 阳光]
const SKY = [
  [-0.35, '#142447', '#35527a', '#8fa9e0'],
  [-0.02, '#4a5f92', '#f0a07e', '#ff9d6b'],
  [0.3, '#5fb0d6', '#f7dfc0', '#ffd9a6'],
  [0.7, '#4fa9d8', '#cdeaf0', '#fff3dc'],
].map(([at, ...cs]) => [at, ...cs.map(color)]);

export function createIsland(scene) {
  scene.fog = new THREE.Fog('#cdeaf0', 90, 330);
  const sea = buildSea();
  const clouds = buildClouds();
  scene.add(buildTerrain(), sea, buildScenery(), clouds);

  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(480, 24, 12),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: color('#4fa9d8') }, low: { value: color('#cdeaf0') } },
      vertexShader: 'varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 low; varying float h; void main(){ gl_FragColor = vec4(mix(low, top, smoothstep(0.,.55,h)),1.);\n#include <colorspace_fragment>\n}',
    }),
  );
  const starPoints = Array.from({ length: 500 }, () => {
    const v = new THREE.Vector3().randomDirection();
    v.y = Math.abs(v.y);
    return v.multiplyScalar(450);
  });
  const stars = new THREE.Points(
    new THREE.BufferGeometry().setFromPoints(starPoints),
    new THREE.PointsMaterial({ color: '#ffffff', size: 2, sizeAttenuation: false, transparent: true, fog: false, depthWrite: false }),
  );
  const sun = new THREE.DirectionalLight('#fff', 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.06;
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 220 });
  const ambient = new THREE.HemisphereLight('#dff1ff', '#b99f78', 1.4);
  scene.add(sky, stars, sun, sun.target, ambient);

  const mix = SKY[0].slice(1).map((c) => c.clone());
  const direction = new THREE.Vector3();

  return {
    /** t 秒数，phase 见 dayPhase，focus 是自己的位置，eye 是镜头，watching 表示镜头正跟着自己。 */
    update(t, phase, focus, eye, watching) {
      seeThrough.value = watching ? eye.distanceTo(focus) : 0;
      const day = phase < 0.72;
      const angle = day ? (phase / 0.72) * Math.PI : ((phase - 0.72) / 0.28) * Math.PI;
      const height = day ? Math.sin(angle) : -Math.sin(angle);
      let i = 1;
      while (i < SKY.length - 1 && height > SKY[i][0]) i++;
      const [a, b] = [SKY[i - 1], SKY[i]];
      const k = THREE.MathUtils.clamp((height - a[0]) / (b[0] - a[0]), 0, 1);
      mix.forEach((c, n) => c.lerpColors(a[n + 1], b[n + 1], k));
      sky.material.uniforms.top.value.copy(mix[0]);
      sky.material.uniforms.low.value.copy(mix[1]);
      scene.fog.color.copy(mix[1]);
      sun.color.copy(mix[2]);

      // 夜里换成月光；交接时亮度降到最低，看不出光源跳变
      const strength = Math.min(1, Math.abs(height) * 5);
      sun.intensity = (day ? 3 : 1) * strength;
      ambient.intensity = THREE.MathUtils.lerp(0.75, 1.5, THREE.MathUtils.smoothstep(height, -0.3, 0.4));
      direction.set(Math.cos(angle) * 0.9, Math.abs(height) + 0.18, 0.5).normalize();
      sun.target.position.copy(focus);
      sun.position.copy(focus).addScaledVector(direction, 110);

      stars.material.opacity = THREE.MathUtils.smoothstep(-height, 0.02, 0.4);
      stars.visible = stars.material.opacity > 0;
      sky.position.copy(eye);
      stars.position.copy(eye);
      clouds.userData.material.emissive.copy(mix[1]);
      clouds.rotation.y = t * 0.004;
      sea.userData.update(t);
    },
  };
}
