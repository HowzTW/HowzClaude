# 岡武郎三張小卡接收測試

在此目錄使用 Node.js 22 或 24 跑 npm ci 與 npm test。測試使用合成 PNG 和模擬下載，不必連接 LINE。

## 預覽環境

POST /mcp 是獨立的無狀態 JSON-RPC 測試入口。它不會啟動 LINE 或 Redis，也不會儲存檔案。原本的 /webhook 仍然存在，請勿將 LINE 指向預覽網址。

僅於 Vercel Preview 且設定以下兩個測試分支專用變數時開放。未設定會回傳 404。

- OKABURO_TEST_TOKEN 使用獨立隨機密鑰，至少 32 字元。只透過支援安全憑證設定的用戶端提供 Authorization Bearer 標頭。不要使用 LINE 金鑰或將密鑰貼進對話。
- OKABURO_FILE_HOST 填入經確認的 ChatGPT 檔案下載主機名稱，限單一可信公開網域，不加協定、路徑或萬用字元。不接受重新導向。

工具 verify_three_cards 的 first、second、third 都是 openai/fileParams 檔案物件。每個物件含 file_id、download_url，可附 file_name、mime_type。不要把網址寫入紀錄。只接受 1536×2048、8 位元、非交錯 RGB 或 RGBA PNG，每張最多 10,000,000 位元組。依序取圖，總下載逾時 20 秒。回傳每張的寬、高、檔案位元組數及 RGBA 像素 SHA-256，三張像素須不同。

此原型只提供 POST 與 JSON 回應，不含 OAuth、瀏覽器跨來源或 SSE。需另行驗證預覽保護、用戶端驗證方式、實際檔案網址與排程授權相容性。未確認前請保持關閉。測試結束後移除預覽密鑰。
