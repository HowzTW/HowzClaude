# LINE BOT 實作執行計劃

> 專為零經驗開發者設計，從環境準備到完成「長輩閒聊陪伴 Bot」逐步實作。  
> 預計總時間：**5–8 小時**（可分多天完成）

---

## 🗺️ 整體路線圖

```
Phase 1：準備工具帳號（1 小時）
    ↓
Phase 2：建立 LINE Bot 頻道（30 分鐘）
    ↓
Phase 3：取得 AI API Key（15 分鐘）
    ↓
Phase 4：寫第一個 Webhook（1.5 小時）
    ↓
Phase 5：串接 AI 模型（1 小時）
    ↓
Phase 6：部署上線（1 小時）
    ↓
Phase 7：測試與調整（30 分鐘）
    ↓
Phase 8：加入對話記憶（選做，1–2 小時）
```

---

## Phase 1：準備工具與帳號
**預計時間：1 小時**

### 1-1 註冊必要帳號
- [ ] **GitHub**：https://github.com（用來存放程式碼）
- [ ] **Vercel**：https://vercel.com（用 GitHub 帳號登入即可）
- [ ] **LINE Developers**：https://developers.line.biz（用一般 LINE 帳號登入）
- [ ] **Google AI Studio**：https://aistudio.google.com（用 Google 帳號登入）← 方案 A 使用
- [ ] **OpenRouter**：https://openrouter.ai（用 Google 或 GitHub 帳號登入）← 方案 B 使用

### 1-2 安裝開發工具（在 MacBook 上）
```bash
# 安裝 Node.js（建議 v20 以上）
# 前往 https://nodejs.org 下載 LTS 版本安裝

# 確認安裝成功
node -v
npm -v
```

### 1-3 安裝 VS Code（如果還沒有）
前往 https://code.visualstudio.com 下載安裝。

---

## Phase 2：建立 LINE Bot 頻道
**預計時間：30 分鐘**

### 2-1 建立 Provider
1. 登入 LINE Developers Console：https://developers.line.biz
2. 點選「Create a new provider」，輸入名稱（例如：`橘子蘋果`）

### 2-2 建立 LINE Official Account（新流程）

> ⚠️ LINE 已改版，**無法直接**在 Developer Console 建立 Messaging API channel。  
> 需先建立 LINE Official Account，系統才會自動產生對應的 Messaging API channel。

1. 在 Developer Console 點選「Create a new channel」後，會看到提示頁面
2. 點選綠色按鈕 **「Create a LINE Official Account」**（會跳到外部網站）
3. 填寫 Official Account 資料：
   - 帳號名稱：`小橘` 或你想要的 Bot 名稱
   - 業種：選任意即可（例如「個人」）
4. 送出後，LINE Official Account 建立完成
5. 回到 LINE Developers Console，左側 Provider 底下會**自動出現**對應的 Messaging API channel

```
建立 LINE Official Account
    ↓
回到 LINE Developers Console
    ↓
Provider 底下自動出現 Messaging API channel
```

### 2-3 取得必要金鑰
點進自動產生的 Messaging API channel，記錄以下兩個重要資訊：

| 資訊 | 位置 | 用途 |
|------|------|------|
| **Channel Secret** | Basic settings 頁籤 | 驗證 LINE 請求真實性 |
| **Channel Access Token** | Messaging API 頁籤 → 最下方 Issue | 呼叫 LINE API |

> ⚠️ 這兩個值要妥善保存，不要公開或放進程式碼裡

### 2-4 設定 Bot 基本行為
在 Messaging API 頁籤：
- [ ] Auto-reply messages → **Disabled**（關閉預設自動回覆）
- [ ] Greeting messages → **Disabled**（關閉預設問候語）

---

## Phase 3：取得 AI API Key
**預計時間：15 分鐘**

選擇以下其中一個方案，或兩個都申請方便切換：

### 方案 A：Google AI Studio（Gemini 2.5 Flash）
1. 前往 https://aistudio.google.com
2. 點選左側「Get API key」
3. 點選「Create API key」
4. 複製並妥善保存這個 Key

> 免費額度：Gemini 2.5 Flash，每天 250 次請求，對長輩 Bot 夠用。  
> 超過額度回傳 429 錯誤，Bot 停止回應，**不會自動收費**。

### 方案 B：OpenRouter（NVIDIA Nemotron 免費模型）
1. 前往 https://openrouter.ai，用 Google 或 GitHub 帳號登入
2. 點選右上角頭像 → 「API Keys」
3. 點選「Create Key」，輸入名稱（例如：`line-bot`）
4. 複製並妥善保存這個 Key

> 免費模型推薦：`nvidia/nemotron-3-super-120b-a12b:free`（120B 參數，推理強）  
> 完全免費，但繁體中文品質略遜於 Gemini，有 rate limit 但個人使用通常夠用。

### 兩個方案比較

| | 方案 A：Google AI Studio | 方案 B：OpenRouter Nemotron |
|---|---|---|
| 費用 | 免費（有每日上限） | 完全免費 |
| 繁中品質 | ⭐⭐⭐⭐ 很好 | ⭐⭐⭐ 普通 |
| 需要信用卡 | 不需要（免費方案） | 不需要 |
| API 格式 | Google 專屬 SDK | OpenAI 相容格式 |
| **建議** | 優先使用 | 備用或測試用 |

---

## Phase 4：建立第一個 Webhook 專案
**預計時間：1.5 小時**

### 4-1 建立專案資料夾
```bash
mkdir line-bot-okaburo
cd line-bot-okaburo
npm init -y
npm install @line/bot-sdk express dotenv
```

### 4-2 建立環境變數檔案
建立 `.env` 檔案（**絕對不要上傳到 GitHub**）：
```
LINE_CHANNEL_SECRET=你的_Channel_Secret
LINE_CHANNEL_ACCESS_TOKEN=你的_Channel_Access_Token

# 方案 A：Google AI Studio
GEMINI_API_KEY=你的_Gemini_API_Key

# 方案 B：OpenRouter
OPENROUTER_API_KEY=你的_OpenRouter_API_Key
```

> 兩個 Key 可以同時放，Phase 5 再決定要用哪個。

### 4-3 建立 `.gitignore` 檔案
```
node_modules
.env
```

### 4-4 建立主程式 `index.js`
```javascript
const line = require('@line/bot-sdk');
const express = require('express');
require('dotenv').config();

const config = {
  channelSecret: process.env.LINE_CHANNEL_SECRET,
  channelAccessToken: process.env.LINE_CHANNEL_ACCESS_TOKEN,
};

const client = new line.messagingApi.MessagingApiClient({
  channelAccessToken: config.channelAccessToken,
});

const app = express();

// LINE Webhook 路由
app.post('/webhook', line.middleware(config), async (req, res) => {
  res.status(200).end(); // 先回應 LINE 避免 timeout

  const events = req.body.events;
  for (const event of events) {
    if (event.type === 'message' && event.message.type === 'text') {
      await handleMessage(event);
    }
  }
});

async function handleMessage(event) {
  const userMessage = event.message.text;

  // 先用固定回覆測試
  await client.replyMessage({
    replyToken: event.replyToken,
    messages: [{ type: 'text', text: `你說了：${userMessage}` }],
  });
}

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Bot running on port ${PORT}`));
```

### 4-5 本地測試
```bash
node index.js
# 看到 "Bot running on port 3000" 表示成功
```

---

## Phase 5：串接 AI 模型
**預計時間：1 小時**

選擇方案 A 或方案 B 擇一實作，兩者只有這個 Phase 不同，其餘程式碼完全一樣。

---

### ✅ 方案 A：Google AI Studio（Gemini 2.5 Flash）

#### 5A-1 安裝 Gemini SDK
```bash
npm install @google/generative-ai
```

#### 5A-2 修改 `index.js`，加入 AI 回應

在檔案最上方加入：
```javascript
const { GoogleGenerativeAI } = require('@google/generative-ai');

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

const SYSTEM_PROMPT = `你是溫暖體貼的長輩陪伴助手，名字叫「小橘」。
請用簡短、親切的繁體中文回覆。
每次回覆不超過 100 字。
遇到醫療問題要建議就醫，不要自行診斷。
不要回答政治或爭議性話題。`;
```

將 `handleMessage` 函式替換為：
```javascript
async function handleMessage(event) {
  const userMessage = event.message.text;

  try {
    const model = genAI.getGenerativeModel({ model: 'gemini-2.5-flash' });

    const result = await model.generateContent({
      systemInstruction: SYSTEM_PROMPT,
      contents: [{ role: 'user', parts: [{ text: userMessage }] }],
    });

    const aiReply = result.response.text();

    await client.replyMessage({
      replyToken: event.replyToken,
      messages: [{ type: 'text', text: aiReply }],
    });

  } catch (error) {
    console.error('AI 回應錯誤:', error);
    await client.replyMessage({
      replyToken: event.replyToken,
      messages: [{ type: 'text', text: '小橘現在有點累，等一下再來聊 😊' }],
    });
  }
}
```

---

### ✅ 方案 B：OpenRouter（NVIDIA Nemotron 免費模型）

OpenRouter 使用 **OpenAI 相容格式**，不需要安裝額外 SDK，直接用 `fetch` 呼叫即可。

#### 5B-1 不需要安裝額外套件
`fetch` 在 Node.js v18 以上已內建，無需額外安裝。

#### 5B-2 修改 `index.js`，加入 AI 回應

在檔案最上方加入：
```javascript
const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY;
const OPENROUTER_MODEL = 'nvidia/nemotron-3-super-120b-a12b:free';

const SYSTEM_PROMPT = `你是溫暖體貼的長輩陪伴助手，名字叫「小橘」。
請用簡短、親切的繁體中文回覆。
每次回覆不超過 100 字。
遇到醫療問題要建議就醫，不要自行診斷。
不要回答政治或爭議性話題。`;
```

將 `handleMessage` 函式替換為：
```javascript
async function handleMessage(event) {
  const userMessage = event.message.text;

  try {
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${OPENROUTER_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: OPENROUTER_MODEL,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userMessage },
        ],
      }),
    });

    const data = await response.json();
    const aiReply = data.choices[0].message.content;

    await client.replyMessage({
      replyToken: event.replyToken,
      messages: [{ type: 'text', text: aiReply }],
    });

  } catch (error) {
    console.error('AI 回應錯誤:', error);
    await client.replyMessage({
      replyToken: event.replyToken,
      messages: [{ type: 'text', text: '小橘現在有點累，等一下再來聊 😊' }],
    });
  }
}
```

#### 5B-3 更換模型只需改一行
日後想換其他免費模型，只需修改 `OPENROUTER_MODEL` 這行：
```javascript
// 可選的其他免費模型
const OPENROUTER_MODEL = 'nvidia/nemotron-nano-9b-v2:free';       // 較輕量
const OPENROUTER_MODEL = 'nvidia/nemotron-3-nano-30b-a3b:free';   // 中型
const OPENROUTER_MODEL = 'google/gemma-3-27b-it:free';            // Google Gemma，繁中較好
```

---

## Phase 6：部署到 Vercel 上線
**預計時間：1 小時**

### 6-1 建立 `vercel.json` 設定檔
```json
{
  "version": 2,
  "builds": [{ "src": "index.js", "use": "@vercel/node" }],
  "routes": [{ "src": "/(.*)", "dest": "index.js" }]
}
```

### 6-2 上傳到 GitHub
```bash
git init
git add .
git commit -m "first commit"
git branch -M main
git remote add origin https://github.com/你的帳號/line-bot-okaburo.git
git push -u origin main
```

### 6-3 在 Vercel 部署
1. 登入 https://vercel.com
2. 點選「Add New Project」→ 選你的 GitHub repo
3. 點選「Environment Variables」，根據選用的方案加入環境變數：
   - `LINE_CHANNEL_SECRET`（必填）
   - `LINE_CHANNEL_ACCESS_TOKEN`（必填）
   - `GEMINI_API_KEY`（方案 A 填）
   - `OPENROUTER_API_KEY`（方案 B 填）
4. 點選「Deploy」

部署完成後會得到一個網址，例如：
`https://line-bot-okaburo.vercel.app`

### 6-4 設定 LINE Webhook URL
1. 回到 LINE Developers Console
2. Messaging API 頁籤 → Webhook settings
3. Webhook URL 填入：`https://line-bot-okaburo.vercel.app/webhook`
4. 點選「Verify」確認連線成功
5. 開啟「Use webhook」開關

---

## Phase 7：測試與調整
**預計時間：30 分鐘**

### 7-1 掃描 QR Code 加 Bot 好友
在 LINE Developers Console → Messaging API 頁籤，找到 Bot 的 QR Code，用手機掃描加入好友。

### 7-2 測試對話
傳送幾個測試訊息：
- [ ] 「你好」
- [ ] 「今天天氣怎樣」
- [ ] 「我肚子不舒服」（確認 Bot 不會自行診斷）
- [ ] 「你是誰」

### 7-3 調整 System Prompt
根據實際回應效果，調整 `SYSTEM_PROMPT` 內容，重新 commit 推上 GitHub，Vercel 會自動重新部署。

---

## Phase 8：加入對話記憶（選做）
**預計時間：1–2 小時**

### 8-1 建立 Upstash Redis 資料庫
> ⚠️ Vercel 已下架內建 KV，現改由 Marketplace 的 Upstash 提供相同功能。

1. 在 Vercel 專案頁面 → 點選「Storage」
2. 在 Marketplace 區塊選「**Upstash**」→ 點選「Create」
3. 選擇「**Redis**」，建立資料庫（選免費方案）
4. 連結到你的專案，Vercel 會自動加入 `KV_REST_API_URL` 和 `KV_REST_API_TOKEN` 環境變數

### 8-2 安裝 Upstash Redis 套件
```bash
npm install @upstash/redis
```

### 8-3 修改程式碼加入記憶功能
在檔案最上方加入：
```javascript
const { Redis } = require('@upstash/redis');

const redis = new Redis({
  url: process.env.KV_REST_API_URL,
  token: process.env.KV_REST_API_TOKEN,
});
```

將 `handleMessage` 函式替換為：
```javascript
async function handleMessage(event) {
  const userId = event.source.userId;
  const userMessage = event.message.text;

  // 取出該使用者的對話歷史
  const history = await redis.get(`history:${userId}`) || [];

  // 組合訊息
  const contents = [
    ...history,
    { role: 'user', parts: [{ text: userMessage }] },
  ];

  const model = genAI.getGenerativeModel({ model: 'gemini-2.5-flash' });
  const result = await model.generateContent({
    systemInstruction: SYSTEM_PROMPT,
    contents,
  });

  const aiReply = result.response.text();

  // 更新歷史（只保留最近 10 則）
  const updatedHistory = [
    ...contents,
    { role: 'model', parts: [{ text: aiReply }] },
  ].slice(-10);

  await redis.set(`history:${userId}`, updatedHistory);

  await client.replyMessage({
    replyToken: event.replyToken,
    messages: [{ type: 'text', text: aiReply }],
  });
}
```

---

## 常見問題排解

| 問題 | 可能原因 | 解法 |
|------|----------|------|
| Webhook Verify 失敗 | URL 不對或服務未啟動 | 確認 Vercel 部署成功、URL 正確 |
| Bot 沒有回應 | 環境變數沒設定 | 檢查 Vercel 的 Environment Variables |
| AI 回應錯誤（方案 A） | Gemini API Key 錯誤或額度用完 | 確認 Key 正確；額度用完等隔天重置 |
| AI 回應錯誤（方案 B） | OpenRouter API Key 錯誤或 rate limit | 確認 Key 正確；稍等再試 |
| 回應很慢 | Vercel 免費版冷啟動 | 正常現象，付費版可改善 |
| 對話記憶失效 | Upstash 環境變數未設定 | 確認 Vercel 有 `KV_REST_API_URL` 和 `KV_REST_API_TOKEN` |

---

## 完成後的下一步

當基本版 Bot 跑起來後，可以繼續擴充：

- **加入天氣推播**：串接 Open-Meteo API + Vercel Cron Jobs
- **加入吃藥提醒**：設定每天固定時間推播
- **優化 System Prompt**：讓 Bot 更有個性
- **加入錯誤監控**：使用 Vercel Analytics 監控使用狀況

---

## 參考資源

- LINE Developers 文件：https://developers.line.biz/en/docs/messaging-api/
- Google Gemini API 文件：https://ai.google.dev/gemini-api/docs
- OpenRouter 文件：https://openrouter.ai/docs
- OpenRouter NVIDIA 模型列表：https://openrouter.ai/nvidia
- Vercel 部署文件：https://vercel.com/docs
- Open-Meteo 天氣 API：https://open-meteo.com
