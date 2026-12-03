import * as THREE from 'three';
import { straighten } from '../photo/geometry.ts';
import type { Pt } from '../photo/homography.ts';
import type { Layout } from '../photo/cockpits/index.ts';
import { buildOutside } from './outside.ts';

/**
 * The live road seen through the windscreen. Its camera is matched to the photograph: the horizon and
 * vanishing point sit where the layout says, and it renders only the windscreen's part of the picture.
 */
export function createRoad(canvas: HTMLCanvasElement, layout: Layout, lite: boolean) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !lite, powerPreference: 'high-performance' });
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#2a2436', 40, 240);
  const outside = buildOutside(lite);
  // the road is built for driving on the left; mirrored for countries that drive on the right
  if (layout.traffic === 'right') outside.root.scale.x = -1;
  const hemi = new THREE.HemisphereLight('#9fb4d8', '#201a18', 0.9);
  const sun = new THREE.DirectionalLight('#ffd2b0', 1.1);
  sun.position.set(-3, 4, -6);
  const heads = [-0.65, 0.65].map((x) => {
    const light = new THREE.SpotLight('#eaf2ff', 0, 140, 0.5, 0.55, 1.1);
    light.position.set(x, 0.35, -2.6);
    light.target.position.set(x * 1.4, -0.5, -22);
    scene.add(light.target);
    return light;
  });
  scene.add(outside.root, hemi, sun, ...heads);

  const { body } = straighten(layout);
  const ys = layout.windscreen.map((p) => body(p as Pt)[1]);
  const top = Math.max(0, Math.min(...ys)), bottom = Math.min(layout.height, Math.max(...ys));
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(layout.roadCamera.eyeX, 1.29, 0); // the driver sits off the car's centre line
  const near = 0.1, far = 900;
  const aimAt = (horizonY: number) => {
    const { centreX, focal } = layout.roadCamera;
    camera.projectionMatrix.makePerspective(
      ((0 - centreX) / focal) * near, ((layout.width - centreX) / focal) * near,
      ((horizonY - top) / focal) * near, ((horizonY - bottom) / focal) * near, near, far,
    );
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  };

  return {
    /** The part of the photograph this canvas covers. */
    area: { x: 0, y: top, w: layout.width, h: bottom - top },
    resize(pixelWidth: number) {
      const w = Math.round(Math.min(pixelWidth, lite ? 1100 : 2600));
      renderer.setSize(w, Math.round((w * (bottom - top)) / layout.width), false);
    },
    render(distance: number, night: boolean, headlights: number, pitch: number) {
      outside.update(distance, night);
      // at night every light is white or grey; at dusk they keep their colours
      scene.fog!.color.set(night ? '#0c0c0c' : '#6b4a52');
      hemi.color.set(night ? '#bdbdbd' : '#9fb4d8');
      hemi.groundColor.set(night ? '#1c1c1c' : '#201a18');
      sun.color.set(night ? '#d6d6d6' : '#ffd2b0');
      for (const h of heads) h.color.set(night ? '#f4f4f4' : '#eaf2ff');
      hemi.intensity = night ? 0.28 : 1;
      sun.intensity = night ? 0.1 : 1.25;
      for (const h of heads) {
        h.intensity = headlights === 0 ? 0 : headlights === 1 ? 90 : 260;
        h.distance = headlights === 2 ? 220 : 70;
        h.target.position.y = headlights === 2 ? 0 : -1.1;
      }
      aimAt(layout.roadCamera.horizonY + pitch);
      renderer.render(scene, camera);
    },
    dispose() {
      renderer.dispose();
      renderer.forceContextLoss(); // a new car makes a new renderer; do not leave old ones holding the graphics card
    },
  };
}
