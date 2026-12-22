const express = require('express');
const { guardWrite } = require('../write-gate');
const multer = require('multer');
const { isLoggedIn, validSpotId, isAuthor } = require('../middleware');
const spots = require('../controllers/spots');
const { verifyFormToken } = require('../csrf');
const { spotCreate, spotUpdate, validateForm, noFormFields } = require('../validation');
const { maxImages, prepareSpotImage } = require('../spot-images');

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: maxImages,
    fileSize: 5 * 1024 * 1024,
    fields: 8,
    fieldSize: 8192,
    fieldNameSize: 64,
    fieldNestingDepth: 2,
    fieldArrayIndexLimit: 3,
    parts: 16
  }
}).array('image', maxImages);

let receivingImages = false;
let processingImages = false;

function imageUploadBusy(res) {
  return res.set('Retry-After', '2').status(503).send('写真の処理中です。少し待ってから再度お試しください。');
}

function receiveImages(req, res, next) {
  if (!req.is('multipart/form-data')) return next();
  if (receivingImages) return imageUploadBusy(res);
  receivingImages = true;
  const release = () => { receivingImages = false; };
  // ServerResponse emits close after either completion or client disconnect.
  res.once('close', release);
  upload(req, res, error => {
    if (res.destroyed) return;
    if (error instanceof multer.MulterError && error.code.startsWith('LIMIT_') &&
        error.code !== 'LIMIT_UNEXPECTED_FILE') {
      return res.status(413).send('写真は3枚まで、1枚5 MBまでです。入力項目の数と長さも確認してください。');
    }
    if (error) return res.status(400).send('写真またはフォームの送信内容を確認してください。');
    verifyFormToken(req, res, next);
  });
}

async function prepareImages(req, res, next) {
  if (!req.files?.length) return next();
  if (processingImages) return imageUploadBusy(res);
  processingImages = true;
  try {
    for (const file of req.files) {
      file.buffer = await prepareSpotImage(file.buffer);
      if (res.destroyed) return;
    }
  } catch {
    if (!res.destroyed) {
      return res.status(400).send('1,300万画素以下のJPEGまたはPNGの静止画を指定してください。');
    }
    return;
  } finally {
    // Keep the decode slot until Sharp returns, even after a client disconnect.
    processingImages = false;
  }
  next();
}

router.route('/')
  .get(spots.index)
  .post(isLoggedIn, receiveImages, validateForm(spotCreate, '釣り場の入力項目を確認してください。'),
    prepareImages, guardWrite(spots.createSpot));

router.get('/new', isLoggedIn, spots.renderNewForm);
router.get('/list', spots.showList);

router.route('/:id')
  .get(validSpotId, spots.showSpot)
  .put(isLoggedIn, validSpotId, isAuthor, receiveImages,
    validateForm(spotUpdate, '釣り場の入力項目と削除対象の写真を確認してください。'),
    prepareImages, guardWrite(spots.updateSpot))
  .delete(isLoggedIn, validSpotId, isAuthor, noFormFields, guardWrite(spots.deleteSpot));

router.get('/:id/edit', isLoggedIn, validSpotId, isAuthor, spots.renderEditForm);

module.exports = router;
