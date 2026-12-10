# console — 원격 관람 기록 콘솔

전시장에 상주하지 않아도 전시 맥이 잘 돌아가는지, 관람이 얼마나 있었는지 볼 수 있게 만든 정적 웹페이지다. 전시가 끝난 뒤(2026-12-03) Supabase 프로젝트를 정지했고, 이 폴더는 구성 기록으로 남겨 둔다.

```
전시 맥 앱 ──(1분마다, 인터넷이 될 때만)──▶ Supabase ingest 함수 ──▶ events · guestbook · devices 표
                                                                         │ RLS: 작가 계정만 읽기
                                                    console/index.html ◀─┘ (Vercel 정적 배포, 이메일 로그인)
```

- **원본은 전시 맥의 파일**이다. 앱이 `~/Library/Application Support/만지지마시오/기록/events.jsonl`, `방명록/guestbook.jsonl`에 먼저 쓰고, 인터넷이 될 때만 새 줄을 올린다(`mac-app/Shared/CloudSync.swift`). 줄마다 고유 키가 있어 두 번 올려도 한 번만 남는다.
- **보안**: 전시 맥은 publishable 키로 넣기만 할 수 있고(읽기·지우기 불가), 읽기는 `migrations/003`에 적은 작가 계정 하나로 제한했다.
- **화면**: 지금 상태(관람 시간 안/밖), iPad 연결, 외장 디스플레이, 관람 수, 시간대별 관람 시작, 작품별 열람, 방명록. 「기록 파일 열기」로 jsonl을 직접 불러와도 같은 화면이 나온다.

다시 쓰려면 Supabase 프로젝트를 만들고 `supabase/migrations`의 SQL 세 개를 차례로 적용한 뒤(003의 이메일은 본인 것으로), `config.js`와 `mac-app/Shared/CloudSync.swift`에 그 프로젝트의 주소와 publishable 키를 넣는다.
