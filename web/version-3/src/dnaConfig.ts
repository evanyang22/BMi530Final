type Range = readonly [number, number];
type XYZ = readonly [number, number, number];

/** Design pixels from the top left, depth toward the viewer, and radius in design pixels. */
type StrandKnot = readonly [x: number, y: number, depth: number, radius: number, density?: number];

interface BasePair {
  firstY: number;
  secondY: number;
  middle: XYZ;
  radius: number;
  opacity: number;
  density?: number;
}

const crossover = [828, 319] as const;

export const dnaConfig = {
  composition: {
    reference: [1488, 1024] as Range,
    anchor: [744, crossover[1]] as Range,
    scaling: 'cover' as 'cover' | 'height' | 'width',
    sceneScale: 1,
    // This projection defines the geometry's design-pixel coordinate system.
    designProjection: { distance: 1200, fov: 46 },
    camera: {
      position: [0, 0, 1200] as XYZ,
      target: [0, 0, 0] as XYZ,
      fov: 46,
      near: 5,
      far: 3000,
    },
  },
  geometry: {
    strands: [
      [
        [490, -400, -210, 63], [508, -175, -179, 57], [573, 0, -129, 62],
        [613, 112, -100, 59], [698, 219, -147, 57], [...crossover, -125, 66],
        [956, 391, -30, 51], [1117, 445, 88, 55], [1271, 501, 135, 54],
        [1380, 564, 106, 64], [1458, 655, 52, 73], [1478, 769, -29, 74],
        [1469, 883, -85, 65], [1497, 1015, -122, 58], [1570, 1172, -170, 61],
        [1730, 1390, -205, 64],
      ],
      [
        [1000, -385, 102, 73, 0.62], [915, -195, 151, 68, 0.82], [833, 0, 165, 64, 1.62],
        [823, 126, 149, 58, 1.64], [829, 246, 138, 63, 1.34], [...crossover, 119, 61, 1.26],
        [813, 402, 93, 62, 1.11], [823, 508, 53, 64], [851, 604, 14, 69],
        [894, 708, -25, 67], [949, 812, -59, 69], [1020, 929, -116, 59],
        [1104, 1030, -141, 65], [1230, 1148, -159, 66, 0.73], [1430, 1360, -183, 71, 0.65],
      ],
    ] as readonly (readonly StrandKnot[])[],
    basePairs: [
      { firstY: 144, secondY: -109, middle: [687, 40, -92], radius: 25, opacity: 0.59 },
      { firstY: 489, secondY: 593, middle: [1040, 556, 34], radius: 29, opacity: 1.05, density: 1.34 },
      { firstY: 609, secondY: 810, middle: [1165, 712, -57], radius: 25, opacity: 0.90 },
      { firstY: 714, secondY: 1048, middle: [1300, 906, -167], radius: 29, opacity: 0.74 },
    ] as readonly BasePair[],
    sectionDepth: 0.81,
    surfaceFraction: 0.18,
    surfaceStart: 0.69,
    radiusVariation: 0.20,
    densityVariation: 0.34,
    densityWavelength: 115,
    lightDirection: [0.24, 0.61, 0.76] as XYZ,
  },
  particles: {
    count: 28000,
    seed: 53004,
    basePairFraction: 0.18,
    sizes: [
      { range: [1.05, 2.15] as Range, weight: 0.42 },
      { range: [2.45, 4.55] as Range, weight: 0.48 },
      { range: [4.75, 6.55] as Range, weight: 0.10 },
    ],
    palette: ['#155d8a', '#63b8e9', '#a6d9fb', '#deecf5'],
    opacity: [0.51, 1.12] as Range,
    brightness: [0.91, 1.12] as Range,
    lightMix: 0.62,
    depthTint: 0.15,
    depthSize: 0.82,
    depthOpacity: 0.30,
    depthBrightness: 0.18,
    depthRange: 470,
    softness: 0.48,
    minimumDeviceSize: 1,
  },
  animation: {
    pulse: 0.35,
    frequency: [0.65, 2.0] as Range,
    sizePulse: 0.045,
    regionalNoise: 0.065,
    regionalScale: 0.018,
    microMotion: 0.5,
  },
  interaction: {
    radius: 100,
    maxScale: 1.85,
    brightness: 0.16,
    recovery: 0.42,
    pointerDamping: 0.035,
    historySamples: 10,
  },
  background: {
    colors: ['#4d648d', '#04245c', 'rgb(2, 18, 63)'] as const,
    middleStop: 0.53,
    lowerTint: 0.006,
    grainIntensity: 0.028,
    grainScale: 0.90,
  },
  rendering: {
    maxPixelRatio: 1.5,
    idleFramesPerSecond: 15,
    interactiveFramesPerSecond: 30,
  },
};

export type DnaConfig = typeof dnaConfig;
