# Diary Book (설치형 웹앱)

폰과 갤럭시탭에서 같이 쓰는 위클리 다이어리예요. 구글 로그인 + Firebase로 기록이 자동 동기화돼요.

## 1. Firestore 보안 규칙 넣기 (꼭!)
Firebase 콘솔 → 빌드 → Firestore Database → **규칙** 탭 → 아래로 통째로 바꾸고 **게시**:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{uid}/{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }
  }
}
```

## 2. GitHub Pages에 올리기
1. github.com 가입/로그인 → 오른쪽 위 + → New repository → 이름 `diary`, Public → Create.
2. 이 zip을 PC에서 **압축 해제**하고, 안의 파일들(폴더가 아니라 파일들)을 저장소 화면의 "uploading an existing file"로 끌어다 놓은 뒤 Commit changes.
3. Settings → Pages → Branch를 `main` / `/ (root)`로 두고 Save.
4. 1~2분 뒤 `https://내아이디.github.io/diary/` 주소가 생겨요.

## 3. 승인 도메인 추가 (로그인이 되려면 필요)
Firebase 콘솔 → Authentication → 설정 → 승인된 도메인 → 도메인 추가 → `내아이디.github.io`

## 4. 폰·갤탭에 설치
각 기기 크롬에서 위 주소를 열고 → 로그인 → 메뉴(⋮) → **앱 설치**(또는 홈 화면에 추가).

## 쓰는 법
- 갤탭(넓은 화면): 한 주가 한눈에 보여요. 요일 이름을 누르면 그 날만 크게 열려요.
- 폰: 하루씩 보여요. 위쪽 ‹ › 로 넘기고 "이번 주 to do"는 접어 둔 칸에 있어요.
- 필기: 타임테이블 위에 S펜으로 쓰면 돼요. "손가락도"를 켜면 손가락으로도 써요. 펜/지우개, 되돌리기는 위쪽 줄에 있어요.
- to do 체크박스: 누를 때마다 미완 → 완료(✓) → 미룸(→) 순서로 바뀌어요.
- 수면의 질: 초록 좋음, 노랑 보통, 빨강 나쁨.
