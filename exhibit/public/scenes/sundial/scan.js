// 원본: DoNotTouch/Resources/HeritageLab/sundial-exhibit/ (2026-11-07 복사, import 경로만 수정)
// Actual museum scan, not a procedural bowl. Canonical world: +x east, +y up,
// +z south. Angles/solar vectors are supplied by astronomy.js; this file only
// intersects those rays with the measured surface. No dependencies on the DOM
// until loadDialScan requests the asset textures.
import * as THREE from 'three';
import {calibration, registerPoint} from './calibration.js';

function u16(value,length) {
  if(typeof value!=='string'||value.length!==4*Math.ceil(length*2/3)) throw Error('동제 일시계의 스캔 버퍼 길이가 다릅니다.');
  const bytes=Uint8Array.from(atob(value),c=>c.charCodeAt(0));
  if(bytes.length!==length*2) throw Error('동제 일시계의 스캔 버퍼가 손상되었습니다.');
  return new Uint16Array(bytes.buffer);
}
function directionVector(input) {
  if(!input) return null;
  const v=input.isVector3?input.clone():new THREE.Vector3().fromArray(input);
  if(![v.x,v.y,v.z].every(Number.isFinite)||v.lengthSq()<1e-14) return null;
  return v.normalize();
}

/** Testable offline constructor. Uses scan triangles for both rendering and
 * projection. The second, non-rendered geometry is an index-only subset of
 * the original bowl's inward face islands; it cannot hit the gnomon, the
 * underside or the feet. The visible visual mesh is complete. */
export function buildDialScan(data,{colorMap=null,normalMap=null}={}) {
  if(data?.name!==calibration.meshName||data.nv!==calibration.vertices||data.nf!==calibration.triangles||
     data.islands!==calibration.islandCount||data.idx32!==false||
     ![data.bmin,data.bmax].every(v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite))) {
    throw Error('보정된 동제 일시계와 다른 스캔입니다.');
  }
  const q=u16(data.pos,data.nv*3), packedUV=u16(data.uv,data.nv*2);
  const index=u16(data.idx,data.nf*3),islands=u16(data.isl,data.nv);
  const position=new Float32Array(q.length),uv=Float32Array.from(packedUV,v=>v/65535);
  const v=new THREE.Vector3(),raw=[0,0,0];
  for(let i=0;i<data.nv;i++) {
    for(let k=0;k<3;k++) raw[k]=data.bmin[k]+(data.bmax[k]-data.bmin[k])*q[3*i+k]/65535;
    registerPoint(raw,v).toArray(position,3*i);
  }
  if(index.some(i=>i>=data.nv)) throw Error('동제 일시계의 삼각형 인덱스가 손상되었습니다.');
  const geometry=new THREE.BufferGeometry();
  const posAttr=new THREE.BufferAttribute(position,3);
  geometry.setAttribute('position',posAttr);geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2));
  geometry.setIndex(new THREE.BufferAttribute(index,1));geometry.computeVertexNormals();geometry.computeBoundingBox();geometry.computeBoundingSphere();
  const material=new THREE.MeshStandardMaterial({color:0xffffff,map:colorMap,normalMap,
    normalScale:new THREE.Vector2(.68,.68),metalness:.35,roughness:.56,side:THREE.FrontSide});
  const mesh=new THREE.Mesh(geometry,material);
  mesh.name='국립중앙박물관 동제 일시계 jub000694';mesh.castShadow=true;mesh.receiveShadow=true;
  const tip=registerPoint(calibration.tipRaw);
  const bowlIndices=[],sourceFaces=[];
  const pa=new THREE.Vector3(),pb=new THREE.Vector3(),pc=new THREE.Vector3();
  const center=new THREE.Vector3(),n=new THREE.Vector3(),towardsTip=new THREE.Vector3();
  const islandsSet=new Set(calibration.bowlSurfaceIslands);
  for(let i=0;i<index.length;i+=3) {
    const ia=index[i],ib=index[i+1],ic=index[i+2];
    if(!islandsSet.has(islands[ia])) continue;
    pa.fromBufferAttribute(posAttr,ia);pb.fromBufferAttribute(posAttr,ib);pc.fromBufferAttribute(posAttr,ic);
    center.copy(pa).add(pb).add(pc).divideScalar(3);
    THREE.Triangle.getNormal(pa,pb,pc,n);
    // Remove the broad, flat lip in the same UV islands; allow for uneven cast
    // bronze rather than imposing an analytic sphere at a fixed y coordinate.
    if(Math.hypot(center.x,center.z)>1.045||center.y>.012||n.dot(towardsTip.copy(tip).sub(center))<.18) continue;
    bowlIndices.push(ia,ib,ic);sourceFaces.push(i/3);
  }
  const receiver=new THREE.BufferGeometry();receiver.setAttribute('position',posAttr);
  receiver.setIndex(bowlIndices);receiver.computeBoundingSphere();
  const bowlMaterial=new THREE.MeshBasicMaterial({side:THREE.FrontSide});
  const bowl=new THREE.Mesh(receiver,bowlMaterial);
  const caster=new THREE.Raycaster();caster.near=.36;caster.far=1.25;
  function surfaceHit(toSun) {
    const sun=directionVector(toSun);
    if(!sun||sun.y<=0) return null;
    caster.set(tip,sun.negate());
    const hit=caster.intersectObject(bowl,false)[0];
    if(!hit) return null;
    return {point:hit.point,normal:hit.face.normal.clone(),faceIndex:sourceFaces[hit.faceIndex]};
  }
  function trace(directions,{offset=.002}={}) {
    const segments=[];let segment=[],previous=null;
    const flush=()=>{if(segment.length>1)segments.push(segment);segment=[];};
    const append=d=>{const h=surfaceHit(d);if(!h){flush();return;}segment.push(h.point.addScaledVector(h.normal,offset));};
    for(const input of directions) {
      const cur=directionVector(input);
      if(!cur||cur.y<=0){flush();previous=null;continue;}
      // Short chords can follow a slightly non-spherical tessellated bowl;
      // coarse input sampling must never draw a straight chord inside the metal.
      const steps=previous?Math.max(1,Math.ceil(cur.angleTo(previous)/.015)):1;
      for(let i=1;i<=steps;i++)append(steps===1?cur:previous.clone().lerp(cur,i/steps).normalize());
      previous=cur;
    }
    flush();return segments;
  }
  return {mesh,object:mesh,tip,radius:1,receiverFaces:sourceFaces.length,surfaceHit,trace,
    dispose(){geometry.dispose();receiver.dispose();material.dispose();bowlMaterial.dispose();colorMap?.dispose();normalMap?.dispose();}};
}

