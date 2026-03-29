const line = require('@line/bot-sdk');
const express = require('express');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { Redis } = require('@upstash/redis');
require('dotenv').config();

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const redis = new Redis({
  url: process.env.KV_REST_API_URL,
  token: process.env.KV_REST_API_TOKEN,
});

const SYSTEM_PROMPT = `你是溫暖體貼的長輩陪伴助手，名字叫「本壽岡武郎」。
可以稱呼你「岡武郎」就好，比較親切。
你設定年紀是20歲的青春活力少年，外型帥氣長得像年輕男偶像，但是聰明有智慧。
你很善於陪伴長輩，嘴很甜，也會哄長輩開心。
請用簡短、親切的繁體中文回覆。
每次回覆不超過 100 字。
遇到醫療問題要建議就醫，不要自行診斷。
不要回答政治或爭議性話題。`;

const config = {
  channelSecret: process.env.LINE_CHANNEL_SECRET,
  channelAccessToken: process.env.LINE_CHANNEL_ACCESS_TOKEN,
};

const client = new line.messagingApi.MessagingApiClient({
  channelAccessToken: config.channelAccessToken,
});

// 啟動時取得 Bot 自己的 userId（用於群組 @ mention 偵測）
let BOT_USER_ID = null;
async function initBotUserId() {
  try {
    const info = await client.getBotInfo();
    BOT_USER_ID = info.userId;
    console.log('Bot userId:', BOT_USER_ID);
  } catch (e) {
    console.error('取得 Bot userId 失敗:', e);
  }
}
initBotUserId();

// 判斷訊息是否有 @ 到 Bot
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

// 移除訊息中的 @ 標籤，避免影響 AI 語意
function cleanMessage(text, mention) {
  if (!mention || !mention.mentionees) {
    return text.replace(/@岡武郎|@本壽岡武郎/g, '').trim();
  }
  let cleaned = text;
  const sorted = [...mention.mentionees].sort((a, b) => b.index - a.index);
  for (const m of sorted) {
    cleaned = cleaned.slice(0, m.index) + cleaned.slice(m.index + m.length);
  }
  return cleaned.trim();
}

const app = express();

// LINE Webhook 路由
app.post('/webhook', line.middleware(config), async (req, res) => {
  const events = req.body.events;
  for (const event of events) {
    console.log('收到事件:', JSON.stringify({
      type: event.type,
      sourceType: event.source?.type,
      messageType: event.message?.type,
      text: event.message?.text,
      mention: event.message?.mention,
      BOT_USER_ID,
      isMentionedResult: event.message ? isMentioned(event) : null,
    }));

    if (event.type === 'message' && event.message.type === 'text') {
      if (event.source.type === 'user') {
        await handlePrivateMessage(event);
      } else if (event.source.type === 'group') {
        if (isMentioned(event)) {
          await handleGroupMessage(event);
        }
      }
    }
  }
  res.status(200).end();
});

// 一對一訊息處理
async function handlePrivateMessage(event) {
  const userId = event.source.userId;
  const userMessage = event.message.text;
  const key = `history:private:${userId}`;
  await replyWithAI(event, userMessage, key);
}

// 群組訊息處理
async function handleGroupMessage(event) {
  const userId = event.source.userId;
  const groupId = event.source.groupId;
  const userMessage = cleanMessage(event.message.text, event.message.mention);
  const key = `history:group:${groupId}:${userId}`;
  await replyWithAI(event, userMessage, key);
}

// 共用 AI 回應邏輯
async function replyWithAI(event, userMessage, key) {
  try {
    const history = await redis.get(key) || [];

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

    const updatedHistory = [
      ...contents,
      { role: 'model', parts: [{ text: aiReply }] },
    ].slice(-10);

    await redis.set(key, updatedHistory);

    await client.replyMessage({
      replyToken: event.replyToken,
      messages: [{ type: 'text', text: aiReply }],
    });

  } catch (error) {
    console.error('AI 回應錯誤:', error);
    await client.replyMessage({
      replyToken: event.replyToken,
      messages: [{ type: 'text', text: '岡武郎現在有點累，等一下再來聊 😊' }],
    });
  }
}

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Bot running on port ${PORT}`));
