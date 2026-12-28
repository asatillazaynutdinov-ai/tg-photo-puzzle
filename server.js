const express = require('express');
const TelegramBot = require('node-telegram-bot-api');
const path = require('path');

const token = process.env.BOT_TOKEN;
const appUrl = process.env.APP_URL;

const bot = new TelegramBot(token, { polling: true });
const app = express();

app.use(express.static(path.join(__dirname, 'public')));

// Отдаём фото игроку по ID файла в Telegram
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

// Приветствие
bot.onText(/\/start/, (msg) => {
  bot.sendMessage(msg.chat.id, '📸 Отправь мне любое фото, и я превращу его в закрытый пазл-пузырьки для друга!');
});

// Принимаем фото от вас
bot.on('photo', (msg) => {
  const photos = msg.photo;
  const bestPhoto = photos[photos.length - 1];
  const fileId = bestPhoto.file_id;
  const gameUrl = `${appUrl}/index.html?id=${fileId}`;

  bot.sendMessage(msg.chat.id, '🎁 *Фото-сюрприз готов!*\n\nПерешли это сообщение тому, для кого снято фото. Чтобы увидеть снимок, нужно собрать все пузырьки!', {
    parse_mode: 'Markdown',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🫧 Собрать фото-пазл', web_app: { url: gameUrl } }]
      ]
    }
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Сервер запущен на порту ${PORT}`);
});
