# LINE BOT 多使用者與群組記憶實作計劃

> 基於已完成的岡武郎 Bot（line-bot-okaburo），新增以下能力：
> 1. 多使用者各自獨立的對話記憶
> 2. 群組 Bot，支援 @ mention 觸發
> 3. 群組記憶與一對一記憶完全分開

---

## 目前狀態

| 功能 | 狀態 |
|------|------|
| 一對一對話 + AI 回應 | ✅ 完成 |
| 對話記憶（Upstash Redis） | ✅ 完成，但 key 未區分情境 |
| 多使用者隔離 | ⚠️ 用 userId 區分，但只處理一對一 |
| 群組 Bot | ❌ 未實作 |
| @ mention 偵測 | ❌ 未實作 |

目前 Redis key 格式：`history:${userId}`
需改為明確區分情境的格式（見 Phase 2）。

---

## 整體路線圖

```
Phase 1：LINE Developers Console 設定（10 分鐘）
    ↓
Phase 2：修改記憶 key 格式，正式支援多使用者（30 分鐘）
    ↓
Phase 3：加入群組事件處理 + @ mention 偵測（1 小時）
    ↓
Phase 4：群組記憶獨立儲存（30 分鐘）
    ↓
Phase 5：測試與驗證（30 分鐘）
```

---

## Phase 1：LINE Developers Console 設定
**預計時間：10 分鐘**

群組 Bot 需要在 Console 開啟對應權限：

1. 登入 LINE Developers Console
2. 進入 Messaging API 頁籤
3. 找到「Bot settings」區塊，確認以下設定：
   - **Allow bot to join group chats** → **Enabled**（允許 Bot 加入群組）
4. 確認 **Auto-reply messages** 仍為 **Disabled**

> 完成後，Bot 就可以被邀請進群組了。
> @ mention 的偵測邏輯由程式碼處理，不需要額外的 Console 設定。

---

## Phase 2：修改記憶 key 格式
**預計時間：30 分鐘**

### 2-1 現況問題

目前 key 格式 `history:${userId}` 沒有區分情境，若之後支援群組，同一個 userId 會混用一對一與群組的記憶。

### 2-2 新 key 格式

| 情境 | Redis Key 格式 | 說明 |
|------|---------------|------|
| 一對一 | `history:private:${userId}` | 每位使用者獨立 |
| 群組 | `history:group:${groupId}:${userId}` | 同一群組內每位成員也獨立 |

### 2-3 修改重點

```javascript
// 舊：
const history = await redis.get(`history:${userId}`) || [];
await redis.set(`history:${userId}`, updatedHistory);

// 新（一對一）：
const key = `history:private:${userId}`;
const history = await redis.get(key) || [];
await redis.set(key, updatedHistory);

// 新（群組）：
const key = `history:group:${groupId}:${userId}`;
const history = await redis.get(key) || [];
await redis.set(key, updatedHistory);
```

> ⚠️ 修改 key 格式後，舊的 `history:${userId}` 資料會失效（使用者歷史清空一次），這是正常的一次性代價。

---

## Phase 3：加入群組事件處理與 @ mention 偵測
**預計時間：1 小時**

### 3-1 LINE 群組事件的結構

當 Bot 在群組中收到訊息，`event.source` 會包含：

```javascript
event.source = {
  type: 'group',         // 'user'（一對一）或 'group'
  groupId: 'Cxxxx...',   // 群組 ID
  userId: 'Uxxxx...',    // 發話者的 userId
}
```

### 3-2 @ mention 偵測機制

LINE 在有人被 @ 時，會在 `event.message.mention` 提供被提及的對象：

```javascript
event.message = {
  type: 'text',
  text: '@岡武郎 你好',
  mention: {
    mentionees: [
      {
        index: 0,        // @ 符號在文字中的位置
        length: 4,       // 包含 @ 的長度
        userId: 'Uxxxx...', // 被 @ 的使用者 userId（Bot 的 userId）
        type: 'user'
      }
    ]
  }
}
```

### 3-3 取得 Bot 自己的 userId

偵測是否被 @ 時，需要知道 Bot 自己的 userId 來做比對：

```javascript
// 在程式啟動時取得 Bot 自己的 userId
let BOT_USER_ID = null;
async function initBotUserId() {
  const profile = await client.getBotInfo();
  BOT_USER_ID = profile.userId;
  console.log('Bot userId:', BOT_USER_ID);
}
initBotUserId();
```

### 3-4 @ mention 判斷邏輯

```javascript
function isMentioned(event) {
  const mention = event.message.mention;
  if (!mention || !mention.mentionees) return false;
  return mention.mentionees.some(
    (m) => m.type === 'user' && m.userId === BOT_USER_ID
  );
}
```

### 3-5 移除訊息中的 @ 標籤

使用者傳來的訊息包含 `@岡武郎`，要在送給 AI 前移除，避免影響語意：

```javascript
function cleanMessage(text, mention) {
  if (!mention || !mention.mentionees) return text;
  // 從後往前移除，避免 index 偏移
  let cleaned = text;
  const sorted = [...mention.mentionees].sort((a, b) => b.index - a.index);
  for (const m of sorted) {
    cleaned = cleaned.slice(0, m.index) + cleaned.slice(m.index + m.length);
  }
  return cleaned.trim();
}
```

---

## Phase 4：整合路由與群組記憶
**預計時間：30 分鐘**

### 4-1 Webhook 路由判斷邏輯

```
收到 event
    ↓
event.source.type === 'user'？
    ├── 是 → 一對一處理（直接回應）
    └── 否 → 群組處理
              ↓
         isMentioned(event)？
              ├── 是 → 移除 @標籤，送給 AI，用群組 key 存記憶
              └── 否 → 忽略（不回應）
```

### 4-2 修改後的 handleMessage 架構

```javascript
app.post('/webhook', line.middleware(config), async (req, res) => {
  const events = req.body.events;
  for (const event of events) {
    if (event.type !== 'message' || event.message.type !== 'text') continue;

    if (event.source.type === 'user') {
      // 一對一對話
      await handlePrivateMessage(event);
    } else if (event.source.type === 'group') {
      // 群組對話，只在被 @ 時回應
      if (isMentioned(event)) {
        await handleGroupMessage(event);
      }
    }
  }
  res.status(200).end();
});
```

### 4-3 兩個獨立的處理函式

| 函式 | 觸發情境 | Redis Key |
|------|---------|-----------|
| `handlePrivateMessage(event)` | 一對一訊息 | `history:private:${userId}` |
| `handleGroupMessage(event)` | 群組中被 @ | `history:group:${groupId}:${userId}` |

兩個函式除了 key 和訊息清理不同，AI 呼叫邏輯完全相同。

---

## Phase 5：測試與驗證
**預計時間：30 分鐘**

### 5-1 測試清單

**一對一測試：**
- [ ] 傳訊息，確認岡武郎正常回應
- [ ] 連續對話，確認記得上文
- [ ] 確認 Redis key 格式為 `history:private:Uxxxx`

**群組測試：**
- [ ] 將 Bot 加入測試群組
- [ ] 直接傳訊息（不 @），確認 Bot **不回應**
- [ ] `@岡武郎 你好`，確認 Bot **有回應**
- [ ] 確認回應中不含 `@岡武郎` 字樣
- [ ] 連續在群組 @ Bot 對話，確認記得上文
- [ ] 確認 Redis key 格式為 `history:group:Cxxxx:Uxxxx`

**記憶隔離測試：**
- [ ] 在一對一說一件事（例如：「我喜歡吃火鍋」）
- [ ] 在群組問 Bot（例如：「我喜歡吃什麼？」）
- [ ] 確認群組中的岡武郎**不知道**一對一說過的事

---

## 實作踩坑記錄

### 坑 1：Vercel Serverless 冷啟動時不能呼叫外部 API

**症狀：** Bot 在群組中完全不回應，Vercel Logs 出現：
```
取得 Bot userId 失敗: TypeError: fetch failed ... write ETIMEDOUT
```

**原因：** 原本設計在模組啟動時就呼叫 `getBotInfo()` 取得 Bot 的 userId：
```javascript
// ❌ 錯誤做法：模組載入時呼叫外部 API
let BOT_USER_ID = null;
async function initBotUserId() {
  const info = await client.getBotInfo();  // Vercel 冷啟動時網路尚未就緒，ETIMEDOUT
  BOT_USER_ID = info.userId;
}
initBotUserId();  // 這裡失敗 → BOT_USER_ID 永遠是 null → mention 比對永遠 false
```

Vercel Serverless Function 在冷啟動階段，外部網路連線尚未就緒，此時呼叫 LINE API 會 timeout。

**解法：改成懶加載，收到請求時才呼叫，之後快取：**
```javascript
// ✅ 正確做法：懶加載
let BOT_USER_ID = null;
async function getBotUserId() {
  if (!BOT_USER_ID) {
    const info = await client.getBotInfo();
    BOT_USER_ID = info.userId;
  }
  return BOT_USER_ID;
}

// isMentioned 改為 async，實際用到時才呼叫
async function isMentioned(event) {
  const mention = event.message.mention;
  if (mention && mention.mentionees) {
    const botId = await getBotUserId();  // 第一次請求時才抓，之後用快取
    return mention.mentionees.some((m) => m.type === 'user' && m.userId === botId);
  }
  return false;
}

// Webhook 裡記得加 await
if (await isMentioned(event)) { ... }
```

---

### 坑 2：Debug log 讓 Bug 消失，移除後又復發

**症狀：** 加了 debug logging 後重新部署，群組 @ 突然正常了。以為問題解決，移除 log 後又故障。

**原因：** 加 debug log 後重新部署剛好在網路穩定的時候觸發冷啟動，`initBotUserId()` 成功執行，`BOT_USER_ID` 被設定好了。移除 log 後又遇到冷啟動 timeout，`BOT_USER_ID` 又回到 null。

**教訓：** 若問題「加了 debug 就好、移除就壞」，通常是**時序問題（race condition）或初始化時機問題**，而不是 log 本身造成的差異。

---

## 注意事項

### Bot 被邀請進群組的事件
Bot 被加入群組時，會收到 `event.type === 'join'` 的事件，可選擇是否發送歡迎訊息：

```javascript
if (event.type === 'join' && event.source.type === 'group') {
  await client.replyMessage({
    replyToken: event.replyToken,
    messages: [{ type: 'text', text: '大家好！我是岡武郎，@ 我就可以和我聊天 😊' }],
  });
}
```

### @ mention 功能的 LINE 版本限制
`event.message.mention` 在較舊版本的 LINE 可能不存在，作為備用方案，可同時判斷訊息文字是否包含 Bot 名稱：

```javascript
function isMentioned(event) {
  const text = event.message.text || '';
  const mention = event.message.mention;

  // 優先用 mention 物件判斷
  if (mention && mention.mentionees) {
    return mention.mentionees.some(
      (m) => m.type === 'user' && m.userId === BOT_USER_ID
    );
  }

  // 備用：文字包含 Bot 名稱
  return text.includes('@岡武郎') || text.includes('@本壽岡武郎');
}
```
