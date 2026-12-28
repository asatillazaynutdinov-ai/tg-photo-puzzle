const express = require('express');
const TelegramBot = require('node-telegram-bot-api');
const path = require('path');
const fs = require('fs');

const token = process.env.BOT_TOKEN;
const appUrl = process.env.APP_URL;

const bot = new TelegramBot(token, { polling: true });
const app = express();

const DB_FILE = path.join(__dirname, 'db.json');
let db = { counter: 1, items: {} };
if (fs.existsSync(DB_FILE)) {
  try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch (e) {}
}
function saveDb() {
  try { fs.writeFileSync(DB_FILE, JSON.stringify(db)); } catch (e) {}
}

const BASE_PHOTOS = {
  gift: {
    name: '🎁 Подарочная коробка',
    svg: '<svg xmlns="http://w3.org" width="540" height="960" viewBox="0 0 540 960"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#ff007f"/><stop offset="100%" stop-color="#7000ff"/></linearGradient></defs><rect width="540" height="960" fill="url(#g)"/><text x="50%" y="46%" font-size="180" text-anchor="middle" dominant-baseline="middle">🎁</text><text x="50%" y="62%" font-size="38" fill="#ffffff" font-family="sans-serif" font-weight="bold" text-anchor="middle">СЕКРЕТНЫЙ ПОДАРОК</text></svg>'
  },
  love: {
    name: '❤️ Сердечки / Романтика',
    svg: '<svg xmlns="http://w3.org" width="540" height="960" viewBox="0 0 540 960"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#ff416c"/><stop offset="100%" stop-color="#ff4b2b"/></linearGradient></defs><rect width="540" height="960" fill="url(#g)"/><text x="50%" y="46%" font-size="180" text-anchor="middle" dominant-baseline="middle">❤️</text><text x="50%" y="62%" font-size="38" fill="#ffffff" font-family="sans-serif" font-weight="bold" text-anchor="middle">СЮРПРИЗ ДЛЯ ТЕБЯ</text></svg>'
  },
  cat: {
    name: '🐱 Милый котик',
    svg: '<svg xmlns="http://w3.org" width="540" height="960" viewBox="0 0 540 960"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#00c6ff"/><stop offset="100%" stop-color="#0072ff"/></linearGradient></defs><rect width="540" height="960" fill="url(#g)"/><text x="50%" y="46%" font-size="180" text-anchor="middle" dominant-baseline="middle">🐱</text><text x="50%" y="62%" font-size="38" fill="#ffffff" font-family="sans-serif" font-weight="bold" text-anchor="middle">СОБЕРИ МЕНЯ!</text></svg>'
  }
};

const userDrafts = {};
app.use(express.static(path.join(__dirname, 'public')));

async function sendPhotoByIdOrBase(res, fileOrBase) {
  if (!fileOrBase || fileOrBase.startsWith('base:')) {
    const key = fileOrBase ? fileOrBase.slice(5) : 'gift';
    const baseItem = BASE_PHOTOS[key] || BASE_PHOTOS.gift;
    res.set('Content-Type', 'image/svg+xml');
    return res.send(baseItem.svg);
  }
  const finalUrl = await bot.getFileLink(fileOrBase);
  const response = await fetch(finalUrl);
  const buffer = await response.arrayBuffer();
  res.set('Content-Type', 'image/jpeg');
  res.send(Buffer.from(buffer));
}

app.get('/photo1/:shortId', async (req, res) => {
  try {
    const item = db.items[req.params.shortId];
    if (!item) return sendPhotoByIdOrBase(res, 'base:gift');
    await sendPhotoByIdOrBase(res, item.file1);
  } catch (e) {
    sendPhotoByIdOrBase(res, 'base:gift');
  }
});

app.get('/photo2/:shortId', async (req, res) => {
  try {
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
