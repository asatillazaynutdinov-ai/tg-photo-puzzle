const express = require('express');
const TelegramBot = require('node-telegram-bot-api');
const path = require('path');

const token = process.env.BOT_TOKEN;
const appUrl = process.env.APP_URL;

const bot = new TelegramBot(token, { polling: true });
const app = express();

// Храним фото под короткими номерами
const photosMap = {};
let counter = 1;

app.use(express.static(path.join(__dirname, 'public')));

app.get('/photo/:shortId', async (req, res) => {
  try {
    const fileId = photosMap[req.params.shortId];
    if (!fileId) return res.status(404).send('Фото устарело');
    const fileLink = await bot.getFileLink(fileId);
    const response = await fetch(fileLink);
    const buffer = await response.arrayBuffer();
    res.set('Content-Type', 'image/jpeg');
    res.send(Buffer.from(buffer));
  } catch (e) {
    res.status(404).send('Ошибка загрузки');
  }
});

bot.onText(/\/start(.*)/, (msg, match) => {
  const param = match[1].trim();

  if (param.startsWith('p_')) {
    const shortId = param.slice(2);
    const gameUrl = appUrl + '/index.html?id=' + shortId;
    return bot.sendMessage(msg.chat.id, '🎁 Тебе прислали закрытое фото-сюрприз!\n\nНажми кнопку ниже и собери пузырьки, чтобы увидеть снимок:', {
      reply_markup: {
        inline_keyboard: [
          [{ text: '🫧 Собрать фото-пазл', web_app: { url: gameUrl } }]
        ]
      }
    });
  }

  bot.sendMessage(msg.chat.id, '📸 Отправь мне любое фото, и я превращу его в закрытый пазл-пузырьки для друга!');
});

bot.on('photo', (msg) => {
  const photos = msg.photo;
  const bestPhoto = photos[photos.length - 1];
  const shortId = String(counter++);
  photosMap[shortId] = bestPhoto.file_id;

  const botLink = 'https://' + 't.me/' + 'my_photo_puzirki_bot?start=p_' + shortId;

  bot.sendMessage(msg.chat.id, '🎁 Фото-сюрприз готов!\n\nПерешли это сообщение другу или отправь ему ссылку:\n' + botLink, {
    reply_markup: {
      inline_keyboard: [
        [{ text: '🫧 Открыть пазл по ссылке', url: botLink }]
      ]
    }
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log('Сервер запущен на порту ' + PORT);
});
