// 렌즈 전용 표시층: renderer.js(「그림자 한 점」 웹)의 곡면 리본·흰 빛 훑기·숫자 라벨을 three 장면용으로 옮김.
import * as THREE from 'three';

// 곡면 위 리본(화면 공간 선이 아님). progress 0→1.12로 '흰 빛'이 선을 따라 지나가며 드러낸다.
export function ribbon(segs, tip, halfWidth, { color, opacity = 1, additive = true }) {
  const paths = segs.filter(p => p.length > 1);
  if (!paths.length) return null;
  let length = 0;
  for (const p of paths) for (let i = 1; i < p.length; i++) length += p[i].distanceTo(p[i - 1]);
  const pos = [], attr = [], index = [];
  let travelled = 0;
  const tangent = new THREE.Vector3(), n = new THREE.Vector3(), side = new THREE.Vector3(), q = new THREE.Vector3();
  for (const path of paths) {
    const start = pos.length / 3;
    for (let i = 0; i < path.length; i++) {
      const p = path[i];
      if (i) travelled += p.distanceTo(path[i - 1]);
      tangent.copy(path[Math.min(i + 1, path.length - 1)]).sub(path[Math.max(i - 1, 0)]).normalize();
      n.copy(tip).sub(p).normalize();                         // 오목한 시반의 안쪽 면
      side.crossVectors(n, tangent).normalize().multiplyScalar(halfWidth);
      for (const s of [-1, 1]) { q.copy(p).addScaledVector(side, s); pos.push(q.x, q.y, q.z); attr.push(travelled / Math.max(length, 1e-5), s); }
      if (i) { const j = start + i * 2; index.push(j - 2, j - 1, j, j - 1, j + 1, j); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('ribbonCoord', new THREE.Float32BufferAttribute(attr, 2));
  g.setIndex(index);
  const m = new THREE.ShaderMaterial({
    uniforms: { progress: { value: 0 }, color: { value: new THREE.Color(color) }, opacity: { value: opacity }, head: { value: 1 } },
    transparent: true, depthTest: true, depthWrite: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, toneMapped: false,
    vertexShader: `attribute vec2 ribbonCoord; varying vec2 vR;
      void main(){ vR=ribbonCoord; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform vec3 color; uniform float progress, opacity, head; varying vec2 vR;
      void main(){
        float edge=abs(vR.y);
        float aa=max(fwidth(edge),.008);
        float reveal=1.-smoothstep(progress-.012,progress+.001,vR.x);
        float hd=(vR.x-progress+.014)/.045; float h=exp(-hd*hd)*head;
        float core=1.-smoothstep(.35-aa,.35+aa,edge);
        float shoulder=exp(-edge*edge*4.);
        float a=opacity*reveal*((.7*core+.45*shoulder)*(1.+h*1.2));
        if(a<.003) discard;
        gl_FragColor=vec4(mix(color,vec3(1.),h*.9),min(a,1.));
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false; mesh.renderOrder = 4;
  return mesh;
}

// 카메라를 늘 바라보는 숫자 라벨(캔버스 글자 스프라이트). height는 부모 좌표 단위.
export function label(text, height, { color = '#fff5d8' } = {}) {
  const c = document.createElement('canvas'), H = 64;
  const ctx2 = c.getContext('2d');
  const font = `600 ${H * 0.62}px system-ui, -apple-system, sans-serif`;
  ctx2.font = font; const w = Math.ceil(ctx2.measureText(text).width + H * 0.5);
  c.width = w; c.height = H;
  ctx2.font = font; ctx2.textAlign = 'center'; ctx2.textBaseline = 'middle';
  ctx2.fillStyle = 'rgba(22,24,20,0.74)';
  const r = H * 0.16; ctx2.beginPath(); ctx2.roundRect ? ctx2.roundRect(0, 0, w, H, r) : ctx2.rect(0, 0, w, H); ctx2.fill();
  ctx2.fillStyle = color; ctx2.shadowColor = '#000'; ctx2.shadowBlur = 4;
  ctx2.fillText(text, w / 2, H * 0.54);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
  const s = new THREE.Sprite(mat);
  s.scale.set(height * w / H, height, 1); s.renderOrder = 6;
  s.userData.dispose = () => { tex.dispose(); mat.dispose(); };
  return s;
}
