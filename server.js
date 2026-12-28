const express = require('express');
const TelegramBot = require('node-telegram-bot-api');
const path = require('path');

const token = process.env.BOT_TOKEN;
const appUrl = process.env.APP_URL;

const bot = new TelegramBot(token, { polling: true });
const app = express();

app.use(express.static(path.join(__dirname, 'public')));

app.get('/photo/:fileId', async (req, res) => {
  try {
    const fileLink = await bot.getFileLink(req.params.fileId);
    const response = await fetch(fileLink);
    const buffer = await response.arrayBuffer();
    res.set('Content-Type', 'image/jpeg');
    res.send(Buffer.from(buffer));
  } catch (e) {
    res.status(404).send('Фото не найдено');
  }
});

// Старт бота или открытие пазла по ссылке от друга
bot.onText(/\/start(.*)/, (msg, match) => {
  const param = match[1].trim();
  
  // Если друг перешёл по ссылке с кодом фото
  if (param.startsWith('p_')) {
    const fileId = param.slice(2);
    const gameUrl = `${appUrl}/index.html?id=${fileId}`;
    return bot.sendMessage(msg.chat.id, '🎁 *Тебе прислали закрытое фото-сюрприз!*\n\nНажми кнопку ниже и собери пузырьки, чтобы увидеть снимок:', {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: '🫧 Собрать фото-пазл', web_app: { url: gameUrl } }]
        ]
      }
    });
  }

  bot.sendMessage(msg.chat.id, '📸 Отправь мне любое фото, и я превращу его в закрытый пазл-пузырьки для друга!');
});

// Когда ты отправляешь фото боту
bot.on('photo', (msg) => {
  const photos = msg.photo;
  const bestPhoto = photos[photos.length - 1];
  const fileId = bestPhoto.file_id;
  const shareLink = `https://t.me{fileId}`;

  bot.sendMessage(msg.chat.id, `🎁 *Фото-сюрприз готов!*\n\nПерешли это сообщение другу или отправь ему ссылку:\n${shareLink}`, {
    parse_mode: 'Markdown',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🫧 Открыть пазл по ссылке', url: shareLink }]
      ]
    }
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Сервер запущен на порту ${PORT}`);
});
