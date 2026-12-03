import * as THREE from 'three';
import { mesh } from './build.ts';

const LENGTH = 320; // metres of road drawn ahead and behind

export function buildOutside(lite: boolean) {
  // scenery for the view through the windscreen

  const root = new THREE.Group();
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);

  const sky = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() } },
    vertexShader: 'varying vec3 v; void main(){ v = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 horizon; varying vec3 v; void main(){ float h = clamp(normalize(v).y*2.6,0.0,1.0); gl_FragColor = vec4(mix(horizon, top, pow(h,0.65)),1.0); \n#include <colorspace_fragment>\n }',
  });
  mesh(root, new THREE.SphereGeometry(380, 32, 16), sky).raycast = () => {};

  // road surface with a generated asphalt grain
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#3a3b3e'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6000; i++) { const v = 35 + Math.random() * 50; g.fillStyle = `rgb(${v},${v},${v + 3})`; g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
  const asphalt = new THREE.CanvasTexture(c);
  asphalt.wrapS = asphalt.wrapT = THREE.RepeatWrapping;
  asphalt.repeat.set(4, 80);
  asphalt.colorSpace = THREE.SRGBColorSpace;
  asphalt.anisotropy = 8;
  const ground = -0.36;
  // UK: we drive in the left lane, so the road extends mostly to the right of the car
  mesh(root, new THREE.PlaneGeometry(11, LENGTH), std({ map: asphalt, roughness: 0.82 }), [1.9, ground, -60], [-Math.PI / 2, 0, 0]);
  const verge = std({ color: '#11180f', roughness: 1 });
  for (const x of [-28.6, 32.4]) mesh(root, new THREE.PlaneGeometry(50, LENGTH), verge, [x, ground - 0.02, -60], [-Math.PI / 2, 0, 0]);

  const dummy = new THREE.Object3D();
  const strip = (geo: THREE.BufferGeometry, mat: THREE.Material, spacing: number, xs: number[], y: number) => {
    const per = Math.ceil(LENGTH / spacing);
    const inst = new THREE.InstancedMesh(geo, mat, per * xs.length);
    let i = 0;
    for (const x of xs) for (let k = 0; k < per; k++) { dummy.position.set(x, y, -k * spacing); dummy.updateMatrix(); inst.setMatrixAt(i++, dummy.matrix); }
    const holder = new THREE.Group();
    holder.add(inst);
    holder.userData.spacing = spacing;
    inst.frustumCulled = false;
    inst.raycast = () => {};
    root.add(holder);
    return holder;
  };
  const paint = std({ color: '#c9ccd0', roughness: 0.6, emissive: '#33363a' });
  const dash = new THREE.PlaneGeometry(0.14, 3).rotateX(-Math.PI / 2);
  const edge = new THREE.PlaneGeometry(0.16, 8).rotateX(-Math.PI / 2);
  const reflect = new THREE.MeshBasicMaterial({ color: '#ffb347' });
  const lampHead = new THREE.MeshBasicMaterial({ color: '#ffd9a0', toneMapped: false });
  const postMat = std({ color: '#8d9197' }), poleMat = std({ color: '#3a3f47' });
  const moving = [
    strip(dash, paint, 9, [1.75], ground + 0.004),
    strip(edge, paint, 8, [-1.7, 5.35], ground + 0.004),
    strip(new THREE.BoxGeometry(0.08, 0.04, 0.12), reflect, 18, [1.75, -1.9], ground + 0.02),
    strip(new THREE.BoxGeometry(0.1, 0.9, 0.1), postMat, 25, [-3.2, 8.2], ground + 0.45),
  ];
  const poles = strip(new THREE.CylinderGeometry(0.08, 0.12, 6, 6), poleMat, 36, [-6.5, 10.5], ground + 3);
  const heads = strip(new THREE.BoxGeometry(0.8, 0.16, 0.3), lampHead, 36, [-6.1, 10.1], ground + 6);
  moving.push(poles, heads);

  // hedgerows and trees of mixed size; the pattern repeats every 12 slots so it scrolls without jumps
  const spacing = lite ? 9 : 6, repeat = 12, count = Math.ceil(LENGTH / spacing);
  const sides = [-14, 17, -23, 27, -38, 44];
  const foliage = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), std({ color: '#141c1a', roughness: 1, flatShading: true }), count * sides.length);
  let seed = 11;
  const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  const pattern = sides.map(() => Array.from({ length: repeat }, () => [random(), random(), random()]));
  let n = 0;
  sides.forEach((x, side) => {
    for (let k = 0; k < count; k++) {
      const [a, b, c] = pattern[side][k % repeat];
      const radius = 0.45 + a * a * 1.25;
      dummy.position.set(x + (b - 0.5) * 6, ground + radius * 0.7, -k * spacing - c * 4);
      dummy.scale.set(radius, radius * (0.8 + c * 0.9), radius);
      dummy.updateMatrix();
      foliage.setMatrixAt(n++, dummy.matrix);
    }
  });
  dummy.scale.set(1, 1, 1);
  foliage.frustumCulled = false;
  const hedge = new THREE.Group();
  hedge.add(foliage);
  hedge.userData.spacing = spacing * repeat;
  root.add(hedge);
  moving.push(hedge);

  // distant town lights along the horizon
  const lights = new Float32Array(160 * 3);
  for (let i = 0; i < 160; i++) lights.set([(random() - 0.5) * 420, ground + 0.5 + random() * random() * 7, -230 - random() * 40], i * 3);
  const town = new THREE.BufferGeometry();
  town.setAttribute('position', new THREE.BufferAttribute(lights, 3));
  const townMat = new THREE.PointsMaterial({ color: '#ffd7a0', size: 2.2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8 });
  root.add(new THREE.Points(town, townMat));

  // far hills
  const hills = new THREE.CylinderGeometry(300, 300, 40, 96, 1, true);
  const p = hills.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) { const a = Math.atan2(p.getZ(i), p.getX(i)); p.setY(i, -2 + 9 * Math.abs(Math.sin(a * 5) * Math.sin(a * 2.3)) + 3 * Math.sin(a * 17)); }
  const hillMat = new THREE.MeshBasicMaterial({ color: '#0a0e17', side: THREE.BackSide, fog: false });
  mesh(root, hills, hillMat).raycast = () => {};

  // Night is drawn without colour, to sit with the website around it; dusk keeps its colours.
  const tones: [part: THREE.Color, night: string, dusk: string][] = [
    [sky.uniforms.top.value, '#050505', '#16294d'],
    [sky.uniforms.horizon.value, '#1b1b1b', '#c97a58'],
    [hillMat.color, '#060606', '#1a1a29'],
    [verge.color, '#101010', '#11180f'],
    [(foliage.material as THREE.MeshStandardMaterial).color, '#161616', '#141c1a'],
    [paint.color, '#cccccc', '#c9ccd0'],
    [paint.emissive, '#353535', '#33363a'],
    [reflect.color, '#e8e8e8', '#ffb347'],
    [lampHead.color, '#f2f2f2', '#ffd9a0'],
    [postMat.color, '#919191', '#8d9197'],
    [poleMat.color, '#3d3d3d', '#3a3f47'],
    [townMat.color, '#e6e6e6', '#ffd7a0'],
  ];

  let night = -1;
  return {
    root,
    update(distance: number, isNight: boolean) {
      for (const m of moving) m.position.z = distance % m.userData.spacing;
      const n = isNight ? 1 : 0;
      if (n !== night) {
        night = n;
        for (const [colour, dark, dusk] of tones) colour.set(isNight ? dark : dusk);
      }
    },
  };
}
