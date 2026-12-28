const express = require('express');
const TelegramBot = require('node-telegram-bot-api');
const path = require('path');

const token = process.env.BOT_TOKEN;
const appUrl = process.env.APP_URL;

const bot = new TelegramBot(token, { polling: true });
const app = express();

const photosMap = {};
const userDrafts = {};
let counter = 1;

app.use(express.static(path.join(__dirname, 'public')));

// Отдаём 1-е фото (обложку для сборки)
app.get('/photo1/:shortId', async (req, res) => {
  try {
    const item = photosMap[req.params.shortId];
    if (!item) return res.status(404).send('Фото устарело');
    const fileLink = await bot.getFileLink(item.file1);
    const response = await fetch(fileLink);
    const buffer = await response.arrayBuffer();
    res.set('Content-Type', 'image/jpeg');
    res.send(Buffer.from(buffer));
  } catch (e) {
    res.status(404).send('Ошибка');
  }
});

// Отдаём 2-е фото (настоящий сюрприз)
app.get('/photo2/:shortId', async (req, res) => {
  try {
    const item = photosMap[req.params.shortId];
    if (!item) return res.status(404).send('Фото устарело');
    const targetFile = item.file2 || item.file1;
    const fileLink = await bot.getFileLink(targetFile);
    const response = await fetch(fileLink);
    const buffer = await response.arrayBuffer();
    res.set('Content-Type', 'image/jpeg');
    res.send(Buffer.from(buffer));
  } catch (e) {
    res.status(404).send('Ошибка');
  }
});

bot.onText(/\/start(.*)/, (msg, match) => {
  const param = match[1].trim();

  if (param.startsWith('p_')) {
    const parts = param.slice(2).split('_');
    const shortId = parts[0];
    const mode = parts[1] || '20';
    const gameUrl = appUrl + '/index.html?id=' + shortId + '&mode=' + mode;

    return bot.sendMessage(msg.chat.id, '🎁 *Тебе прислали фото-сюрприз с секретом!*\n\nСобери мозаику, чтобы узнать, что прячется внутри:', {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: '🧩 Собрать мозаику', web_app: { url: gameUrl } }]
        ]
      }
    });
  }

  delete userDrafts[msg.chat.id];
  bot.sendMessage(msg.chat.id, '📸 Отправь мне **1-е фото** (то, которое друг будет собирать в мозаике)!', { parse_mode: 'Markdown' });
});

// Принимаем 1-е и 2-е фото по очереди
bot.on('photo', (msg) => {
  const chatId = msg.chat.id;
  const photos = msg.photo;
  const bestPhoto = photos[photos.length - 1];

  // Если 1-го фото ещё нет — сохраняем его и просим 2-е
  if (!userDrafts[chatId]) {
    userDrafts[chatId] = { file1: bestPhoto.file_id };
    return bot.sendMessage(chatId, '✅ **1-е фото (обложка) принято!**\n\nТеперь отправь **2-е фото** — настоящий сюрприз, который откроется после сборки!\n*(Или нажми кнопку ниже, если сюрприз не нужен)*', {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: '➡️ Без 2-го фото (обычный пазл)', callback_data: 'skip_second' }]
        ]
      }
    });
  }

  // Если 1-е фото уже есть — принимаем 2-е и переходим к выбору сложности
  const shortId = String(counter++);
  photosMap[shortId] = {
    file1: userDrafts[chatId].file1,
    file2: bestPhoto.file_id
  };
  delete userDrafts[chatId];

  askDifficulty(chatId, shortId, true);
});

function askDifficulty(chatId, shortId, hasSecret) {
  const title = hasSecret
    ? '🔥 **Двойной сюрприз готов!** Выбери сложность:'
    : '⚙️ **Выбери уровень сложности мозаики:**';

  bot.sendMessage(chatId, title, {
    parse_mode: 'Markdown',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🟢 Лёгкий (9 кусочков)', callback_data: 'lvl_' + shortId + '_9' }],
        [{ text: '🟡 Средний (20 кусочков)', callback_data: 'lvl_' + shortId + '_20' }],
        [{ text: '🔴 Сложный (30 кусочков)', callback_data: 'lvl_' + shortId + '_30' }]
      ]
    }
  });
}

bot.on('callback_query', (query) => {
  const chatId = query.message.chat.id;
  const data = query.data;

  if (data === 'skip_second') {
    bot.answerCallbackQuery(query.id);
    if (!userDrafts[chatId]) return;
    const shortId = String(counter++);
    photosMap[shortId] = { file1: userDrafts[chatId].file1, file2: null };
    delete userDrafts[chatId];
    return askDifficulty(chatId, shortId, false);
  }

  if (data.startsWith('lvl_')) {
    const parts = data.split('_');
    const shortId = parts[1];
    const mode = parts[2];
    const botLink = 'https://' + 't.me/' + 'my_photo_puzirki_bot?start=p_' + shortId + '_' + mode;

    bot.answerCallbackQuery(query.id);
    bot.editMessageText(
      '🎁 *Фото-мозаика (' + mode + ' шт.) готова!*\n\nПерешли это сообщение другу или отправь ему ссылку:\n' + botLink,
      {
        chat_id: chatId,
        message_id: query.message.message_id,
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🧩 Открыть мозаику (' + mode + ' шт.)', url: botLink }]
          ]
        }
      }
    );
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log('Сервер запущен на порту ' + PORT);
});
