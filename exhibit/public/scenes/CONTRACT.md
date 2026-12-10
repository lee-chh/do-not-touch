# 장면 모듈 계약 (scenes/<id>.js) — 모니터(stage)와 iPad(lens)가 같은 파일을 쓴다

```js
import * as THREE from 'three';                       // importmap: 'three' → ../vendor/three.module.js
import { packedMesh, gltf, obj, ply, texture, fitHeight, shadows, assetURL } from '../shared/loaders.js';

export default {
  id: 'bangasa',                     // scenes/index.js의 order와 같아야 함
  title: '금동 반가사유상',
  subtitle: '국보 · 삼국시대 7세기 · 국립중앙박물관',
  rule: '문지르지 마시오',             // 「만지지 마시오」 레시피 한 줄 (금지문)
  hint: { stage: 'iPad로 비추어 보세요', lens: '한 손가락으로 문질러 보세요' },
  credit: '국립중앙박물관 3D(본관2789), 공공누리 1유형',
  sound: false,                      // true면 모니터에서 소리가 나는 작품 → 들어갈 때 맥 소리가 꺼져 있거나 2칸 이하면 「소리를 올려 주세요」 안내, 배경음악은 잠시 멈춤
  height: 0.9,                       // 좌대 위 표시 높이(m). 실물과 다르면 연출상 배율임을 캡션에 쓴다

  /** 갤러리 카드용 가벼운 미리보기. 바닥 y=0에 선 Object3D (fitHeight 사용). 상호작용 없음 */
  async preview(ctx) { ... return object3D; },

  /** 방 입장 시(stage) / iPad가 이 방을 비출 때(lens) 호출. 둘 다 같은 파일. */
  async mount(ctx) {
    // ctx.role === 'stage' | 'lens'
    // ctx.root : 이 장면의 THREE.Group (좌대 윗면이 원점 (0,0,0), +y 위, 카메라는 +z 쪽)
    // ctx.scene, ctx.camera, ctx.renderer, ctx.size {w,h}
    // ctx.send(ev)  : 이벤트를 서버로 보냄 → 모든 화면(자기 자신 포함)의 apply(ev)가 호출됨 (자기 것도 에코됨. 로컬 즉시반영이 필요하면 apply를 직접 호출하고 ev._local=true를 붙여 에코 무시)
    // ctx.pick(x, y, objects) : 정규화 화면좌표(0..1, 좌상단 원점) → raycast 결과 배열
    // ctx.native : (lens 전용, 없으면 null) { motion:{pitch,roll,yaw,gx,gy,gz}|null, mic:0..1, tracking:'normal'|.. } — 매 프레임 최신값
    //   + face:{P,C,F|null,c,w,h,li,ld}|null, faceAt(ms), faceUnsupported — 렌즈 앱 2번 빌드부터. ctx.post({action:'face', on:true})로 전면 카메라 얼굴 추적을 켠다(금관)
    // ctx.post(msg) : (lens 전용) 네이티브 앱에 메시지 보내기 — 'face' | 'camera' | 'log' …
    // ctx.audio : AudioContext (사용자 제스처 후 resume 됨). 소리는 stage에서 크게, lens에서 작게(ctx.role로 분기)
    // ctx.ui.hint(text) : 화면 하단 힌트 문구 바꾸기. ctx.ui.caption(html) : lens 전용 해석/설명 패널
    return {
      update(dt, t) {},                 // 매 프레임
      apply(ev) {},                     // 네트워크 이벤트 적용 (양쪽 동일하게 동작해야 함)
      input(type, p) {},                // lens 전용 포인터: type = 'down'|'move'|'up'|'pinch', p = {x,y(0..1), dx,dy, id, scale(pinch), points}
      dispose() {},                     // 리소스 해제
    };
  },
};
```

규칙
- **stage는 가만히**: 비추기 전엔 아무 애니메이션도 없다(아주 느린 숨결 정도만 허용). 반응은 반드시 `apply(ev)`로만 일어난다.
- **내용은 lens에만**: 글자·선·햇빛·해석 같은 "숨은 층"은 `ctx.role === 'lens'`일 때만 만든다. 물리 반응(흔들림·물·연기·광택)은 양쪽 다.
- 모델 단위는 mm → `fitHeight(object, this.height)`로 미터로 맞춰 `ctx.root`에 추가한다. 좌대 윗면이 원점이다.
- 이벤트는 작고 결정적으로: `{type:'strike', power:0.8}`, `{type:'rub', u, v, r}`, `{type:'tilt', x, z}`. 연속 입력은 20Hz 이하로 보낸다.
- 텍스처 ≤2048, 삼각형 ≤15만(iPad WebGL). 셰이더 쓰면 `onBeforeCompile`보다 `ShaderMaterial`을 선호.
- 고증 표현: 색은 "사진을 입힌 디지털 복제", 토기 내부는 "가상 단면", 별자리 표시는 "3D 스캔의 새김 자국에서 추출한 보조 표시". 금지: 과장된 역사 서술.
- 외부 CDN 금지. 모든 파일은 ../assets/ 와 ../vendor/ 에서만.
