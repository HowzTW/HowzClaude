# 岡武郎三張小卡接收測試

在此目錄使用 Node.js 22 或 24 跑 npm ci 與 npm test。測試使用合成 PNG 和模擬下載，不必連接 LINE。

## 預覽環境

POST /mcp 是獨立的無狀態 JSON-RPC 測試入口。它不會啟動 LINE 或 Redis，也不會儲存檔案。原本的 /webhook 仍然存在，請勿將 LINE 指向預覽網址。

此服務只實作 OAuth 資源伺服器，不提供登入或簽發權杖。預設關閉。下列五項必須全部設定。Production 額外要求 OKABURO_ENABLE_OAUTH=true。未設定時允許 MCP 握手，工具清單為空，拒絕執行。

- OKABURO_ORIGIN 為固定的 HTTPS 服務來源，不含末尾斜線。權杖的 aud 必須包含此來源加 /mcp。
- OKABURO_ISSUER 為受信任的 OAuth 2.1 簽發者，需與 iss 完全一致。
- OKABURO_JWKS_URL 為該簽發者官方公布的 HTTPS 公鑰位置。
- OKABURO_SUBJECT 限定唯一使用者的穩定 sub，勿使用電子郵件替代。
- OKABURO_FILE_HOST 填入經確認的 ChatGPT 檔案下載主機名稱，限單一可信公開網域，不加協定、路徑或萬用字元。不接受重新導向。

工具 verify_three_cards 的 first、second、third 都是 openai/fileParams 檔案物件。每個物件含 file_id、download_url，可附 file_name、mime_type。不要把網址寫入紀錄。只接受 1536×2048、8 位元、非交錯 RGB 或 RGBA PNG，每張最多 10,000,000 位元組。依序取圖，總下載逾時 20 秒。回傳每張的寬、高、檔案位元組數及 RGBA 像素 SHA-256，三張像素須不同。

GET /.well-known/oauth-protected-resource/mcp 提供探索資料。權杖須有 cards:verify 範圍、iat 及 exp，限 RS256 或 ES256，最長接受簽發後一小時。只接受服務端 POST 與 JSON 回應。舊的 OKABURO_TEST_TOKEN 已停用。

Vercel 預覽部署保護獨立於 OAuth。若出現 Protected deployment，請求尚未到達上述路由。不要將保護密鑰放在 URL、Git 或對話中。啟用前確認受保護站點的授權通道、ChatGPT 重新授權與下載主機。測試使用臨時金鑰和模擬下載，不代表外部授權完成。
 
/card-test 是獨立限時傳輸測試。只認測試程序持有的臨時私鑰所簽署的請求，驗證後回傳 PNG 尺寸與雜湊，不儲存內容、不呼叫 LINE。測試結束後移除此路由。
