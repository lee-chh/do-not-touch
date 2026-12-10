// 원본: DoNotTouch/Resources/HeritageLab/sundial-exhibit/ (2026-11-07 복사, import 경로만 수정)
// Registration of this museum mesh only (jub000694), in its original scan units.
// Do not transplant dimensions, engravings or a gnomon from a different sundial.
// The bounds, islands, and plane below were measured on the bundled indexed scan.
import {Vector3} from 'three';

export const calibration = Object.freeze({
  meshName:'sundial', vertices:16881, triangles:30000, islandCount:29,
  // y = ax + bz + c, least-squares fitted to area-weighted nearly-flat rim
  // triangles. RMS residual 0.11 scan units. Removes a small scanner-table tilt.
  rimPlane:Object.freeze([-0.00502210806, 0.0126447728, 118.650981]),
  // Robust-to-patination scale reference only: the measured hemispherical
  // receiver fits a sphere of radius 93.95. No sphere is drawn or raycast.
  innerRadius:93.95196,
  rimCenterXZ:Object.freeze([0.01795, 1.39818]),
  // Northern end of the rounded needle cap (UV island 27), averaged over its
  // four end vertices with x > -0.55. Not an ideal hemisphere's mathematical center.
  tipRaw:Object.freeze([-0.37016,117.76370,1.16957]),
  // From the south-side foot of the gnomon towards the cap, raw +x, projected
  // into the level rim plane. This is a registration estimate, not a survey.
  bowlSurfaceIslands:Object.freeze([7,8,9,10]),
  // 2026-11-26 새김선 맞춤(사용자 승인): 스캔 오목면을 시각×적위로 펼친 그림에서 실물 새김 홈을 찾아 재 보니
  // 계산선(서울 37.57°, 위 정합)과 새김이 오전 -2.3분·정오 +1.1분·오후 +3.5분, 절기선 여름 -0.4°·겨울 +0.2° 어긋났다.
  // 영침 끝·방향(회전) 보정으로는 절기선 압축이 남아(±0.4°), 시각·적위를 새김 쪽으로 옮기는 식을 쓴다:
  //   새김 자리 = 계산(시각 + (a + b·(시각-12))분, 적위·(1+s) + e)   → 남은 차이 시각 ±0.5분, 절기 ±0.15°
  // 선·그림자 끝·햇빛 방향(실제 그림자)·정답 판정이 모두 이 식(astronomy.js dialSun)을 함께 쓴다.
  carving:Object.freeze({a:0.869, b:0.937, s:-0.0189, e:-0.126}),
});

const [a,b,c]=calibration.rimPlane;
const [cx,cz]=calibration.rimCenterXZ;
const origin=new Vector3(cx,a*cx+b*cz+c,cz);
const up=new Vector3(-a,1,-b).normalize();
const north=new Vector3(1,0,0).addScaledVector(up,-up.x).normalize();
const east=new Vector3().crossVectors(north,up).normalize();
const south=north.clone().negate();
export function registerPoint(raw,target=new Vector3()) {
  const dx=raw[0]-origin.x,dy=raw[1]-origin.y,dz=raw[2]-origin.z;
  const dot=axis=>(dx*axis.x+dy*axis.y+dz*axis.z)/calibration.innerRadius;
  return target.set(dot(east),dot(up),dot(south));
}
