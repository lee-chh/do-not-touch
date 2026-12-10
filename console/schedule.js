// 관람 시간(한국 시간). 모니터·iPad가 각자 시계로 판단하되, 기기의 시간대 설정과 상관없이 UTC+9로 계산한다.
// 바꾸려면 아래 HOURS만 고치면 된다(날짜 'YYYY-MM-DD', 시각 'HH:MM', 닫는 시각은 그 시각부터 닫힘).
export const HOURS = [
  { date: '2026-11-26', open: '15:30', close: '21:00' },   // 목
  { date: '2026-11-27', open: '10:00', close: '21:00' },   // 금
  { date: '2026-11-28', open: '10:00', close: '21:00' },   // 토
  { date: '2026-11-29', open: '10:00', close: '21:00' },   // 일
];
const DOW = ['일', '월', '화', '수', '목', '금', '토'];

/** 한국 시간 { date:'YYYY-MM-DD', hm:'HH:MM', stamp:'YYYY-MM-DD HH:MM:SS' } */
const now = () => (typeof globalThis.__dntNow === 'function' ? globalThis.__dntNow() : Date.now());   // 시험용으로만 바꿀 수 있는 '지금'
export function kst(ms = now()) {
  const iso = new Date(ms + 9 * 3600e3).toISOString();
  return { date: iso.slice(0, 10), hm: iso.slice(11, 16), stamp: iso.slice(0, 10) + ' ' + iso.slice(11, 19) };
}
const label = (h) => { const [y, m, d] = h.date.split('-').map(Number); const dow = DOW[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]; return `${m}월 ${d}일(${dow})`; };

/** 지금 열려 있는지와 다음 여는 때. { open, ended, closeAt, next: {date, open, close, label} } */
export function hoursStatus(ms = now()) {
  const k = kst(ms);
  const today = HOURS.find((h) => h.date === k.date);
  if (today && k.hm >= today.open && k.hm < today.close) return { open: true, closeAt: today.close };
  const next = HOURS.find((h) => h.date > k.date || (h.date === k.date && k.hm < h.open));
  if (!next) return { open: false, ended: true };
  return { open: false, ended: false, next: { ...next, label: label(next) } };
}
/** 안내 화면용 관람 시간 목록 */
export const hoursList = () => HOURS.map((h) => `${label(h)} ${h.open}~${h.close}`);
