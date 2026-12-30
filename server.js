const express = require('express');
const TelegramBot = require('node-telegram-bot-api');
const path = require('path');

const token = process.env.BOT_TOKEN;
const appUrl = process.env.APP_URL;
const dbChannel = process.env.DB_CHANNEL_ID || '@hfxrtg';

const bot = new TelegramBot(token, { polling: true });
const app = express();

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

let db = { counter: 1, items: {}, leaderboard: [] };
let dbMessageId = null;
let dbLoaded = false;

async function initDbFromChannel() {
  if (dbLoaded) return;
  try {
    const chat = await bot.getChat(dbChannel);
    if (chat.pinned_message && chat.pinned_message.text) {
      dbMessageId = chat.pinned_message.message_id;
      const parsed = JSON.parse(chat.pinned_message.text);
      if (parsed && typeof parsed === 'object') {
        db = {
          counter: parsed.counter || 1,
          items: parsed.items || {},
          leaderboard: Array.isArray(parsed.leaderboard) ? parsed.leaderboard : []
        };
        dbLoaded = true;
        console.log('База загружена из канала! Игроков в топе:', db.leaderboard.length);
        return;
      }
    }
  } catch (e) {
    console.log('Закреплённой базы пока нет или ошибка чтения:', e.message);
  }

  try {
    const sent = await bot.sendMessage(dbChannel, JSON.stringify(db));
    dbMessageId = sent.message_id;
    await bot.pinChatMessage(dbChannel, dbMessageId, { disable_notification: true });
    dbLoaded = true;
    console.log('Создана новая база в канале!');
  } catch (e) {
    console.error('Ошибка создания базы в канале:', e.message);
  }
}

let saveTimeout = null;
function saveDb() {
  if (saveTimeout) clearTimeout(saveTimeout);
  saveTimeout = setTimeout(async () => {
    try {
      if (!dbLoaded) await initDbFromChannel();
      const keys = Object.keys(db.items);
      if (keys.length > 60) {
        keys.slice(0, keys.length - 60).forEach((k) => delete db.items[k]);
      }
      const payload = JSON.stringify(db);
      if (dbMessageId) {
        await bot.editMessageText(payload, {
          chat_id: dbChannel,
          message_id: dbMessageId
        });
      }
    } catch (e) {
      console.error('Ошибка сохранения в канал:', e.message);
    }
  }, 500);
}

initDbFromChannel();
function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function makeSvg(c1, c2, emoji, label) {
  const ns = ['http', '://', 'www.w3.org', '/2000/svg'].join('');
  return '<svg xmlns="' + ns + '" width="540" height="960" viewBox="0 0 540 960"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="' + c1 + '"/><stop offset="100%" stop-color="' + c2 + '"/></linearGradient></defs><rect width="540" height="960" fill="url(#g)"/><text x="50%" y="46%" font-size="180" text-anchor="middle" dominant-baseline="middle">' + escapeXml(emoji) + '</text><text x="50%" y="62%" font-size="38" fill="#ffffff" font-family="sans-serif" font-weight="bold" text-anchor="middle">' + escapeXml(label) + '</text></svg>';
}

const BASE_PHOTOS = {
  gift: { name: '🎁 Подарочная коробка', svg: makeSvg('#ff007f', '#7000ff', '🎁', 'СЕКРЕТНЫЙ ПОДАРОК') },
  love: { name: '❤️ Сердечки / Романтика', svg: makeSvg('#ff416c', '#ff4b2b', '❤️', 'СЮРПРИЗ ДЛЯ ТЕБЯ') },
  cat:  { name: '🐱 Милый котик', svg: makeSvg('#00c6ff', '#0072ff', '🐱', 'СОБЕРИ МЕНЯ!') }
};

const EMOJI_GRADIENTS = [
  ['#ff007f', '#7000ff'],
  ['#ff416c', '#ff4b2b'],
  ['#00c6ff', '#0072ff'],
  ['#11998e', '#38ef7d'],
  ['#f7971e', '#ffd200']
];

const userDrafts = {};

async function sendPhotoByIdOrBase(res, fileOrBase) {
  if (!fileOrBase || fileOrBase.startsWith('base:')) {
    const key = fileOrBase ? fileOrBase.slice(5) : 'gift';
    const baseItem = BASE_PHOTOS[key] || BASE_PHOTOS.gift;
    res.set('Content-Type', 'image/svg+xml');
    return res.send(baseItem.svg);
  }
  if (fileOrBase.startsWith('emoji:')) {
    const raw = fileOrBase.slice(6).trim();
    const parts = raw.split(/\s+/);
    const bigEmoji = parts.at(0) || '🎁';
    const subText = parts.slice(1).join(' ').slice(0, 24) || 'СЮРПРИЗ!';
    const colors = EMOJI_GRADIENTS.at(raw.length % EMOJI_GRADIENTS.length);
    res.set('Content-Type', 'image/svg+xml');
    return res.send(makeSvg(colors.at(0), colors.at(1), bigEmoji, subText));
  }
  const finalUrl = await bot.getFileLink(fileOrBase);
  const response = await fetch(finalUrl);
  const buffer = await response.arrayBuffer();
  res.set('Content-Type', finalUrl.endsWith('.webp') ? 'image/webp' : 'image/jpeg');
  res.send(Buffer.from(buffer));
}

app.get('/photo1/:shortId', async (req, res) => {
  try {
    if (!dbLoaded) await initDbFromChannel();
    const item = db.items[req.params.shortId];
    if (!item) return sendPhotoByIdOrBase(res, 'base:gift');
    await sendPhotoByIdOrBase(res, item.file1);
  } catch (e) {
    sendPhotoByIdOrBase(res, 'base:gift');
  }
});

app.get('/photo2/:shortId', async (req, res) => {
  try {
    if (!dbLoaded) await initDbFromChannel();
    const item = db.items[req.params.shortId];
    if (!item) return sendPhotoByIdOrBase(res, 'base:love');
    const targetFile = item.file2 || item.file1;
    await sendPhotoByIdOrBase(res, targetFile);
  } catch (e) {
    sendPhotoByIdOrBase(res, 'base:love');
  }
});

app.get('/voice/:shortId', async (req, res) => {
  try {
    if (!dbLoaded) await initDbFromChannel();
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

function sendWelcomeAndStep1(chatId) {
  delete userDrafts[chatId];
  const text =
    '👋 *Привет! Я бот для создания фото-сюрпризов и мини-игр!*\n\n' +
    '🧩 *Как сделать мозаику:*\n' +
    '1️⃣ Отправь **1-е фото, стикер или смайлик** — друг будет собирать его из кусочков.\n' +
    '2️⃣ Добавь **2-е фото / стикер / смайлик** и **голосовое** — они откроются после сборки!\n' +
    '3️⃣ Отправь игру другу в **1 нажатие**.\n\n' +
    '🎹 *Или нажми кнопку ниже, чтобы сыграть в Piano!*';

  bot.sendMessage(chatId, text, {
    parse_mode: 'Markdown',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🖼 Выбрать базовое фото для мозаики', callback_data: 'choosebase-1' }],
        [{ text: '🎹 Играть в Magic Piano', web_app: { url: appUrl + '/piano.html' } }]
      ]
    }
  });
}

function sendStep2Prompt(chatId) {
  bot.sendMessage(chatId, '✅ **1-й элемент принят!**\n\nТеперь отправь **2-е фото, стикер или смайлик** (сюрприз после сборки) или выбери вариант ниже:', {
    parse_mode: 'Markdown',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🖼 Выбрать базовое фото', callback_data: 'choosebase-2' }],
        [{ text: '➡️ Без 2-го фото', callback_data: 'skipsecond' }]
      ]
    }
  });
}

bot.onText(/\/piano/, (msg) => {
  bot.sendMessage(msg.chat.id, '🎹 *Magic Piano готова!* Нажми кнопку ниже:', {
    parse_mode: 'Markdown',
    reply_markup: {
      inline_keyboard: [[{ text: '▶ Запустить Piano', web_app: { url: appUrl + '/piano.html' } }]]
    }
  });
});

bot.onText(/\/start(.*)/, (msg, match) => {
  const param = (match.at(1) || '').trim();
  if (param.startsWith('p-')) {
    const parts = param.slice(2).split('-');
    const shortId = parts.at(0);
    const mode = parts.at(1) || '20';
    const hasVoice = parts.at(2) || '0';
    const gameUrl = appUrl + '/index.html?id=' + shortId + '&mode=' + mode + '&v=' + hasVoice;
    return bot.sendMessage(msg.chat.id, '🎁 *Тебе прислали фото-сюрприз с секретом!*\n\nНажми кнопку ниже, чтобы собрать мозаику:', {
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: [[{ text: '🧩 Собрать мозаику (' + mode + ' шт.)', web_app: { url: gameUrl } }]] }
    });
  }
  sendWelcomeAndStep1(msg.chat.id);
});
bot.on('photo', (msg) => {
  if (msg.chat.type !== 'private') return;
  const chatId = msg.chat.id;
  const bestPhoto = msg.photo.at(-1);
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
  if (msg.chat.type !== 'private') return;
  const chatId = msg.chat.id;
  if (msg.sticker) {
    const isAnimated = msg.sticker.is_animated || msg.sticker.is_video;
    const thumb = msg.sticker.thumbnail || msg.sticker.thumb;
    const stickerFileId = (isAnimated && thumb) ? thumb.file_id : msg.sticker.file_id;
    if (!userDrafts[chatId] || userDrafts[chatId].step === 1) {
      userDrafts[chatId] = { step: 2, file1: stickerFileId, file2: null, voice: null };
      return sendStep2Prompt(chatId);
    }
    if (userDrafts[chatId].step === 2) {
      userDrafts[chatId].file2 = stickerFileId;
      userDrafts[chatId].step = 3;
      return askVoice(chatId);
    }
  }
  if (msg.text && !msg.text.startsWith('/')) {
    const cleanText = msg.text.trim();
    if (!userDrafts[chatId] || userDrafts[chatId].step === 1) {
      userDrafts[chatId] = { step: 2, file1: 'emoji:' + cleanText, file2: null, voice: null };
      return sendStep2Prompt(chatId);
    }
    if (userDrafts[chatId].step === 2) {
      userDrafts[chatId].file2 = 'emoji:' + cleanText;
      userDrafts[chatId].step = 3;
      return askVoice(chatId);
    }
  }
  if (!userDrafts[chatId] || userDrafts[chatId].step !== 3) return;
  const audioObj = msg.voice || msg.audio;
  if (audioObj) {
    userDrafts[chatId].voice = audioObj.file_id;
    finishDraftAndAskDifficulty(chatId);
  }
});

function askVoice(chatId) {
  bot.sendMessage(chatId, '🎙 **Теперь запиши голосовое сообщение** (удерживай микрофон внизу) или отправь аудио!', {
    parse_mode: 'Markdown',
    reply_markup: { inline_keyboard: [[{ text: '🔇 Без звука', callback_data: 'skipvoice' }]] }
  });
}

async function finishDraftAndAskDifficulty(chatId) {
  const draft = userDrafts[chatId];
  if (!draft) return;
  if (!dbLoaded) await initDbFromChannel();
  const shortId = String(db.counter++);
  const hasVoice = draft.voice ? '1' : '0';
  db.items[shortId] = { file1: draft.file1, file2: draft.file2, voice: draft.voice };
  saveDb();
  delete userDrafts[chatId];
  bot.sendMessage(chatId, '🔥 **Сюрприз готов!** Выбери сложность мозаики:', {
    parse_mode: 'Markdown',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🟢 Лёгкий (9 кусочков)', callback_data: 'lvl-' + shortId + '-9-' + hasVoice }],
        [{ text: '🟡 Средний (20 кусочков)', callback_data: 'lvl-' + shortId + '-20-' + hasVoice }],
        [{ text: '🔴 Сложный (30 кусочков)', callback_data: 'lvl-' + shortId + '-30-' + hasVoice }]
      ]
    }
  });
}

bot.on('inline_query', (query) => {
  const code = query.query.trim();
  if (!code.startsWith('p-')) return;
  const parts = code.slice(2).split('-');
  const mode = parts.at(1) || '20';
  const domain = ['t', 'me'].join('.');
  const directAppLink = 'https://' + domain + '/my_photo_puzirki_bot?start=' + code;
  bot.answerInlineQuery(query.id, [{
    type: 'article',
    id: code + '-' + Date.now(),
    title: '🎁 Отправить фото-мозаику (' + mode + ' шт.)',
    description: 'Нажми сюда, чтобы отправить сюрприз в этот чат',
    input_message_content: {
      message_text: '🎁 *Тебе прислали секретное фото-сюрприз!*\n\nНажми кнопку ниже и собери мозаику из ' + mode + ' кусочков:',
      parse_mode: 'Markdown'
    },
    reply_markup: { inline_keyboard: [[{ text: '🧩 Собрать мозаику (' + mode + ' шт.)', url: directAppLink }]] }
  }], { cache_time: 0 });
});

bot.on('callback_query', async (query) => {
  const chatId = query.message.chat.id;
  const data = query.data;
  try {
    await bot.answerCallbackQuery(query.id);
    if (data === 'choosebase-1' || data === 'choosebase-2') {
      const targetStep = data === 'choosebase-1' ? '1' : '2';
      const buttons = Object.keys(BASE_PHOTOS).map((key) => [{ text: BASE_PHOTOS[key].name, callback_data: 'setbase-' + targetStep + '-' + key }]);
      return bot.sendMessage(chatId, '🖼 **Выбери картинку:**', { parse_mode: 'Markdown', reply_markup: { inline_keyboard: buttons } });
    }
    if (data.startsWith('setbase-')) {
      const parts = data.split('-');
      const targetStep = parts.at(1);
      const key = parts.at(2);
      if (!BASE_PHOTOS[key]) return;
      if (targetStep === '1') {
        userDrafts[chatId] = { step: 2, file1: 'base:' + key, file2: null, voice: null };
        return sendStep2Prompt(chatId);
      }
      if (targetStep === '2') {
        if (!userDrafts[chatId]) return;
        userDrafts[chatId].file2 = 'base:' + key;
        userDrafts[chatId].step = 3;
        return askVoice(chatId);
      }
    }
    if (data === 'skipsecond') {
      if (!userDrafts[chatId]) return;
      userDrafts[chatId].step = 3;
      return askVoice(chatId);
    }
    if (data === 'skipvoice') {
      return finishDraftAndAskDifficulty(chatId);
    }
    if (data.startsWith('lvl-')) {
      const parts = data.split('-');
      const shortId = parts.at(1);
      const mode = parts.at(2);
      const hasVoice = parts.at(3) || '0';
      const code = 'p-' + shortId + '-' + mode + '-' + hasVoice;
      const domain = ['t', 'me'].join('.');
      const directAppLink = 'https://' + domain + '/my_photo_puzirki_bot?start=' + code;
      await bot.editMessageText(
        '🎁 *Фото-мозаика (' + mode + ' шт.) готова!*\n\nНажми **«🚀 Отправить другу»** — игра откроется у него через бота!',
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

app.get('/api/leaderboard', async (req, res) => {
  if (!dbLoaded) await initDbFromChannel();
  const list = Array.isArray(db.leaderboard) ? db.leaderboard : [];
  res.json(list.slice(0, 10));
});

app.post('/api/score', async (req, res) => {
  try {
    if (!dbLoaded) await initDbFromChannel();
    const { userId, name, score } = req.body || {};
    const numScore = parseInt(score) || 0;
    if (!userId || numScore <= 0) return res.json({ ok: true });

    if (!Array.isArray(db.leaderboard)) db.leaderboard = [];
    const cleanName = String(name || 'Игрок').trim().slice(0, 20) || 'Игрок';
    const existing = db.leaderboard.find((u) => String(u.userId) === String(userId));

    if (existing) {
      existing.name = cleanName;
      if (numScore > existing.score) {
        existing.score = numScore;
      }
    } else {
      db.leaderboard.push({ userId: String(userId), name: cleanName, score: numScore });
    }

    db.leaderboard.sort((a, b) => b.score - a.score);
    db.leaderboard = db.leaderboard.slice(0, 10);
    saveDb();
    res.json({ ok: true, leaderboard: db.leaderboard });
  } catch (e) {
    res.json({ ok: false });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log('Сервер запущен на порту ' + PORT);
});
