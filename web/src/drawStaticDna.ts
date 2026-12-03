import { Color, Vector3 } from 'three';
import type { BufferGeometry, PerspectiveCamera } from 'three';
import type { DnaConfig } from './dnaConfig';
import type { getFraming } from './dnaGeometry';

export function drawStaticDna(
  canvas: HTMLCanvasElement, width: number, height: number, pixelRatio: number,
  camera: PerspectiveCamera, geometry: BufferGeometry, framing: ReturnType<typeof getFraming>,
  config: DnaConfig,
) {
  const context = canvas.getContext('2d');
  if (!context) return;
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  context.scale(pixelRatio, pixelRatio);

  const { particles, composition } = config;
  const distance = composition.designProjection.distance;
  const position = geometry.attributes.position;
  const appearance = geometry.attributes.aAppearance;
  const point = new Vector3();
  const view = new Vector3();
  const color = new Color();
  const palette = particles.palette.map((value) => new Color(value).convertLinearToSRGB());
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    view.copy(point).applyMatrix4(camera.matrixWorldInverse);
    if (view.z > -camera.near || view.z < -camera.far) continue;
    point.project(camera);
    const x = (0.5 + point.x * framing.clipX / 2) * width + framing.shiftX;
    const y = (0.5 - point.y * framing.clipY / 2) * height + framing.shiftY;
    const depth = Math.min(1, Math.max(-1, (distance + view.z) / particles.depthRange));
    const perspective = 1 + (distance / -view.z - 1) * particles.depthSize;
    const radius = appearance.getX(i) * perspective * framing.scale / 2;
    if (x < -radius || x > width + radius || y < -radius || y > height + radius) continue;

    const tint = appearance.getW(i) * (palette.length - 1);
    const low = Math.min(Math.floor(tint), palette.length - 2);
    color.copy(palette[low]).lerp(palette[low + 1], tint - low)
      .multiplyScalar(appearance.getZ(i) * (1 + depth * particles.depthBrightness));
    context.fillStyle = `rgb(${color.r * 255}, ${color.g * 255}, ${color.b * 255})`;
    context.globalAlpha = Math.min(1, appearance.getY(i) * (1 + depth * particles.depthOpacity));
    context.beginPath();
    context.arc(x, y, radius, 0, 2 * Math.PI);
    context.fill();
  }
}
