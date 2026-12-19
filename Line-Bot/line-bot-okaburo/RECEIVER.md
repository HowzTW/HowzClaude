# 岡武郎私人驗圖服務

正式站入口 https://line-bot-okaburo.vercel.app/mcp 。不會呼叫 LINE、保存圖片或讀取聊天紀錄。原有 /webhook 獨立運行。

## 個人配對

在 Vercel Production 設定 OKABURO_OWNER_KEY（密碼管理器產生的獨立隨機密碼，至少 32 字元，標為 Sensitive），並重新部署。不要放到 Git、排程或對話。沿用 KV_REST_API_URL 和 KV_REST_API_TOKEN。若資料庫不可用，配對不會完成。

這是單一擁有者實作，僅接受 ChatGPT 官方 CIMD 用戶端、固定回呼及 S256 PKCE。只從自己發起的 ChatGPT 連線開啟配對頁，確認網址完全相符才輸入專用密碼。每次新配對會取代前一次。密碼只用於配對，不能直接操作 MCP。首次先用 check_connection 確認配對。若需驗圖，確認可信任的 ChatGPT 下載主機，再設定 OKABURO_FILE_HOST（精確主機名稱，不加協定與路徑），重新部署。禁止重新導向。

存取權杖有效 10 分鐘，更新權杖每次使用後輪替，閒置 30 天失效。Redis 只使用 okaburo:verify:v1: 命名空間，保存短期配對資料與權杖雜湊，並以單鍵原子操作進行更新。支援 /oauth/revoke。移除或更換專用密碼並重新部署會停用舊配對，勿恢復舊值。未配對前不要排定自動配送。

另保留外部簽發者模式。若未使用個人配對，需設定 OKABURO_ORIGIN、OKABURO_ISSUER、OKABURO_JWKS_URL、OKABURO_SUBJECT、OKABURO_FILE_HOST，正式站額外要求 OKABURO_ENABLE_OAUTH=true。建議一次只選用一種模式。

工具 verify_three_cards 接收 first、second、third 三個檔案物件。只接受 1536×2048、8 位元非交錯 RGB/RGBA PNG，每張不超過 10 MB。只回傳尺寸、大小與像素摘要。

## 驗證

使用 Node.js 22 或 24，執行 npm ci 和 npm test。測試使用暫時金鑰、模擬資料庫和下載，實際登入、更新、撤銷及排程需另外驗證。
