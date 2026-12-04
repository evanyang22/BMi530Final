import {
  BufferGeometry, Color, Float32BufferAttribute, Mesh, Points, Scene, ShaderMaterial,
  Vector2, Vector3, Vector4, WebGLRenderer,
} from 'three';
import type { DnaConfig } from './dnaConfig';
import { createCamera, createDnaGeometry, getFraming } from './dnaGeometry';
import { drawStaticDna } from './drawStaticDna';
import grainVertex from './shaders/grain.vert?raw';
import grainFragment from './shaders/grain.frag?raw';
import particleVertex from './shaders/particles.vert?raw';
import particleFragment from './shaders/particles.frag?raw';

const displayColor = (hex: string) => new Color(hex).convertLinearToSRGB();

function createRenderer(canvas: HTMLCanvasElement) {
  try {
    const context = canvas.getContext('webgl2', { alpha: false, antialias: false });
    return context ? new WebGLRenderer({ canvas, context }) : null;
  } catch {
    return null;
  }
}

export function mountDnaScene(
  surface: HTMLElement, canvas: HTMLCanvasElement, fallback: HTMLCanvasElement, config: DnaConfig,
) {
  const { composition, particles, animation, interaction, background, rendering } = config;
  const renderer = createRenderer(canvas);
  const scene = new Scene();
  const camera = createCamera(composition);
  const geometry = createDnaGeometry(config, camera);
  const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');

  const target = new Vector2();
  const pointer = new Vector3();
  const history = Array.from({ length: interaction.historySamples }, () => new Vector4());
  const uniforms = {
    uTime: { value: 0 },
    uViewport: { value: new Vector2() },
    uFraming: { value: new Vector4() },
    uSceneScale: { value: 1 },
    uPixelRatio: { value: 1 },
    uMinimumDeviceSize: { value: particles.minimumDeviceSize },
    uDesignDistance: { value: composition.designProjection.distance },
    uDepthRange: { value: particles.depthRange },
    uDepth: { value: new Vector3(particles.depthSize, particles.depthOpacity, particles.depthBrightness) },
    uAnimation: { value: new Vector4(animation.pulse, animation.sizePulse, animation.regionalNoise, animation.microMotion) },
    uRegionalScale: { value: animation.regionalScale },
    uInteraction: { value: new Vector3(interaction.radius, interaction.maxScale - 1, interaction.recovery) },
    uPointer: { value: pointer },
    uHistory: { value: history },
    uPalette: { value: particles.palette.map(displayColor) },
    uSoftness: { value: particles.softness },
    uPointerBrightness: { value: interaction.brightness },
  };
  const pointMaterial = new ShaderMaterial({
    uniforms,
    defines: { HISTORY_SAMPLES: history.length, PALETTE_SIZE: particles.palette.length },
    vertexShader: particleVertex,
    fragmentShader: particleFragment,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const cloud = new Points(geometry, pointMaterial);
  cloud.frustumCulled = false;

  const screen = new BufferGeometry().setAttribute('position',
    new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const [uLeft, uMiddle, uRight] = background.colors.map(displayColor);
  const bufferSize = new Vector2();
  const groundMaterial = new ShaderMaterial({
    uniforms: {
      uBufferSize: { value: bufferSize },
      uPixelRatio: uniforms.uPixelRatio,
      uLeft: { value: uLeft },
      uMiddle: { value: uMiddle },
      uRight: { value: uRight },
      uMiddleStop: { value: background.middleStop },
      uLowerTint: { value: background.lowerTint },
      uGrainIntensity: { value: background.grainIntensity },
      uGrainScale: { value: background.grainScale },
    },
    vertexShader: grainVertex,
    fragmentShader: grainFragment,
    depthTest: false,
    depthWrite: false,
  });
  const ground = new Mesh(screen, groundMaterial);
  ground.frustumCulled = false;
  scene.add(ground, cloud);

  let frame = 0;
  let lastFrame: number | undefined;
  let nextRenderAt = 0;
  let frameInterval = 0;
  let interactiveUntil = 0;
  let lastSample = -Infinity;
  let nextSample = 0;
  let pointerInside = false;
  let contextLost = false;
  let needsResize = true;

  function schedule() {
    if (!frame && !document.hidden) frame = requestAnimationFrame(draw);
  }

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    lastFrame = undefined;
    nextRenderAt = 0;
    frameInterval = 0;
  }

  function resetPointer() {
    pointerInside = false;
    pointer.z = 0;
    interactiveUntil = 0;
    lastSample = -Infinity;
    nextSample = 0;
    for (const sample of history) sample.w = 0;
  }

  function resize() {
    needsResize = true;
    resetPointer();
    schedule();
  }

  function draw(now: number) {
    frame = 0;
    const redraw = needsResize;
    if (redraw) {
      const { width, height } = surface.getBoundingClientRect();
      if (!width || !height) return;
      const pixelRatio = Math.min(window.devicePixelRatio || 1, rendering.maxPixelRatio);
      const framing = getFraming(width, height, composition);
      if (renderer && !contextLost) {
        renderer.setPixelRatio(pixelRatio);
        renderer.setSize(width, height, false);
        renderer.getDrawingBufferSize(bufferSize);
        uniforms.uViewport.value.set(width, height);
        uniforms.uFraming.value.set(
          framing.clipX, framing.clipY, 2 * framing.shiftX / width, -2 * framing.shiftY / height,
        );
        uniforms.uSceneScale.value = framing.scale;
        uniforms.uPixelRatio.value = pixelRatio;
      } else {
        drawStaticDna(fallback, width, height, pixelRatio, camera, geometry, framing, config);
      }
      needsResize = false;
    }
    if (!renderer || contextLost) return;

    if (!motionPreference.matches) {
      schedule();
      const rate = now < interactiveUntil ? rendering.interactiveFramesPerSecond : rendering.idleFramesPerSecond;
      const interval = 1000 / rate;
      if (redraw || lastFrame === undefined) nextRenderAt = now;
      else if (frameInterval !== interval) nextRenderAt = lastFrame + interval;
      frameInterval = interval;
      // Keep a steady deadline across display refresh rates and skip missed frames.
      if (now + .75 < nextRenderAt) return;
      nextRenderAt += interval * Math.max(1, Math.floor((now - nextRenderAt) / interval) + 1);

      const delta = lastFrame === undefined ? 0 : Math.max(0, (now - lastFrame) / 1000);
      lastFrame = now;
      const time = uniforms.uTime.value += delta;
      if (pointerInside) {
        const mix = 1 - Math.exp(-delta / interaction.pointerDamping);
        pointer.x += (target.x - pointer.x) * mix;
        pointer.y += (target.y - pointer.y) * mix;
        pointer.z += (1 - pointer.z) * mix;
        if (time - lastSample >= interaction.recovery / (history.length - 1)) {
          history[nextSample].set(pointer.x, pointer.y, time, pointer.z);
          nextSample = (nextSample + 1) % history.length;
          lastSample = time;
        }
      }
    }
    renderer.render(scene, camera);
  }

  function leavePointer() {
    if (pointerInside && pointer.z > 0) {
      history[nextSample].set(pointer.x, pointer.y, uniforms.uTime.value, pointer.z);
      nextSample = (nextSample + 1) % history.length;
      interactiveUntil = performance.now() + interaction.recovery * 1000;
    }
    pointerInside = false;
    pointer.z = 0;
  }

  function movePointer(event: PointerEvent) {
    if (motionPreference.matches || !renderer || contextLost || event.pointerType === 'touch') return;
    const rect = surface.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (x < 0 || y < 0 || x > rect.width || y > rect.height) {
      leavePointer();
      return;
    }
    if (!pointerInside) pointer.set(x, y, 0);
    target.set(x, y);
    pointerInside = true;
    interactiveUntil = performance.now() + interaction.recovery * 1000;
  }

  function setMotion() {
    stop();
    resetPointer();
    schedule();
  }

  function visibilityChanged() {
    if (document.hidden) {
      stop();
      resetPointer();
    } else {
      resize();
    }
  }

  function lost(event: Event) {
    event.preventDefault();
    contextLost = true;
    canvas.hidden = true;
    fallback.hidden = false;
    stop();
    resize();
  }

  function restored() {
    contextLost = false;
    canvas.hidden = false;
    fallback.hidden = true;
    resize();
  }

  canvas.hidden = !renderer;
  fallback.hidden = Boolean(renderer);
  const observer = new ResizeObserver(resize);
  observer.observe(surface);
  const listeners = new AbortController();
  const { signal } = listeners;
  window.addEventListener('resize', resize, { signal });
  window.addEventListener('pointermove', movePointer, { signal, capture: true, passive: true });
  window.addEventListener('blur', leavePointer, { signal });
  document.documentElement.addEventListener('pointerleave', leavePointer, { signal });
  document.addEventListener('visibilitychange', visibilityChanged, { signal });
  motionPreference.addEventListener('change', setMotion, { signal });
  canvas.addEventListener('webglcontextlost', lost, { signal });
  canvas.addEventListener('webglcontextrestored', restored, { signal });
  schedule();

  return () => {
    stop();
    observer.disconnect();
    listeners.abort();
    pointMaterial.dispose();
    groundMaterial.dispose();
    geometry.dispose();
    screen.dispose();
    renderer?.dispose();
  };
}
