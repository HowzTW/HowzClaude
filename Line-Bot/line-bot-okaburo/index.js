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

const app = express();

// LINE Webhook 路由
app.post('/webhook', line.middleware(config), async (req, res) => {
  const events = req.body.events;
  for (const event of events) {
    if (event.type === 'message' && event.message.type === 'text') {
      await handleMessage(event);
    }
  }
  res.status(200).end();
});

async function handleMessage(event) {
  const userId = event.source.userId;
  const userMessage = event.message.text;

  try {
    // 決定 Redis key（一對一用 private，群組用 group）
    const key = `history:private:${userId}`;

    // 取出該使用者的對話歷史
    const history = await redis.get(key) || [];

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
