attribute vec4 aAppearance; // diameter, opacity, brightness, palette position
attribute vec2 aMotion;     // phase and angular frequency

uniform float uTime;
uniform vec2 uViewport;
uniform vec4 uFraming;      // clip scale and offset
uniform float uSceneScale;
uniform float uPixelRatio;
uniform float uMinimumDeviceSize;
uniform float uDesignDistance;
uniform float uDepthRange;
uniform vec3 uDepth;
uniform vec4 uAnimation;    // pulse, size pulse, regional noise, micro-motion
uniform float uRegionalScale;
uniform vec3 uInteraction;  // radius, added scale, recovery time
uniform vec3 uPointer;      // CSS-pixel coordinate and strength
uniform vec4 uHistory[HISTORY_SAMPLES];

varying vec4 vParticle;     // opacity, brightness, palette position, pointer influence

float influenceAt(vec2 pixel, vec2 pointer) {
  return 1.0 - smoothstep(0.0, uInteraction.x, distance(pixel, pointer));
}

void main() {
  float angle = aMotion.x + uTime * aMotion.y;
  float pulse = sin(angle) * 0.68 + sin(angle * 1.71 + aMotion.x) * 0.32;
  vec2 drift = vec2(sin(angle), cos(angle * 0.83 + aMotion.x)) * uAnimation.w;
  vec4 view = modelViewMatrix * vec4(position + vec3(drift, 0.0), 1.0);
  vec4 clip = projectionMatrix * view;
  clip.xy = clip.xy * uFraming.xy + uFraming.zw * clip.w;
  gl_Position = clip;

  vec2 pixel = (clip.xy / clip.w * vec2(0.5, -0.5) + 0.5) * uViewport;
  float influence = influenceAt(pixel, uPointer.xy) * uPointer.z;
  for (int i = 0; i < HISTORY_SAMPLES; i++) {
    vec4 samplePosition = uHistory[i];
    float age = uTime - samplePosition.z;
    if (samplePosition.w > 0.0 && age < uInteraction.z) {
      float remaining = 1.0 - smoothstep(0.0, uInteraction.z, age);
      influence = max(influence, influenceAt(pixel, samplePosition.xy) * remaining * samplePosition.w);
    }
  }

  float depth = clamp((uDesignDistance + view.z) / uDepthRange, -1.0, 1.0);
  float perspective = mix(1.0, uDesignDistance / -view.z, uDepth.x);
  float size = aAppearance.x * perspective * uSceneScale * uPixelRatio
    * (1.0 + pulse * uAnimation.y) * (1.0 + influence * uInteraction.y);
  gl_PointSize = max(uMinimumDeviceSize, size);

  vec3 local = position * uRegionalScale;
  float regional = sin(local.x + local.z * 0.7 + uTime * 0.61)
    * sin(local.y - local.z * 0.42 - uTime * 0.43);
  float fluctuation = 1.0 + pulse * uAnimation.x + regional * uAnimation.z;
  float coverage = min(1.0, size / uMinimumDeviceSize);
  vParticle = vec4(
    aAppearance.y * (1.0 + depth * uDepth.y) * fluctuation * coverage * coverage,
    aAppearance.z * (1.0 + depth * uDepth.z) * fluctuation,
    aAppearance.w,
    influence
  );
}
