uniform vec3 uPalette[PALETTE_SIZE];
uniform float uSoftness;
uniform float uPointerBrightness;

varying vec4 vParticle;

void main() {
  float radius = length(gl_PointCoord * 2.0 - 1.0);
  float paletteIndex = vParticle.z * float(PALETTE_SIZE - 1);
  int low = min(int(paletteIndex), PALETTE_SIZE - 2);
  vec3 tint = mix(uPalette[low], uPalette[low + 1], paletteIndex - float(low));
  float edge = 1.0 - smoothstep(1.0 - uSoftness, 1.0, radius);
  vec3 color = tint * vParticle.y * (1.0 + vParticle.w * uPointerBrightness);
  color /= max(1.0, max(max(color.r, color.g), color.b));
  gl_FragColor = vec4(color, clamp(vParticle.x * edge, 0.0, 1.0));
}
