# ReBAC UI 開源項目計劃書

2026-12-03 · Samson

## 一句總結

整一套 open-source 嘅 share UI，俾用 OpenFGA 嘅 SaaS 團隊直接用，包括 share dialog、access list 同「點解佢有權」。8 個禮拜內知道有冇人要，先建立名聲，之後先諗收入。

點解係而家：OpenFGA 嘅 ListUsers API 已經推出，「邊個有權」呢類 UI 終於做得到；org 層面嘅 RBAC UI 已經有人做咗，但 resource 層面嘅 share UI 仲係空白。

## 市場空位

權限 engine 本身已經免費，空位喺 end user 用嘅 share UI。現有公司靠托管服務同 UI 收錢，而單靠 engine 好難賺：Aserto 2025 年收檔，Permify 2025 年 11 月賣咗俾 FusionAuth。

| 範疇 | 現況 | 有冇空位 |
| --- | --- | --- |
| 權限 engine | OpenFGA、SpiceDB、Cerbos 全部 Apache 2.0 免費 | 冇 |
| Org 層面 RBAC UI | [better-auth-ui](https://github.com/better-auth-ui/better-auth-ui) 已經有 custom role 編輯器，1.7k stars | 冇 |
| Operator admin console | 最少 8 個細 project，最多 25 stars，例如 [OpenFGA-Admin-UI](https://github.com/yehia2amer/OpenFGA-Admin-UI)、[spicedb-ui](https://github.com/mejaz/spicedb-ui) | 擠，唔做 |
| 可嵌入嘅 admin 面板 | [Canonical rebac-admin](https://github.com/canonical/rebac-admin)，每週約 765 下載，綁死 Canonical 嘅 design system | 細 |
| End-user share UI（ReBAC） | 冇搵到駁住 engine 嘅開源實作；WorkOS、Descope 有，但收費 | **有** |

需求訊號偏弱：痛點有人講（有 admin UI 嘅 README 寫每次改 model 都要重做 UI），但冇人明確開口要 share UI。所以第一版當實驗做。

## 目標同唔做嘅嘢

先建立名聲，再轉收入。名聲嘅意思係：OpenFGA 社群講起 share UI，第一個諗起呢個 project。

1. **名聲**：v0.1 推出後 30 日內達到「成功指標」嘅門檻
2. **收入**：證明有人用之後，先開收費部分（見「收入路線」）

**唔做：**

- Operator admin console、model 編輯器、tuple 瀏覽器（已經好擠）
- Login 同 identity（交俾 better-auth、Clerk 等）
- Org 層面 RBAC role 編輯器（better-auth-ui 已經做咗）
- React 以外嘅 framework

## 產品範圍

v0.1 只做三樣 UI 加一個 adapter，範圍鎖死，3 個禮拜內做得完。技術細節喺 [MVP-SPEC.md](MVP-SPEC.md)。

| 版本 | 內容 | 目的 |
| --- | --- | --- |
| v0.1 | `<ShareDialog>`、`<AccessList>`、`useCan` / `<Can>`、server handler、OpenFGA adapter、mini Drive demo | 驗證有冇人要 |
| v0.2 | `<WhyAccess>`（畫出點解佢有權）、AI agent 做 subject、SpiceDB adapter | 做出差異化 |
| 之後 | 申請權限同批核、有時限權限、audit log viewer | 收費候選 |

硬規矩：browser 永遠唔直接駁 OpenFGA。所有寫入經 server，先 check 權限、防止權限升級、唔准移除最後一個 owner。

## 時間線

```mermaid
flowchart LR
    A["v0.1 開發<br/>第 1–3 週<br/>ShareDialog、AccessList<br/>OpenFGA adapter<br/>mini Drive demo"]
    B["Launch<br/>第 4 週<br/>Show HN、X、r/reactjs<br/>OpenFGA 社群<br/>build in public"]
    C["觀察 30 日<br/>第 5–8 週<br/>答 issue、收 feedback<br/>寫兩篇技術文<br/>記錄 3 個指標"]
    G{"第 8 週<br/>評估"}
    P["做 v0.2<br/>WhyAccess、AI agent、SpiceDB"]
    F["收手或轉向<br/>例如轉做 operator console"]
    A --> B --> C --> G
    G -->|"過關：150 stars、5 個 issue、3 個團隊"| P
    G -->|唔過關| F
```

v0.1 開發 3 週、launch 1 週、觀察 4 週。第 8 週按成功指標決定做 v0.2 定收手。

## 推廣計劃

靠 demo 打頭陣，集中喺 OpenFGA 社群，再一個禮拜內同步喺幾個平台 launch。

- **Demo**：公開一個 mini Drive demo，可以一 click 切換身份睇權限點變；README 第一屏放 GIF
- **社群**：CNCF Slack #openfga 同 OpenFGA GitHub discussions；問 maintainer 可唔可以收錄落官方 community 頁
- **Launch 週**：Show HN、X、r/reactjs 同一個禮拜出
- **內容**：build in public，每週 post 一次進度；寫兩篇文：「點樣喺 OpenFGA 上面做 Google Docs 式 share」、「ReBAC UI 嘅 5 個坑」
- **better-auth 社群**：寫整合教學，identity 用 better-auth，權限用呢個 project

## 成功指標

Launch 後 30 日睇三個數，全部過門檻先做 v0.2。以下門檻係建議，可以再調。

| 指標 | 繼續 | 收手或轉向 |
| --- | --- | --- |
| GitHub stars | 150 以上 | 少過 50 |
| 外人開嘅 issue 或 PR | 5 個以上 | 0 個 |
| 話用緊或試緊嘅團隊 | 3 個以上 | 0 個 |

兩個要留意嘅訊號：stars 有但冇人開 issue，即係「睇完覺得型但冇人用」；反應集中喺 operator console，即係需求其實喺另一邊，要轉向。

## 收入路線

由易到難排，consulting 最快有錢，托管服務最後先做。

1. **Consulting 同導入服務**：幫用緊 OpenFGA 嘅團隊設計 model、駁 UI。名聲一出就做得，唔使等 product 成熟
2. **Pro components**：進階版 `<WhyAccess>`、audit log viewer、申請同批核權限流程，收一次性 license 或者年費
3. **托管服務**：托管 OpenFGA 加 UI。要 SOC2 同客信任，最遲做

## 風險同應對

最大風險係需求太細，所以用 30 日指標控制投入。

| 風險 | 應對 |
| --- | --- |
| 需求太細：OpenFGA 用戶比 better-auth 少 | 用「成功指標」決定去留；v0.2 加 SpiceDB adapter 擴大市場 |
| Okta（Auth0 FGA）自己出 UI | 做到唔綁任何 engine；快啲出，先佔社群位 |
| better-auth-ui 擴展到 ReBAC | 主動接觸佢哋做 integration，唔好正面競爭 |
| Part-time 做唔完 | v0.1 只做三樣 UI，其他一律推後 |
| 權限升級漏洞損名聲 | 所有寫入經 server check；edge case 全部寫測試 |

## 決定事項

帳號、license 同名都已經定咗。

| 項目 | 決定 |
| --- | --- |
| GitHub 帳號 | `samsonllam`（個人帳號，同 ODP、HE 嘅身份完全分開） |
| License | MIT：任何人都可以免費用、改、商用，只要保留版權聲明；作者唔負任何責任 |
| 名 | fgakit（npm package、@fgakit scope、GitHub 名、fgakit.dev、fgakit.com 喺 2026-12-03 check 過都未被用） |

**當時嘅名候選**（npm package 名已經 check 過係空嘅；.dev domain 同 npm org 未 check）：

| 名 | 意思 | npm |
| --- | --- | --- |
| fgakit | FGA（fine-grained authorization）嘅 UI kit，一睇就知做咩，易搜 | `fgakit` 空 |
| Canopy | 樹冠蓋住下面：folder 權限蓋落 doc，正正係權限繼承 | `canopyui` 空，`canopy` 已被用 |
| Kith | kith and kin，親友關係，即係 relationship-based | `kithui` 空，`kith` 已被用 |
| sharewell | share 得好，直白 | `sharewell` 空 |

唔好用「OpenFGA」做名，因為係 CNCF 管嘅 trademark。

## 來源

- [FusionAuth 收購 Permify（Built In）](https://builtin.com/articles/fusionauth-acquires-permify-20251125)
- [The final chapter for Aserto](https://www.aserto.com/blog/the-final-chapter-for-aserto)
- [better-auth-ui](https://github.com/better-auth-ui/better-auth-ui)
- [Canonical rebac-admin](https://github.com/canonical/rebac-admin)
- [OpenFGA-Admin-UI](https://github.com/yehia2amer/OpenFGA-Admin-UI)
- [spicedb-ui](https://github.com/mejaz/spicedb-ui)
- [SpiceDB admin dashboard issue #933](https://github.com/authzed/spicedb/issues/933)
- [OpenFGA ListUsers roadmap #16](https://github.com/openfga/roadmap/issues/16)
- [Descope Admin Widgets](https://docs.descope.com/widgets/admins)
- [WorkOS Users management widget](https://workos.com/blog/users-management-widget-customer-admins)
- Stars、下載數字同 npm 名嘅空閒狀態：2026-12-03 直接查 GitHub API 同 npm registry
