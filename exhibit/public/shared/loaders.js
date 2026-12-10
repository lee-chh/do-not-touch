// 공용 로더: PackedModel(국중박 변환본) · glTF · OBJ · PLY · 텍스처, 그리고 크기 맞추기
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/GLTFLoader.js';
import { OBJLoader } from '../vendor/OBJLoader.js';
import { PLYLoader } from '../vendor/PLYLoader.js';

export const ASSETS = new URL('../assets/', import.meta.url);
export const assetURL = (p) => new URL(p, ASSETS).href;
let manifestCache = null;
export async function manifest() {
  if (!manifestCache) manifestCache = await fetch(assetURL('manifest.json')).then(r => r.ok ? r.json() : {}).catch(() => ({}));
  return manifestCache;
}

const texLoader = new THREE.TextureLoader();
export async function texture(p, { srgb = true, flipY = true } = {}) {
  const t = await texLoader.loadAsync(assetURL(p));
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = flipY; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

function u16(b64, len) {
  const s = atob(b64), bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  if (bytes.length !== len * 2) throw Error('PackedModel 버퍼 길이 오류');
  return new Uint16Array(bytes.buffer);
}
function u32(b64, len) {
  const s = atob(b64), bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return new Uint32Array(bytes.buffer, 0, len);
}
/** PackedModel JSON → BufferGeometry (mm 단위 그대로). zUp이면 (x,y,z)→(x,z,-y)로 Y-up 변환 */
export async function packedGeometry(jsonPath, { zUp = false } = {}) {
  const d = await fetch(assetURL(jsonPath)).then(r => r.json());
  const q = u16(d.pos, d.nv * 3), uvq = u16(d.uv, d.nv * 2);
  const idx = d.idx32 ? u32(d.idx, d.nf * 3) : u16(d.idx, d.nf * 3);
  const pos = new Float32Array(d.nv * 3), uv = new Float32Array(d.nv * 2);
  for (let i = 0; i < d.nv; i++) {
    const x = d.bmin[0] + (d.bmax[0] - d.bmin[0]) * q[3 * i] / 65535;
    const y = d.bmin[1] + (d.bmax[1] - d.bmin[1]) * q[3 * i + 1] / 65535;
    const z = d.bmin[2] + (d.bmax[2] - d.bmin[2]) * q[3 * i + 2] / 65535;
    if (zUp) { pos[3 * i] = x; pos[3 * i + 1] = z; pos[3 * i + 2] = -y; } else { pos[3 * i] = x; pos[3 * i + 1] = y; pos[3 * i + 2] = z; }
    uv[2 * i] = uvq[2 * i] / 65535; uv[2 * i + 1] = uvq[2 * i + 1] / 65535;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals(); g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}
/** PackedModel + 텍스처 → Mesh (mm 단위; fitHeight로 미터 맞추기) */
export async function packedMesh(jsonPath, { color, normal, zUp = false, material = {} } = {}) {
  const [g, map, normalMap] = await Promise.all([
    packedGeometry(jsonPath, { zUp }), color ? texture(color) : null, normal ? texture(normal, { srgb: false }) : null,
  ]);
  const m = new THREE.MeshStandardMaterial({ map, normalMap, normalScale: new THREE.Vector2(0.7, 0.7), metalness: 0.2, roughness: 0.6, ...material });
  const mesh = new THREE.Mesh(g, m); mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
}

export async function gltf(p) { const r = await new GLTFLoader().loadAsync(assetURL(p)); return r.scene; }
export async function obj(p) { return new OBJLoader().loadAsync(assetURL(p)); }
export async function ply(p) { const g = await new PLYLoader().loadAsync(assetURL(p)); if (!g.attributes.normal) g.computeVertexNormals(); g.computeBoundingBox(); return g; }

/** 물체를 세워 바닥(y=0)에 놓고 높이를 meters로 맞춘다. 가로세로 중심은 원점. 반환: 적용된 배율 */
export function fitHeight(object, meters, { center = true } = {}) {
  object.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(object);
  const size = box.getSize(new THREE.Vector3());
  const s = meters / Math.max(size.y, 1e-6);
  const holder = new THREE.Group();
  holder.add(object);
  object.scale.multiplyScalar(s);
  object.updateMatrixWorld(true);
  const b2 = new THREE.Box3().setFromObject(object);
  const c = b2.getCenter(new THREE.Vector3());
  if (center) object.position.x -= c.x, object.position.z -= c.z;
  object.position.y -= b2.min.y;
  holder.userData.fitScale = s; holder.userData.size = b2.getSize(new THREE.Vector3());
  return holder;
}
export function boxOf(object) { object.updateMatrixWorld(true); return new THREE.Box3().setFromObject(object); }

/** 모든 메시에 그림자 플래그 */
export function shadows(object, cast = true, receive = true) { object.traverse(o => { if (o.isMesh) { o.castShadow = cast; o.receiveShadow = receive; } }); return object; }

/** 캔버스 텍스트 스프라이트 (제목·힌트용) */
export function textTexture(text, { font = '500 48px "Kanibuk", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif', color = '#f1e4d2', width = 1024, height = 128, align = 'center' } = {}) {
  const c = document.createElement('canvas'); c.width = width; c.height = height;
  const x = c.getContext('2d'); x.font = font; x.fillStyle = color; x.textAlign = align; x.textBaseline = 'middle';
  x.fillText(text, align === 'center' ? width / 2 : 0, height / 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; return t;
}
