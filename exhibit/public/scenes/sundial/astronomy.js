// 원본: DoNotTouch/Resources/HeritageLab/sundial-exhibit/ (2026-11-07 복사, import 경로만 수정)
// This exhibit starts with local apparent solar time, not KST or a civil date.
// ENU → Three.js: x=east, y=up, z=south. All returned rays point TO the sun.
// USNO aa.usno.navy.mil/faq/eqtime; NOAA gml.noaa.gov/grad/solcalc/solareqns.PDF
import { calibration } from './calibration.js';
export const LATITUDE = 37.57; // Seoul, exhibition assumption, not a reading of the artifact's inscription
export const OBLIQUITY = 23.44; // instructional mean obliquity; not an epoch-specific ephemeris
const rad = Math.PI / 180;
const DEG = 1 / rad;
const termLabels = [
  '동지', '소한 · 대설', '대한 · 소설', '입춘 · 입동', '우수 · 상강', '경칩 · 한로',
  '춘분 · 추분', '청명 · 백로', '곡우 · 처서', '입하 · 입추', '소만 · 대서', '망종 · 소서', '하지'
];
const solarDeclination = longitude => Math.asin(Math.sin(OBLIQUITY * rad) * Math.sin(longitude * rad)) * DEG;
export const SEASON_LINES = Object.freeze(termLabels.map((label, i) => Object.freeze({
  label, declination: solarDeclination((i - 6) * 15)
})));

export function sunDirection(hour, declinationDeg, latitude = LATITUDE) {
  if (![hour,declinationDeg,latitude].every(Number.isFinite) || hour < 0 || hour > 24 ||
      Math.abs(declinationDeg) > 90 || Math.abs(latitude) > 90)
    throw new RangeError('Invalid solar coordinates');
  const h = (hour - 12) * 15 * rad, d = declinationDeg * rad, p = latitude * rad;
  return [
    -Math.cos(d) * Math.sin(h),
    Math.sin(p) * Math.sin(d) + Math.cos(p) * Math.cos(d) * Math.cos(h),
    Math.sin(p) * Math.cos(d) * Math.cos(h) - Math.cos(p) * Math.sin(d)
  ];
}
// 이 유물의 새김에 맞춘 햇빛 방향(calibration.carving): 지방 태양시·적위가 같은 '새김 선' 위에 그림자 끝이 오게
// 시각·적위를 아주 조금 옮긴다(시각 1분 안팎, 적위 0.5° 안). 곡면 위 자리·실제 그림자에는 늘 이것을 쓴다.
export function dialSun(hour, declinationDeg, latitude = LATITUDE) {
  const {a, b, s, e} = calibration.carving;
  const h = Math.min(24, Math.max(0, hour + (a + b * (hour - 12)) / 60));
  const d = Math.max(-90, Math.min(90, declinationDeg * (1 + s) + e));
  return sunDirection(h, d, latitude);
}
// At a given hour, the shadow tip describes an hour line as the solar
// declination varies. Include every one of the 13 season-line intersections.
export function hourCurveDirections(hour, latitude = LATITUDE) {
  const directions = [];
  for (let l = -90; l <= 90; l += 2.5) {
    const s = dialSun(hour, solarDeclination(l), latitude);
    if (s[1] > 0.01) directions.push(s);
  }
  return directions;
}
// At a given declination the tip moves along a seasonal line through the day.
// Five-minute sampling includes all question hours; never draw a night segment.
export function seasonCurveDirections(declinationDeg, latitude = LATITUDE) {
  const directions = [];
  for (let m = 0; m <= 1440; m += 5) {
    const s = dialSun(m / 60, declinationDeg, latitude);
    if (s[1] > 0.01) directions.push(s);
  }
  return directions;
}
export function formatHour(hour) {
  const minutes = Math.round(hour * 60), h = Math.floor(minutes / 60), m = minutes % 60;
  return `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}시${m ? ' ' + m + '분' : ''}`;
}
export function makeReading(hour, seasonIndex, latitude = LATITUDE) {
  const season = SEASON_LINES[seasonIndex];
  if (!season) throw new RangeError('Unknown solar term');
  const sun = sunDirection(hour, season.declination, latitude);
  if (sun[1] <= 0) throw new RangeError('Sun below horizon');
  const branch = ['자','축','인','묘','진','사','오','미','신','유','술','해'][Math.floor((hour+1)/2) % 12];
  return {hour,latitude,declination:season.declination,seasonIndex,seasonLabel:season.label,
    timeLabel:formatHour(hour),traditionalLabel:branch+'시',sun};
}
export const lessonReading = () => makeReading(10, 6);
export const comparisonReading = () => makeReading(10, 0);
const quizHours = Array.from({length:13}, (_,i) => 9 + i * 0.5);
export function randomReading(previous = null, rng = Math.random) {
  // Sample physically possible pairs, excluding very low, hard-to-read
  // grazing rays. Do not repeat the immediately preceding hour.
  const readings = [];
  for (const hour of quizHours) {
    if (previous?.hour === hour) continue;
    for (let i=0; i<SEASON_LINES.length; i++) {
      const reading = makeReading(hour,i);
      if (reading.sun[1] >= Math.sin(15 * rad)) readings.push(reading);
    }
  }
  return readings[Math.min(readings.length-1, Math.floor(rng() * readings.length))];
}
export function makeChoices(reading, rng = Math.random) {
  // Plausible neighbouring marks, randomized independently of the answer.
  const nearest = quizHours.filter(h=>h!==reading.hour)
    .map(h=>({h, order:Math.abs(h-reading.hour)+rng()*.2})).sort((a,b)=>a.order-b.order);
  const options = [reading.hour, ...nearest.slice(0,3).map(x=>x.h)];
  for (let i=options.length-1;i>0;i--) {
    const j=Math.min(i,Math.floor(rng()*(i+1)));
    [options[i],options[j]]=[options[j],options[i]];
  }
  return options;
}
