uniform vec2 uBufferSize;
uniform float uPixelRatio;
uniform vec3 uLeft;
uniform vec3 uMiddle;
uniform vec3 uRight;
uniform float uMiddleStop;
uniform float uLowerTint;
uniform float uGrainIntensity;
uniform float uGrainScale;

vec3 grain(vec2 cell) {
  vec3 p = fract(vec3(cell.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yzz) * p.zyx) - 0.5;
}

void main() {
  vec2 uv = gl_FragCoord.xy / uBufferSize;
  vec3 color = uv.x < uMiddleStop
    ? mix(uLeft, uMiddle, uv.x / uMiddleStop)
    : mix(uMiddle, uRight, (uv.x - uMiddleStop) / (1.0 - uMiddleStop));
  color += (0.5 - uv.y) * uLowerTint * vec3(0.48, 0.72, 1.0);

  // Static, pixel-scale noise with a weaker second layer to soften the texture.
  vec2 pixel = gl_FragCoord.xy / (uPixelRatio * uGrainScale);
  vec3 texture = grain(floor(pixel)) + 0.50 * grain(floor(pixel * 0.58) + 19.0);
  color += texture * uGrainIntensity * vec3(1.0, 0.85, 0.72);
  gl_FragColor = vec4(color, 1.0);
}
