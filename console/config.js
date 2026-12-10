// 자기 Supabase 프로젝트의 주소와 publishable 키를 넣는다. 읽기는 로그인한 작가 계정만 RLS로 허용된다(migrations/003).
// 전시 때 쓴 프로젝트는 2026-12-03에 정지했다.
export const SUPABASE_URL = 'https://<project-ref>.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_<key>';
