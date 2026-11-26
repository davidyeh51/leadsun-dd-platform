# 決策暨行動方案追蹤平台 — 會議簡報與跨專案擴充作業指南

本平台採用**「可擴充雙軌驅動架構（`data/hub.json` 靜態結構 ＋ Supabase `ls_dd_meetings` 雲端資料表）」**，讓事業部總監與團隊成員在後續召開各次專案會議（如 `M02`、`M03`）或接管新複合光伏專案時，無須改寫首頁程式碼即可一鍵掛載新簡報並納入全域關鍵字檢索。

---

## 一、標準目錄結構

```text
leadsun-dd-platform/
├── index.html                        # 決策暨行動方案追蹤平台主控台（含 60 天金鑰門禁）
├── data/
│   ├── hub.json                      # 預設會議清單、18 筆土地實查、報價結構與預設行動方案
│   └── search-index.json             # 跨簡報頁碼、土地地號、合約條次之全域關鍵字索引
├── decks/
│   ├── m01-leadsun-qigu-dd.html      # M01：台南七股麗升 20MW 移交盡職調查 10 分鐘簡報（16 頁）
│   └── m02-xxxx.html                 # 後續新增之各次會議麥肯錫 10 分鐘簡報
├── assets/
│   ├── css/
│   │   ├── portal.css                # 戰情平台視覺樣式（McKinsey Deep Navy 系統）
│   │   └── deck.css                  # 16:9 簡報檢視器與列印樣式
│   └── js/
│       ├── auth-gate.js              # 60 天強制輪替金鑰門禁與管理模組（首頁與簡報共用）
│       ├── portal.js                 # 首頁檢索、縮容模擬器、Supabase 即時追蹤與金鑰後台
│       └── deck.js                   # 10 分鐘計時器、三段式講稿抽屜、頁碼總覽與簡報內搜尋
└── supabase/
    └── schema.sql                    # PostgreSQL 資料表與 RLS 行級安全定義
```

---

## 二、新增各次會議簡報之兩種方式

### 方式 A：透過平台線上「＋ 登錄新會議簡報」直接掛載（最快）
1. 使用 **事業部總監（`OWNER`）** 或 **管理員（`ADMIN`）** 金鑰解鎖登入首頁。
2. 前往「**各次會議簡報庫**」區塊，點擊右上角「**＋ 登錄新會議簡報**」。
3. 填入會議編號（如 `M02`）、會議日期、會議標題、裁示狀態與簡報相對路徑（如 `decks/m02-permit-extension.html`），儲存後即刻寫入 Supabase `ls_dd_meetings` 並同步顯示於全體團隊首頁，同時自動納入全域關鍵字搜尋！

### 方式 B：新增 16 頁麥肯錫 HTML 簡報檔並更新檢索索引
1. 複製 `decks/m01-leadsun-qigu-dd.html` 為新檔（例如 `decks/m02-permit-extension.html`）。
2. 每頁 `<section class="slide">` 皆依麥肯錫無雜訊規範填寫：
   - `data-title`：一句話完整行動結論（Action Title）
   - `data-section`：章節名稱
   - `data-archetype`：對應 8 種無雜訊邏輯版型（如 `版型 5：麥肯錫論法`）
   - `data-pace`：建議講解秒數（全份合計控制在 10 分鐘＝600 秒）
   - `data-conclusion` / `data-detail` / `data-transition`：三段式講者備忘錄
   - 簡報內圖表一律使用高解析向量 `<svg>` 繪製，並確保全數使用繁體中文。
3. 於 `data/search-index.json` 附加新簡報各頁索引物件，推送至 `main` 分支後 GitHub Pages 即自動發布生效。

---

## 三、60 天金鑰管理與資安規範

1. **零明文金鑰原則**：前端程式碼與 GitHub 儲存庫**絕不儲存任何存取金鑰或 `service_role` 私鑰**，所有金鑰皆經隨機鹽值（16-byte Salt）＋ `SHA-256` 雜湊後存放於 `public.ls_dd_access_keys`。
2. **60 天強制輪替機制**：
   - 每把金鑰自簽發或輪替日起算 **60 天（1,440 小時）** 自動屆期鎖定。
   - 剩餘 **14 天內**，頂部導覽列與首頁將自動亮起琥珀色換發提醒橫幅。
   - 總監與團隊成員皆可點擊頂部「**🔄 更換 60 天金鑰**」自行輸入舊金鑰並換發新金鑰；總監亦可於「**🔑 金鑰管理中心**」頁籤統一為團隊成員簽發、換發、停用金鑰並查閱完整登入稽核軌跡。
