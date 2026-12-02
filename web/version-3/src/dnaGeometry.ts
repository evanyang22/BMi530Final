import {
  BufferGeometry, CatmullRomCurve3, Float32BufferAttribute, MathUtils,
  PerspectiveCamera, Vector3,
} from 'three';
import type { DnaConfig } from './dnaConfig';

const { clamp, degToRad, lerp } = MathUtils;
const turn = 2 * Math.PI;

function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function createCamera({ reference: [width, height], camera }: DnaConfig['composition']) {
  const view = new PerspectiveCamera(camera.fov, width / height, camera.near, camera.far);
  view.position.set(...camera.position);
  view.lookAt(...camera.target);
  view.updateMatrixWorld();
  return view;
}

export function getFraming(width: number, height: number, config: DnaConfig['composition']) {
  const [referenceWidth, referenceHeight] = config.reference;
  const [anchorX, anchorY] = config.anchor;
  const widthScale = width / referenceWidth;
  const heightScale = height / referenceHeight;
  const scale = config.sceneScale * (
    config.scaling === 'width' ? widthScale :
    config.scaling === 'height' ? heightScale : Math.max(widthScale, heightScale)
  );
  // Apply the same pixel scale on both axes around the authored crop anchor.
  return {
    scale,
    shiftX: (anchorX - referenceWidth / 2) * (widthScale - scale),
    shiftY: (anchorY - referenceHeight / 2) * (heightScale - scale),
    clipX: scale / widthScale,
    clipY: scale / heightScale,
  };
}

export function createDnaGeometry(config: DnaConfig, camera: PerspectiveCamera) {
  const { composition, geometry, particles, animation } = config;
  const random = seededRandom(particles.seed);
  const vary = ([low, high]: readonly [number, number]) => lerp(low, high, random());
  const [width, height] = composition.reference;
  const { distance, fov } = composition.designProjection;
  const focalLength = height / (2 * Math.tan(degToRad(fov / 2)));

  function fromDesign(x: number, y: number, z: number) {
    const depthScale = (distance - z) / focalLength;
    return new Vector3((x - width / 2) * depthScale, (height / 2 - y) * depthScale, z);
  }

  const strandCurves = geometry.strands.map((knots) =>
    new CatmullRomCurve3(knots.map(([x, y, z]) => fromDesign(x, y, z))));
  const light = new Vector3(...geometry.lightDirection).normalize();
  const viewDepth = camera.matrixWorldInverse.elements;
  const positions = new Float32Array(particles.count * 3);
  const appearance = new Float32Array(particles.count * 4);
  const motion = new Float32Array(particles.count * 2);
  const depths = new Float32Array(particles.count);
  const totalWeight = particles.sizes.reduce((sum, band) => sum + band.weight, 0);
  let index = 0;

  function particleSize() {
    let choice = random() * totalWeight;
    for (const band of particles.sizes) {
      choice -= band.weight;
      if (choice <= 0) return vary(band.range);
    }
    return particles.sizes[particles.sizes.length - 1].range[1];
  }

  function sampleTube(
    curve: CatmullRomCurve3, count: number, getRadius: (t: number) => number,
    opacity: number, phase: number, getDensity = (_t: number) => 1, maxDensity = 1,
  ) {
    const length = curve.getLength();
    const point = new Vector3(), tangent = new Vector3();
    const normal = new Vector3(), binormal = new Vector3(), radial = new Vector3();
    const axis = new Vector3(0, 0, 1);
    for (let i = 0; i < count; i++) {
      let u: number;
      let t: number;
      let wave: number;
      // Rejection sampling changes the density along the spline without changing the count.
      do {
        u = random();
        t = curve.getUtoTmapping(u, u * length);
        const angle = u * length / geometry.densityWavelength * turn + phase;
        wave = 0.57 * Math.sin(angle) + 0.43 * Math.sin(angle * 1.73 + phase);
      } while (
        random() * maxDensity * (1 + geometry.densityVariation) >
        getDensity(t) * (1 + wave * geometry.densityVariation)
      );

      curve.getPoint(t, point);
      curve.getTangent(t, tangent);
      normal.crossVectors(tangent, axis).normalize();
      binormal.crossVectors(tangent, normal).normalize();

      const angle = random() * turn;
      const radiusStart = random() < geometry.surfaceFraction ? geometry.surfaceStart : 0;
      const radius = Math.sqrt(lerp(radiusStart ** 2, 1, random()));
      const outerVariation = 1 + geometry.radiusVariation * (
        0.55 * Math.sin(angle * 3 + u * 21 + phase) + 0.45 * wave
      );
      const thickness = getRadius(t) * (distance - point.z) / focalLength * radius * outerVariation;

      radial.copy(normal).multiplyScalar(Math.cos(angle))
        .addScaledVector(binormal, Math.sin(angle) * geometry.sectionDepth);
      const lit = clamp(0.5 + 0.5 * radial.dot(light), 0, 1);
      point.addScaledVector(radial, thickness);
      const tint = clamp(
        lerp(random(), lit, particles.lightMix) + (random() - 0.5) * 0.30
          + clamp(point.z / particles.depthRange, -1, 1) * particles.depthTint,
        0, 1,
      );
      point.toArray(positions, index * 3);
      depths[index] = viewDepth[2] * point.x + viewDepth[6] * point.y + viewDepth[10] * point.z;
      appearance.set([
        particleSize(), vary(particles.opacity) * opacity,
        vary(particles.brightness) * lerp(0.88, 1.16, lit), tint,
      ], index * 4);
      motion.set([random() * turn, vary(animation.frequency)], index * 2);
      index++;
    }
  }

  function atDesignY(curve: CatmullRomCurve3, y: number) {
    const point = new Vector3();
    let low = 0, high = 1;
    for (let step = 0; step < 20; step++) {
      const t = (low + high) / 2;
      curve.getPoint(t, point);
      if (height / 2 - point.y * focalLength / (distance - point.z) < y) low = t;
      else high = t;
    }
    return curve.getPoint((low + high) / 2, point);
  }

  const pairs = geometry.basePairs.map(({ firstY, secondY, middle }) =>
    new CatmullRomCurve3([
      atDesignY(strandCurves[0], firstY),
      fromDesign(...middle),
      atDesignY(strandCurves[1], secondY),
    ]));
  const pairCount = Math.round(particles.count * particles.basePairFraction);
  let remaining = particles.count - pairCount;
  strandCurves.forEach((curve, i) => {
    const knots = geometry.strands[i];
    const count = Math.round(remaining / (strandCurves.length - i));
    function interpolate(t: number, property: 3 | 4) {
      const segment = t * (knots.length - 1);
      const first = Math.min(Math.floor(segment), knots.length - 2);
      return lerp(knots[first][property] ?? 1, knots[first + 1][property] ?? 1, segment - first);
    }
    sampleTube(curve, count, (t) => interpolate(t, 3), 1, i * 1.9,
      (t) => interpolate(t, 4), Math.max(...knots.map((knot) => knot[4] ?? 1)));
    remaining -= count;
  });

  const pairWeights = pairs.map((curve, i) => curve.getLength() * (geometry.basePairs[i].density ?? 1));
  const totalPairWeight = pairWeights.reduce((sum, weight) => sum + weight, 0);
  let usedWeight = 0;
  pairs.forEach((curve, i) => {
    const priorCount = Math.round(pairCount * usedWeight / totalPairWeight);
    usedWeight += pairWeights[i];
    const count = Math.round(pairCount * usedWeight / totalPairWeight) - priorCount;
    const { radius, opacity } = geometry.basePairs[i];
    sampleTube(curve, count, (t) => radius * (0.88 + 0.12 * Math.sin(Math.PI * t)), opacity, i * 2.1);
  });

  // A fixed camera lets translucent particles be sorted once, back to front.
  const order = Uint32Array.from(depths.keys()).sort((first, second) => depths[first] - depths[second]);
  function ordered(values: Float32Array, stride: number) {
    const sorted = new Float32Array(values.length);
    order.forEach((source, target) => {
      sorted.set(values.subarray(source * stride, (source + 1) * stride), target * stride);
    });
    return new Float32BufferAttribute(sorted, stride);
  }

  return new BufferGeometry()
    .setAttribute('position', ordered(positions, 3))
    .setAttribute('aAppearance', ordered(appearance, 4))
    .setAttribute('aMotion', ordered(motion, 2));
}
