const express = require('express');
const TelegramBot = require('node-telegram-bot-api');
const path = require('path');
const fs = require('fs');

const token = process.env.BOT_TOKEN;
const appUrl = process.env.APP_URL;

const bot = new TelegramBot(token, { polling: true });
const app = express();

// Файл для сохранения мозаик
const DB_FILE = path.join(__dirname, 'db.json');
let db = { counter: 1, items: {} };
if (fs.existsSync(DB_FILE)) {
  try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch (e) {}
}
function saveDb() {
  try { fs.writeFileSync(DB_FILE, JSON.stringify(db)); } catch (e) {}
}

// Базовые фото (прямые ссылки на картинки)
const BASE_PHOTOS = {
  gift: { name: '🎁 Подарочная коробка', url: 'https://unsplash.com' },
  love: { name: '❤️ Сердечки / Романтика', url: 'https://unsplash.com' },
  cat:  { name: '🐱 Милый котик', url: 'https://unsplash.com' }
};

const userDrafts = {};

app.use(express.static(path.join(__dirname, 'public')));

async function sendPhotoByIdOrUrl(res, fileOrUrl) {
  let finalUrl = fileOrUrl;
  if (!fileOrUrl.startsWith('http')) {
    finalUrl = await bot.getFileLink(fileOrUrl);
  }
  const response = await fetch(finalUrl);
  const buffer = await response.arrayBuffer();
  res.set('Content-Type', 'image/jpeg');
  res.send(Buffer.from(buffer));
}

app.get('/photo1/:shortId', async (req, res) => {
  try {
    const item = db.items[req.params.shortId];
    if (!item) return res.status(404).send('Не найдено');
    await sendPhotoByIdOrUrl(res, item.file1);
  } catch (e) {
    res.status(404).send('Ошибка');
  }
});

app.get('/photo2/:shortId', async (req, res) => {
  try {
    const item = db.items[req.params.shortId];
    if (!item) return res.status(404).send('Не найдено');
    const targetFile = item.file2 || item.file1;
    await sendPhotoByIdOrUrl(res, targetFile);
  } catch (e) {
    res.status(404).send('Ошибка');
  }
});

app.get('/voice/:shortId', async (req, res) => {
  try {
    const item = db.items[req.params.shortId];
    if (!item || !item.voice) return res.status(404).send('Нет звука');
    const fileLink = await bot.getFileLink(item.voice);
    const response = await fetch(fileLink);
    const buffer = await response.arrayBuffer();
    res.set('Content-Type', 'audio/ogg');
    res.send(Buffer.from(buffer));
  } catch (e) {
    res.status(404).send('Ошибка звука');
  }
});

function sendStep1Prompt(chatId) {
  delete userDrafts[chatId];
  bot.sendMessage(chatId, '📸 Отправь мне **1-е фото** (то, которое друг будет собирать в мозаике) или выбери базовое:', {
    parse_mode: 'Markdown',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🖼 Выбрать базовое фото', callback_data: 'choose_base_1' }]
      ]
    }
  });
}

function sendStep2Prompt(chatId) {
  bot.sendMessage(chatId, '✅ **1-е фото принято!**\n\nТеперь отправь **2-е фото** (сюрприз после сборки) или выбери вариант ниже:', {
    parse_mode: 'Markdown',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🖼 Выбрать базовое фото', callback_data: 'choose_base_2' }],
        [{ text: '➡️ Без 2-го фото', callback_data: 'skip_second' }]
      ]
    }
  });
}

bot.onText(/\/start(.*)/, (msg, match) => {
  const param = match[1].trim();

  if (param.startsWith('p_')) {
    const parts = param.slice(2).split('_');
    const shortId = parts[0];
    const mode = parts[1] || '20';
    const hasVoice = parts[2] || '0';
    const gameUrl = appUrl + '/index.html?id=' + shortId + '&mode=' + mode + '&v=' + hasVoice;

    return bot.sendMessage(msg.chat.id, '🎁 *Тебе прислали фото-сюрприз с секретом!*\n\nНажми кнопку ниже, чтобы собрать мозаику:', {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: '🧩 Собрать мозаику (' + mode + ' шт.)', web_app: { url: gameUrl } }]
        ]
      }
    });
  }

  sendStep1Prompt(msg.chat.id);
});

bot.on('photo', (msg) => {
  const chatId = msg.chat.id;
  const photos = msg.photo;
  const bestPhoto = photos[photos.length - 1];

  if (!userDrafts[chatId] || userDrafts[chatId].step === 1) {
    userDrafts[chatId] = { step: 2, file1: bestPhoto.file_id, file2: null, voice: null };
    return sendStep2Prompt(chatId);
  }

  if (userDrafts[chatId].step === 2) {
    userDrafts[chatId].file2 = bestPhoto.file_id;
    userDrafts[chatId].step = 3;
    return askVoice(chatId);
  }
});

bot.on('message', (msg) => {
  const chatId = msg.chat.id;
  if (!userDrafts[chatId] || userDrafts[chatId].step !== 3) return;

  const audioObj = msg.voice || msg.audio;
  if (audioObj) {
    userDrafts[chatId].voice = audioObj.file_id;
    finishDraftAndAskDifficulty(chatId);
  }
});

function askVoice(chatId) {
  bot.sendMessage(chatId, '🎙 **Теперь запиши голосовое сообщение** (удерживай микрофон внизу) или отправь аудио!\n\nОно прозвучит, когда друг соберёт мозаику:', {
    parse_mode: 'Markdown',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🔇 Без звука', callback_data: 'skip_voice' }]
      ]
    }
  });
}

function finishDraftAndAskDifficulty(chatId) {
  const draft = userDrafts[chatId];
  if (!draft) return;

  const shortId = String(db.counter++);
  const hasVoice = draft.voice ? '1' : '0';
  db.items[shortId] = {
    file1: draft.file1,
    file2: draft.file2,
    voice: draft.voice
  };
  saveDb();
  delete userDrafts[chatId];

  bot.sendMessage(chatId, '🔥 **Сюрприз готов!** Выбери сложность мозаики:', {
    parse_mode: 'Markdown',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🟢 Лёгкий (9 кусочков)', callback_data: 'lvl_' + shortId + '_9_' + hasVoice }],
        [{ text: '🟡 Средний (20 кусочков)', callback_data: 'lvl_' + shortId + '_20_' + hasVoice }],
        [{ text: '🔴 Сложный (30 кусочков)', callback_data: 'lvl_' + shortId + '_30_' + hasVoice }]
      ]
    }
  });
}

bot.on('inline_query', (query) => {
  const code = query.query.trim();
  if (!code.startsWith('p_')) return;

  const parts = code.slice(2).split('_');
  const mode = parts[1] || '20';
  const domain = ['t', 'me'].join('.');
  // Открытие в 1 нажатие через Mini App
  const directAppLink = 'https://' + domain + '/my_photo_puzirki_bot/app?startapp=' + code;

  bot.answerInlineQuery(query.id, [
    {
      type: 'article',
      id: code + '_' + Date.now(),
      title: '🎁 Отправить фото-мозаику (' + mode + ' шт.)',
      description: 'Нажми сюда, чтобы отправить сюрприз в этот чат',
      input_message_content: {
        message_text: '🎁 *Тебе прислали секретное фото-сюрприз!*\n\nНажми кнопку ниже и собери мозаику из ' + mode + ' кусочков, чтобы увидеть, что спрятано внутри:',
        parse_mode: 'Markdown'
      },
      reply_markup: {
        inline_keyboard: [
          [{ text: '🧩 Собрать мозаику (' + mode + ' шт.)', url: directAppLink }]
        ]
      }
    }
  ], { cache_time: 0 });
});

bot.on('callback_query', async (query) => {
  const chatId = query.message.chat.id;
  const data = query.data;

  try {
    await bot.answerCallbackQuery(query.id);

    if (data === 'choose_base_1' || data === 'choose_base_2') {
      const targetStep = data === 'choose_base_1' ? '1' : '2';
      const buttons = Object.keys(BASE_PHOTOS).map((key) => [
        { text: BASE_PHOTOS[key].name, callback_data: 'setbase_' + targetStep + '_' + key }
      ]);
      return bot.sendMessage(chatId, '🖼 **Выбери одну из готовых картинок:**', {
        parse_mode: 'Markdown',
        reply_markup: { inline_keyboard: buttons }
      });
    }

    if (data.startsWith('setbase_')) {
      const parts = data.split('_');
      const targetStep = parts[1];
      const key = parts[2];
      const selected = BASE_PHOTOS[key];
      if (!selected) return;

      if (targetStep === '1') {
        userDrafts[chatId] = { step: 2, file1: selected.url, file2: null, voice: null };
        return sendStep2Prompt(chatId);
      }

      if (targetStep === '2') {
        if (!userDrafts[chatId]) return;
        userDrafts[chatId].file2 = selected.url;
        userDrafts[chatId].step = 3;
        return askVoice(chatId);
      }
    }

    if (data === 'skip_second') {
      if (!userDrafts[chatId]) return;
      userDrafts[chatId].step = 3;
      return askVoice(chatId);
    }

    if (data === 'skip_voice') {
      return finishDraftAndAskDifficulty(chatId);
    }

    if (data.startsWith('lvl_')) {
      const parts = data.split('_');
      const shortId = parts[1];
      const mode = parts[2];
      const hasVoice = parts[3] || '0';
      const code = 'p_' + shortId + '_' + mode + '_' + hasVoice;
      const domain = ['t', 'me'].join('.');
      const directAppLink = 'https://' + domain + '/my_photo_puzirki_bot/app?startapp=' + code;

      await bot.editMessageText(
        '🎁 *Фото-мозаика (' + mode + ' шт.) готова!*\n\nНажми **«🚀 Отправить другу»** — игра откроется у него в 1 нажатие!',
        {
          chat_id: chatId,
          message_id: query.message.message_id,
          parse_mode: 'Markdown',
          reply_markup: {
            inline_keyboard: [
              [{ text: '🚀 Отправить другу в 1 клик', switch_inline_query: code }],
              [{ text: '👀 Проверить самому', url: directAppLink }]
            ]
          }
        }
      );
    }
  } catch (err) {
    console.error(err);
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log('Сервер запущен на порту ' + PORT);
});
