// 갤러리 순서. 각 id는 scenes/<id>.js
export const order = ['sundial', 'gima', 'bell', 'incense', 'yeonga', 'chart', 'bangasa', 'crown', 'clepsydra']; // 11-26: 첫 작품 앙부일구, 반가사유상은 7번째(사용자)
export async function loadScene(id) { return (await import(`./${id}.js`)).default; }
export async function loadAll() {
  const out = [];
  for (const id of order) {
    try { out.push(await loadScene(id)); }
    catch (e) { console.warn('scene load failed', id, e); out.push({ id, title: id, subtitle: '(준비 중)', rule: '', hint: {}, credit: '', height: 0.8, broken: true, async preview() { return placeholder(); }, async mount() { return { update() {}, apply() {}, input() {}, dispose() {} }; } }); }
  }
  return out;
}
async function placeholder() {
  const THREE = await import('three');
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.8, 0.4), new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.8 }));
  m.position.y = 0.4; return m;
}
