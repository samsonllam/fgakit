# MVP Spec：fgakit（OpenFGA 嘅 share UI kit）

> 狀態：草稿 v0（2026-12-03）。名：fgakit，GitHub `samsonllam/fgakit`，MIT。

## 1. 定位

**一句講晒：** OpenFGA / SpiceDB 冇嘅 end-user UI 層：share dialog、access list 同「點解佢有權」。用 shadcn 風格發佈，copy 入 project 就用得。

- **目標用戶：** 已經用緊或者打算用 OpenFGA 嘅 B2B SaaS 團隊，主要係 TS / React 呢類 stack。
- **解決嘅痛點：** 每間用 OpenFGA 嘅公司都要自己由頭砌一次 share UI，仲要處理 tuple 讀寫、繼承權限顯示同權限升級保護。
- **同現有嘢嘅關係：**
  - 同 **better-auth-ui 互補，唔競爭**。佢做 org 層面嘅 RBAC，我哋做 resource 層面嘅 ReBAC。
  - 同 **operator admin console 唔同類**（OpenFGA-Admin-UI、spicedb-ui、Canonical rebac-admin）。嗰啲係俾 developer 或者 ops 用嘅 tuple 瀏覽器；呢個係俾 **end user** 喺 product 入面用嘅。

### Non-goals（v1 以前唔做）
- Operator admin console、model 編輯器、tuple 瀏覽器（已經有一大堆細 project 做緊）
- Login 同 identity（交俾 better-auth、Clerk 等等）
- Org 層面嘅 RBAC role 編輯器（better-auth-ui 已經做咗）
- React 以外嘅 framework

## 2. 需求證據（2026-12-03 scan 結果）

| 訊號 | 解讀 |
|---|---|
| GitHub 上面最少有 8 個獨立 OpenFGA admin UI repo，冇一個超過 25 stars | 痛點係真嘅（各自重複造輪），但冇人跑出 |
| OpenFGA-Admin-UI 嘅 README 直接寫：每次改 model 都要重做 admin UI | 呢個係痛點原話 |
| `authzed/spicedb#933`「Admin dashboard」有 13 👍 | 有需求，但係 operator 向 |
| `openfga/roadmap#16` ListUsers API 有 16 👍，而家已經推出咗 | 「邊個有權」呢個 UI 需要嘅 backend 已經有 |
| Canonical `@canonical/rebac-admin` 每週約 765 下載 | 有人做 embeddable 版，但綁死 Canonical 嘅 design system 同指定 API |
| End-user share dialog：**冇搵到任何駁住 engine 嘅 open-source 實作** | 空位存在，但都**冇人明確開口要**呢樣嘢 |

**結論：** 空位係真嘅，但需求未證實。所以 MVP 要**細到可以當實驗**：2–3 個禮拜做得出，出咗之後用 §7 嘅指標決定繼續定收手。

## 3. MVP 範圍

### v0.1（驗證版）
- `<ShareDialog>`：搵人或者 group，揀 role（viewer / editor / owner），加入或者移除
- `<AccessList>`：列出邊個有權，分清楚「直接俾」定「繼承返嚟」，例如「via folder: Marketing」
- `useCan(object, relation)` 同 `<Can>`：按權限 hide 或者 disable UI
- Server handler：framework-agnostic，用標準 Fetch API `Request → Response`
- Adapter：**OpenFGA**
- Demo：「mini Drive」，有 folder 同 doc、folder 權限繼承落 doc，用 Next.js + better-auth + OpenFGA（docker compose 起）

### v0.2（差異化）
- `<WhyAccess>`：將「user X 點解對 doc Y 有 editor 權限」畫成一條路徑，例如 `X → member of group:eng → editor of folder:mkt → parent of doc:y`
- Agent 做 subject：share 俾 AI agent 同 share 俾人用同一套 UI，駁返之前講嘅 MCP 方向
- Adapter：**SpiceDB**

### 之後再算
Access request（申請權限、批核）、有時限嘅權限（OpenFGA conditions）、audit log viewer。

## 4. 架構

```
┌─ Browser ─────────────────────────┐
│ <ShareDialog> <AccessList> <Can>  │  shadcn registry 分發（copy-in）
│        │ hooks（@fgakit/react） │
└────────┼──────────────────────────┘
         │ fetch /api/share/*
┌────────▼─ App server ─────────────┐
│ createShareHandler(config)        │  @fgakit/server
│  ├─ getActor(req)   ← host 提供   │
│  ├─ Directory       ← host 提供   │  例如 better-auth adapter
│  └─ AuthzAdapter                  │  @fgakit/openfga
└────────┼──────────────────────────┘
         ▼
     OpenFGA / SpiceDB
```

**硬規矩：browser 永遠唔可以直接駁 FGA。** 所有寫入都要經 server handler。Handler 會先 check actor 有冇 `manageRelation`，先至落 tuple。

### Packages
| Package | 內容 |
|---|---|
| `@fgakit/core` | 共用 types、config schema |
| `@fgakit/server` | `createShareHandler`、權限升級保護 |
| `@fgakit/openfga` | OpenFGA adapter（用 `@openfga/sdk`） |
| `@fgakit/react` | hooks（`useAccess`、`useCan`、`useGrant`） |
| registry | shadcn components（share-dialog、access-list、role-select、subject-search） |

## 5. Interfaces（草稿）

```ts
type ObjectRef = { type: string; id: string }               // doc:123
type SubjectRef = { type: string; id: string; relation?: string } // user:1、group:eng#member

type Grant = {
  subject: SubjectRef
  relation: string                 // viewer | editor | owner
  source: "direct" | "inherited"
  via?: ObjectRef                  // inherited 時：由邊個 object 繼承
}

interface AuthzAdapter {
  check(s: SubjectRef, relation: string, o: ObjectRef): Promise<boolean>
  listDirectGrants(o: ObjectRef): Promise<Grant[]>                  // OpenFGA: read({ object })
  listSubjects(o: ObjectRef, relation: string, subjectTypes: string[]): Promise<SubjectRef[]> // OpenFGA: listUsers
  grant(s: SubjectRef, relation: string, o: ObjectRef): Promise<void>  // writeTuples
  revoke(s: SubjectRef, relation: string, o: ObjectRef): Promise<void> // deleteTuples
  explain?(s: SubjectRef, relation: string, o: ObjectRef): Promise<ExplainPath[]> // v0.2：遞迴 expand
}

interface Directory {                        // host app 提供：將 ID 變成人睇得明嘅名
  resolve(subjects: SubjectRef[]): Promise<Map<string, { name: string; email?: string; avatarUrl?: string }>>
  search(query: string, types: string[]): Promise<Array<SubjectRef & { name: string }>>
}

type ShareConfig = Record<string /* object type */, {
  roles: { relation: string; label: string; description?: string }[] // 由低到高排
  manageRelation: string        // 例如 "can_share" 或 "owner"
  subjectTypes: string[]        // ["user", "group#member", "agent"]
  roleCeiling?: boolean         // 預設 true：actor 只可以俾自己有嘅最高 role 或以下
}>

createShareHandler({
  adapter, directory, config,
  getActor: (req: Request) => Promise<SubjectRef | null>,
}): (req: Request) => Promise<Response>
```

### Endpoints
| Method | Path | 作用 |
|---|---|---|
| GET | `/access?object=doc:1` | 直接權限加繼承權限，已經 resolve 埋名 |
| GET | `/search?q=&object=doc:1` | 搵人或者 group |
| POST | `/grant` | 加權限（check manageRelation 同 role ceiling） |
| POST | `/revoke` | 移除權限（唔准移除最後一個 owner） |
| GET | `/explain?...` | v0.2 |

### 一定要處理嘅 edge case
1. **權限升級**：editor 唔可以俾人 owner（由 `roleCeiling` 處理）
2. **最後一個 owner**：唔准移除
3. **繼承權限唔可以喺呢度刪**：UI 顯示「via folder X」，click 落去跳去 folder 嘅 share 設定
4. **ListUsers 結果被截斷**：OpenFGA 有 deadline，UI 要顯示「結果唔完整」（參考 `openfga/openfga#3310`）
5. **Group 做 subject**：`group:eng#member` 要喺 UI 顯示成「Engineering（12 人）」

## 6. Demo app（拎嚟建立名聲嘅主力）

### 第一個可跑版本（已確認）

只做 Alice、Bob、`Marketing` 資料夾同入面一份文件，展示一層資料夾 → 文件權限繼承。Bob 冇文件嘅直接授權。繼承返嚟嘅 `viewer` 只可以讀文件，唔可以編輯或者管理分享。

- **成功驗收**：分享前，伺服器唔俾 Bob 讀文件。Alice 喺資料夾授予 Bob `viewer` 之後，Bob 可以打開同讀到文件內容。Alice 喺文件嘅存取清單見到 Bob 嘅權限標示為 `via folder: Marketing`。
- **拒絕驗收**：直接用 Bob 嘅已驗證身份呼叫 `POST /grant`，嘗試將文件分享俾另一人。伺服器因為 Bob 冇管理分享權限而拒絕，唔新增任何授權。單靠 UI 隱藏分享按鈕唔算通過。

Workspace、群組、完整角色矩陣，同一人喺同一份文件同時有直接同繼承權限嘅情況，都唔屬於第一個可跑版本。以下完整 demo 目標不變。

### 完整 demo 目標

- Mini Drive：workspace → folder → doc，三層繼承
- 一個 click 就切換身份（Alice / Bob / Eng group / 一個 AI agent），即刻睇到 UI 點變
- 公開 deploy，連埋 docker compose 一鍵起
- README 第一屏放 GIF：share 一個 folder，下面嘅 doc 即刻多咗「via folder」

## 7. 驗證指標同 milestone

| 階段 | 時間（part-time） | 產出 |
|---|---|---|
| v0.1 | 2–3 週 | ShareDialog、AccessList、OpenFGA adapter、demo |
| Launch | 第 4 週 | OpenFGA 社群（CNCF Slack #openfga、GitHub discussions）、Show HN、X、r/reactjs |
| 評估 | Launch 後 30 日 | 睇下面指標 |

**繼續做嘅門檻（建議，可以再調）：** 30 日內 ≥150 stars、≥5 個外人開 issue 或者 PR、≥3 個團隊話用緊或者試緊。
**收手或者轉向嘅訊號：** stars 有但冇人開 issue（即係「睇完覺得型，但冇人用」），或者反應集中喺 operator console（咁即係需求其實喺另一邊）。

## 8. 未決定
- **之後點收錢**：pro component（WhyAccess、audit）、托管 Directory 或者 sync 服務、幫導入 OpenFGA 嘅團隊做 consulting
