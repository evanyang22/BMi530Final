import{n as e,r as t,t as n}from"./react-BIxOsDfZ.js";import{t as r}from"./three-webgl-BdTA0XaB.js";import{F as i,Gt as a,K as o,Kt as s,R as c,S as l,Y as u,a as d,cn as f,l as p,on as m,s as h,sn as g}from"./three-core-Cg72nue3.js";(function(){let e=document.createElement(`link`).relList;if(e&&e.supports&&e.supports(`modulepreload`))return;for(let e of document.querySelectorAll(`link[rel="modulepreload"]`))n(e);new MutationObserver(e=>{for(let t of e)if(t.type===`childList`)for(let e of t.addedNodes)e.tagName===`LINK`&&e.rel===`modulepreload`&&n(e)}).observe(document,{childList:!0,subtree:!0});function t(e){let t={};return e.integrity&&(t.integrity=e.integrity),e.referrerPolicy&&(t.referrerPolicy=e.referrerPolicy),t.credentials=e.crossOrigin===`use-credentials`?`include`:e.crossOrigin===`anonymous`?`omit`:`same-origin`,t}function n(e){if(e.ep)return;e.ep=!0;let n=t(e);fetch(e.href,n)}})();var _=t(),v=e(),y=[828,319],b={composition:{reference:[1488,1024],anchor:[744,y[1]],scaling:`cover`,sceneScale:1,designProjection:{distance:1200,fov:46},camera:{position:[0,0,1200],target:[0,0,0],fov:46,near:5,far:3e3}},geometry:{strands:[[[490,-400,-210,63],[508,-175,-179,57],[573,0,-129,62],[613,112,-100,59],[698,219,-147,57],[...y,-125,66],[956,391,-30,51],[1117,445,88,55],[1271,501,135,54],[1380,564,106,64],[1458,655,52,73],[1478,769,-29,74],[1469,883,-85,65],[1497,1015,-122,58],[1570,1172,-170,61],[1730,1390,-205,64]],[[1e3,-385,102,73,.62],[915,-195,151,68,.82],[833,0,165,64,1.62],[823,126,149,58,1.64],[829,246,138,63,1.34],[...y,119,61,1.26],[813,402,93,62,1.11],[823,508,53,64],[851,604,14,69],[894,708,-25,67],[949,812,-59,69],[1020,929,-116,59],[1104,1030,-141,65],[1230,1148,-159,66,.73],[1430,1360,-183,71,.65]]],basePairs:[{firstY:144,secondY:-109,middle:[687,40,-92],radius:25,opacity:.59},{firstY:489,secondY:593,middle:[1040,556,34],radius:29,opacity:1.05,density:1.34},{firstY:609,secondY:810,middle:[1165,712,-57],radius:25,opacity:.9},{firstY:714,secondY:1048,middle:[1300,906,-167],radius:29,opacity:.74}],sectionDepth:.81,surfaceFraction:.18,surfaceStart:.69,radiusVariation:.2,densityVariation:.34,densityWavelength:115,lightDirection:[.24,.61,.76]},particles:{count:3e4,seed:53004,basePairFraction:.18,sizes:[{range:[1.05,2.15],weight:.42},{range:[2.45,4.55],weight:.48},{range:[4.75,6.55],weight:.1}],palette:[`#2183BF`,`#2795d2`,`#63b8e9`,`#a6d9fb`,`#d9effc`],opacity:[.51,1.12],brightness:[.91,1.12],lightMix:.62,depthTint:.15,depthSize:.82,depthOpacity:.3,depthBrightness:.18,depthRange:470,softness:.48,minimumDeviceSize:1},animation:{pulse:.35,frequency:[.65,2],sizePulse:.045,regionalNoise:.065,regionalScale:.018,microMotion:.5},interaction:{radius:100,maxScale:1.85,brightness:.16,recovery:.42,pointerDamping:.035,historySamples:10},background:{colors:[`#293e61`,`#04245c`,`rgb(2, 18, 63)`],middleStop:.53,lowerTint:.006,grainIntensity:.028,grainScale:.9},rendering:{maxPixelRatio:2}},{clamp:x,degToRad:S,lerp:C}=i,w=2*Math.PI;function T(e){let t=e>>>0;return()=>(t=Math.imul(1664525,t)+0x3c6ef35f>>>0,t/4294967296)}function E({reference:[e,t],camera:n}){let r=new o(n.fov,e/t,n.near,n.far);return r.position.set(...n.position),r.lookAt(...n.target),r.updateMatrixWorld(),r}function D(e,t,n){let[r,i]=n.reference,[a,o]=n.anchor,s=e/r,c=t/i,l=n.sceneScale*(n.scaling===`width`?s:n.scaling===`height`?c:Math.max(s,c));return{scale:l,shiftX:(a-r/2)*(s-l),shiftY:(o-i/2)*(c-l),clipX:l/s,clipY:l/c}}function O(e,t){let{composition:n,geometry:r,particles:i,animation:a}=e,o=T(i.seed),s=([e,t])=>C(e,t,o()),[c,u]=n.reference,{distance:f,fov:p}=n.designProjection,m=u/(2*Math.tan(S(p/2)));function _(e,t,n){let r=(f-n)/m;return new g((e-c/2)*r,(u/2-t)*r,n)}let v=r.strands.map(e=>new h(e.map(([e,t,n])=>_(e,t,n)))),y=new g(...r.lightDirection).normalize(),b=t.matrixWorldInverse.elements,E=new Float32Array(i.count*3),D=new Float32Array(i.count*4),O=new Float32Array(i.count*2),k=new Float32Array(i.count),A=i.sizes.reduce((e,t)=>e+t.weight,0),j=0;function ee(){let e=o()*A;for(let t of i.sizes)if(e-=t.weight,e<=0)return s(t.range);return i.sizes[i.sizes.length-1].range[1]}function M(e,t,n,c,l,u=e=>1,d=1){let p=e.getLength(),h=new g,_=new g,v=new g,S=new g,T=new g,A=new g(0,0,1);for(let g=0;g<t;g++){let t,g,M;do{t=o(),g=e.getUtoTmapping(t,t*p);let n=t*p/r.densityWavelength*w+l;M=.57*Math.sin(n)+.43*Math.sin(n*1.73+l)}while(o()*d*(1+r.densityVariation)>u(g)*(1+M*r.densityVariation));e.getPoint(g,h),e.getTangent(g,_),v.crossVectors(_,A).normalize(),S.crossVectors(_,v).normalize();let N=o()*w,P=o()<r.surfaceFraction?r.surfaceStart:0,F=Math.sqrt(C(P**2,1,o())),I=1+r.radiusVariation*(.55*Math.sin(N*3+t*21+l)+.45*M),L=n(g)*(f-h.z)/m*F*I;T.copy(v).multiplyScalar(Math.cos(N)).addScaledVector(S,Math.sin(N)*r.sectionDepth);let R=x(.5+.5*T.dot(y),0,1);h.addScaledVector(T,L);let z=x(C(o(),R,i.lightMix)+(o()-.5)*.3+x(h.z/i.depthRange,-1,1)*i.depthTint,0,1);h.toArray(E,j*3),k[j]=b[2]*h.x+b[6]*h.y+b[10]*h.z,D.set([ee(),s(i.opacity)*c,s(i.brightness)*C(.88,1.16,R),z],j*4),O.set([o()*w,s(a.frequency)],j*2),j++}}function N(e,t){let n=new g,r=0,i=1;for(let a=0;a<20;a++){let a=(r+i)/2;e.getPoint(a,n),u/2-n.y*m/(f-n.z)<t?r=a:i=a}return e.getPoint((r+i)/2,n)}let P=r.basePairs.map(({firstY:e,secondY:t,middle:n})=>new h([N(v[0],e),_(...n),N(v[1],t)])),F=Math.round(i.count*i.basePairFraction),I=i.count-F;v.forEach((e,t)=>{let n=r.strands[t],i=Math.round(I/(v.length-t));function a(e,t){let r=e*(n.length-1),i=Math.min(Math.floor(r),n.length-2);return C(n[i][t]??1,n[i+1][t]??1,r-i)}M(e,i,e=>a(e,3),1,t*1.9,e=>a(e,4),Math.max(...n.map(e=>e[4]??1))),I-=i});let L=P.map((e,t)=>e.getLength()*(r.basePairs[t].density??1)),R=L.reduce((e,t)=>e+t,0),z=0;P.forEach((e,t)=>{let n=Math.round(F*z/R);z+=L[t];let i=Math.round(F*z/R)-n,{radius:a,opacity:o}=r.basePairs[t];M(e,i,e=>a*(.88+.12*Math.sin(Math.PI*e)),o,t*2.1)});let te=Uint32Array.from(k.keys()).sort((e,t)=>k[e]-k[t]);function B(e,t){let n=new Float32Array(e.length);return te.forEach((r,i)=>{n.set(e.subarray(r*t,(r+1)*t),i*t)}),new l(n,t)}return new d().setAttribute(`position`,B(E,3)).setAttribute(`aAppearance`,B(D,4)).setAttribute(`aMotion`,B(O,2))}function k(e,t,n,r,i,a,o,s){let c=e.getContext(`2d`);if(!c)return;e.width=Math.round(t*r),e.height=Math.round(n*r),c.scale(r,r);let{particles:l,composition:u}=s,d=u.designProjection.distance,f=a.attributes.position,m=a.attributes.aAppearance,h=new g,_=new g,v=new p,y=l.palette.map(e=>new p(e).convertLinearToSRGB());for(let e=0;e<f.count;e++){if(h.fromBufferAttribute(f,e),_.copy(h).applyMatrix4(i.matrixWorldInverse),_.z>-i.near||_.z<-i.far)continue;h.project(i);let r=(.5+h.x*o.clipX/2)*t+o.shiftX,a=(.5-h.y*o.clipY/2)*n+o.shiftY,s=Math.min(1,Math.max(-1,(d+_.z)/l.depthRange)),u=1+(d/-_.z-1)*l.depthSize,p=m.getX(e)*u*o.scale/2;if(r<-p||r>t+p||a<-p||a>n+p)continue;let g=m.getW(e)*(y.length-1),b=Math.min(Math.floor(g),y.length-2);v.copy(y[b]).lerp(y[b+1],g-b).multiplyScalar(m.getZ(e)*(1+s*l.depthBrightness)),c.fillStyle=`rgb(${v.r*255}, ${v.g*255}, ${v.b*255})`,c.globalAlpha=Math.min(1,m.getY(e)*(1+s*l.depthOpacity)),c.beginPath(),c.arc(r,a,p,0,2*Math.PI),c.fill()}}var A=`void main() {
  gl_Position = vec4(position, 1.0);
}
`,j=`uniform vec2 uBufferSize;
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
`,ee=`attribute vec4 aAppearance; // diameter, opacity, brightness, palette position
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
`,M=`uniform vec3 uPalette[PALETTE_SIZE];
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
`,N=e=>new p(e).convertLinearToSRGB();function P(e){try{let t=e.getContext(`webgl2`,{alpha:!1,antialias:!1});return t?new r({canvas:e,context:t}):null}catch{return null}}function F(e,t,n,r){let{composition:i,particles:o,animation:p,interaction:h,background:_}=r,v=P(t),y=new a,b=E(i),x=O(r,b),S=window.matchMedia(`(prefers-reduced-motion: reduce)`),C=new m,w=new g,T=Array.from({length:h.historySamples},()=>new f),F={uTime:{value:0},uViewport:{value:new m},uFraming:{value:new f},uSceneScale:{value:1},uPixelRatio:{value:1},uMinimumDeviceSize:{value:o.minimumDeviceSize},uDesignDistance:{value:i.designProjection.distance},uDepthRange:{value:o.depthRange},uDepth:{value:new g(o.depthSize,o.depthOpacity,o.depthBrightness)},uAnimation:{value:new f(p.pulse,p.sizePulse,p.regionalNoise,p.microMotion)},uRegionalScale:{value:p.regionalScale},uInteraction:{value:new g(h.radius,h.maxScale-1,h.recovery)},uPointer:{value:w},uHistory:{value:T},uPalette:{value:o.palette.map(N)},uSoftness:{value:o.softness},uPointerBrightness:{value:h.brightness}},I=new s({uniforms:F,defines:{HISTORY_SAMPLES:T.length,PALETTE_SIZE:o.palette.length},vertexShader:ee,fragmentShader:M,transparent:!0,depthTest:!1,depthWrite:!1}),L=new u(x,I);L.frustumCulled=!1;let R=new d().setAttribute(`position`,new l([-1,-1,0,3,-1,0,-1,3,0],3)),[z,te,B]=_.colors.map(N),ne=new m,re=new s({uniforms:{uBufferSize:{value:ne},uPixelRatio:F.uPixelRatio,uLeft:{value:z},uMiddle:{value:te},uRight:{value:B},uMiddleStop:{value:_.middleStop},uLowerTint:{value:_.lowerTint},uGrainIntensity:{value:_.grainIntensity},uGrainScale:{value:_.grainScale}},vertexShader:A,fragmentShader:j,depthTest:!1,depthWrite:!1}),ie=new c(R,re);ie.frustumCulled=!1,y.add(ie,L);let V=0,H,U=-1/0,W=0,G=!1,K=!1,q=!0;function J(){!V&&!document.hidden&&(V=requestAnimationFrame(ae))}function Y(){cancelAnimationFrame(V),V=0,H=void 0}function X(){G=!1,w.z=0,U=-1/0,W=0;for(let e of T)e.w=0}function Z(){q=!0,X(),J()}function ae(t){if(V=0,q){let{width:t,height:a}=e.getBoundingClientRect();if(!t||!a)return;let o=Math.min(window.devicePixelRatio||1,r.rendering.maxPixelRatio),s=D(t,a,i);v&&!K?(v.setPixelRatio(o),v.setSize(t,a,!1),v.getDrawingBufferSize(ne),F.uViewport.value.set(t,a),F.uFraming.value.set(s.clipX,s.clipY,2*s.shiftX/t,-2*s.shiftY/a),F.uSceneScale.value=s.scale,F.uPixelRatio.value=o):k(n,t,a,o,b,x,s,r),q=!1}if(v&&!K){if(!S.matches){let e=H===void 0?0:Math.max(0,(t-H)/1e3);H=t;let n=F.uTime.value+=e;if(G){let t=1-Math.exp(-e/h.pointerDamping);w.x+=(C.x-w.x)*t,w.y+=(C.y-w.y)*t,w.z+=(1-w.z)*t,n-U>=h.recovery/(T.length-1)&&(T[W].set(w.x,w.y,n,w.z),W=(W+1)%T.length,U=n)}J()}v.render(y,b)}}function Q(){G&&w.z>0&&(T[W].set(w.x,w.y,F.uTime.value,w.z),W=(W+1)%T.length),G=!1,w.z=0}function oe(t){if(S.matches||!v||K||t.pointerType===`touch`)return;let n=e.getBoundingClientRect(),r=t.clientX-n.left,i=t.clientY-n.top;r<0||i<0||r>n.width||i>n.height?Q():(G||w.set(r,i,0),C.set(r,i),G=!0)}function se(){Y(),X(),J()}function ce(){document.hidden?(Y(),X()):Z()}function le(e){e.preventDefault(),K=!0,t.hidden=!0,n.hidden=!1,Y(),Z()}function ue(){K=!1,t.hidden=!1,n.hidden=!0,Z()}t.hidden=!v,n.hidden=!!v;let de=new ResizeObserver(Z);de.observe(e);let fe=new AbortController,{signal:$}=fe;return window.addEventListener(`resize`,Z,{signal:$}),window.addEventListener(`pointermove`,oe,{signal:$,capture:!0,passive:!0}),window.addEventListener(`blur`,Q,{signal:$}),document.documentElement.addEventListener(`pointerleave`,Q,{signal:$}),document.addEventListener(`visibilitychange`,ce,{signal:$}),S.addEventListener(`change`,se,{signal:$}),t.addEventListener(`webglcontextlost`,le,{signal:$}),t.addEventListener(`webglcontextrestored`,ue,{signal:$}),J(),()=>{Y(),de.disconnect(),fe.abort(),I.dispose(),re.dispose(),x.dispose(),R.dispose(),v?.dispose()}}var I={background:`_background_kiqmt_1`},L=n();function R({config:e=b,position:t=`fixed`}){let n=(0,_.useRef)(null),r=(0,_.useRef)(null),i=(0,_.useRef)(null),{colors:[a,o,s],middleStop:c}=e.background;return(0,_.useEffect)(()=>{if(n.current&&r.current&&i.current)return F(n.current,r.current,i.current,e)},[e]),(0,L.jsxs)(`div`,{ref:n,className:I.background,style:{position:t,background:`linear-gradient(90deg, ${a}, ${o} ${c*100}%, ${s})`},"aria-hidden":`true`,children:[(0,L.jsx)(`canvas`,{ref:r}),(0,L.jsx)(`canvas`,{ref:i,hidden:!0})]})}(0,v.createRoot)(document.getElementById(`root`)).render((0,L.jsx)(R,{}));