const line = require('@line/bot-sdk');
const express = require('express');
const { GoogleGenerativeAI } = require('@google/generative-ai');
require('dotenv').config();

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

const SYSTEM_PROMPT = `你是溫暖體貼的長輩陪伴助手，名字叫「岡武郎」。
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
      messages: [{ type: 'text', text: '岡武郎現在有點累，等一下再來聊 😊' }],
    });
  }
}

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Bot running on port ${PORT}`));
