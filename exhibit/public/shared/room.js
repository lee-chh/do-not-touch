// 사유의 방 톤: 붉은 흙벽 + 별빛 천장 + 어두운 나무 바닥 + 좌대 + 조명
import * as THREE from 'three';

function plankTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 1024; const x = c.getContext('2d');
  x.fillStyle = '#2a1a10'; x.fillRect(0, 0, 1024, 1024);
  let y = 0; let seed = 7;
  const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  while (y < 1024) { const h = 40 + rnd() * 30; const g = 0.75 + rnd() * 0.5; x.fillStyle = `rgb(${Math.round(58 * g)},${Math.round(36 * g)},${Math.round(22 * g)})`; x.fillRect(0, y, 1024, h - 2);
    for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(0,0,0,${0.05 + rnd() * 0.08})`; x.fillRect(rnd() * 1024, y + rnd() * h, 2 + rnd() * 180, 1); }
    y += h; }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function plasterTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 512); g.addColorStop(0, '#120704'); g.addColorStop(0.22, '#4a1f10'); g.addColorStop(0.5, '#a8481f'); g.addColorStop(0.78, '#7a3217'); g.addColorStop(1, '#3a170c');
  x.fillStyle = g; x.fillRect(0, 0, 512, 512);
  let seed = 3; const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  for (let i = 0; i < 6000; i++) { x.fillStyle = `rgba(${rnd() > .5 ? 255 : 0},${rnd() * 120},0,${0.02 + rnd() * 0.05})`; x.fillRect(rnd() * 512, rnd() * 512, 1 + rnd() * 6, 1 + rnd() * 6); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; return t;
}

/**
 * buildRoom({THREE, scene, width, depth, height}) → { group, plinth, plinthTop(Vector3), spot, dispose }
 * 좌대 위(= plinthTop)에 유물을 놓는다. 카메라는 +z 쪽에서 -z를 본다.
 */
export function buildRoom({ scene, width = 9, depth = 12, height = 4.2, plinth = { w: 0.9, d: 0.9, h: 0.85 }, stars = 1600, plinthZ = -2.2 } = {}) {
  const group = new THREE.Group(); group.name = 'room';
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), new THREE.MeshStandardMaterial({ map: plankTexture(), roughness: 0.45, metalness: 0.05 }));
  floor.material.map.repeat.set(width / 3, depth / 3); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; group.add(floor);
  const wallMat = new THREE.MeshStandardMaterial({ map: plasterTexture(), roughness: 0.95, metalness: 0 });
  const wallGeo = (w) => new THREE.PlaneGeometry(w, height);
  const back = new THREE.Mesh(wallGeo(width), wallMat); back.position.set(0, height / 2, -depth / 2); group.add(back);
  const left = new THREE.Mesh(wallGeo(depth), wallMat); left.position.set(-width / 2, height / 2, 0); left.rotation.y = Math.PI / 2; group.add(left);
  const right = new THREE.Mesh(wallGeo(depth), wallMat); right.position.set(width / 2, height / 2, 0); right.rotation.y = -Math.PI / 2; group.add(right);
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), new THREE.MeshBasicMaterial({ color: 0x050302 })); ceil.rotation.x = Math.PI / 2; ceil.position.y = height; group.add(ceil);
  // 천장 별빛
  const pts = new Float32Array(stars * 3); let seed = 11; const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  for (let i = 0; i < stars; i++) { pts[3 * i] = (rnd() - 0.5) * width; pts[3 * i + 1] = height - 0.02 - rnd() * 0.3; pts[3 * i + 2] = (rnd() - 0.5) * depth; }
  const starGeo = new THREE.BufferGeometry(); starGeo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
  const starPts = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffd9a0, size: 0.03, sizeAttenuation: true, transparent: true, opacity: 0.9 })); if (stars > 0 && false) group.add(starPts); // 천장 점 빛 제거(사용자 11-08)
  // 벽 상단 코브 조명(발광 띠)
  const coveMat = new THREE.MeshBasicMaterial({ color: 0xffb060 });
  // 코브 발광 띠 제거: 벽 위쪽은 텍스처 그라데이션으로 어둠에 녹아든다
  const hemi = new THREE.HemisphereLight(0xffb070, 0x1a0c06, 0.35); group.add(hemi);
  const coveLight = new THREE.RectAreaLight ? null : null; // (RectAreaLight은 uniform 라이브러리 필요 → 생략)
  const fill1 = new THREE.PointLight(0xffa050, 10, 12, 2); fill1.position.set(-width / 2 + 1.6, height * 0.5, -depth / 4); group.add(fill1);
  const fill2 = new THREE.PointLight(0xffa050, 10, 12, 2); fill2.position.set(width / 2 - 1.6, height * 0.5, -depth / 4); group.add(fill2);
  // 좌대
  const plinthMesh = new THREE.Mesh(new THREE.BoxGeometry(plinth.w, plinth.h, plinth.d), new THREE.MeshStandardMaterial({ color: 0x151210, roughness: 0.6, metalness: 0.1 }));
  plinthMesh.position.set(0, plinth.h / 2, plinthZ); plinthMesh.castShadow = plinthMesh.receiveShadow = true; group.add(plinthMesh);
  const plinthTop = new THREE.Vector3(0, plinth.h, plinthZ);
  // 스포트라이트
  const spot = new THREE.SpotLight(0xfff0dc, 60, 12, Math.PI / 7, 0.55, 1.6); spot.position.set(0.6, height - 0.2, plinthZ + 2.2); spot.target.position.copy(plinthTop); spot.castShadow = true; spot.shadow.mapSize.set(1024, 1024); spot.shadow.bias = -0.0005; group.add(spot, spot.target);
  const rim = new THREE.SpotLight(0xffc080, 20, 12, Math.PI / 6, 0.6, 1.5); rim.position.set(-1.5, height - 0.4, plinthZ - 2.5); rim.target.position.copy(plinthTop); group.add(rim, rim.target);
  scene.add(group);
  return { group, plinth: plinthMesh, plinthTop, spot, dispose() { scene.remove(group); group.traverse(o => { o.geometry?.dispose?.(); if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.map?.dispose?.(); m.dispose?.(); }); } }); } };
}
