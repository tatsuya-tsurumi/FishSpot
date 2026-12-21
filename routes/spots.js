const express = require('express');
const multer = require('multer');
const sharp = require('sharp');
const { isLoggedIn, validSpotId, isAuthor } = require('../middleware');
const spots = require('../controllers/spots');

const router = express.Router();
const maxImages = 3;
const maxImagePixels = 16000000;
const jpegSignature = Buffer.from([0xff, 0xd8, 0xff]);
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: maxImages,
    fileSize: 5 * 1024 * 1024,
    fields: 12,
    fieldSize: 8192,
    fieldNameSize: 64,
    fieldNestingDepth: 2,
    fieldArrayIndexLimit: 3,
    parts: 16
  }
}).array('image', maxImages);

function receiveImages(req, res, next) {
  upload(req, res, error => {
    if (error instanceof multer.MulterError) {
      return res.status(413).send('写真は3枚まで、1枚5 MBまでです。入力項目の数と長さも確認してください。');
    }
    next(error);
  });
}

async function validateImages(req, res, next) {
  for (const { buffer } of req.files || []) {
    const isJpeg = buffer.subarray(0, jpegSignature.length).equals(jpegSignature);
    const isPng = buffer.subarray(0, pngSignature.length).equals(pngSignature);
    if (!isJpeg && !isPng) {
      return res.status(400).send('JPEGまたはPNGの静止画を指定してください。');
    }
    try {
      const image = sharp(buffer, { limitInputPixels: maxImagePixels, failOn: 'warning' });
      const { format, pages } = await image.metadata();
      if (!['jpeg', 'png'].includes(format) || (pages || 1) !== 1) {
        return res.status(400).send('JPEGまたはPNGの静止画を指定してください。');
      }
      await image.stats();
    } catch {
      return res.status(400).send('画像を読み取れませんでした。破損や画像の大きさを確認してください。');
    }
  }
  next();
}

router.route('/')
  .get(spots.index)
  .post(isLoggedIn, receiveImages, validateImages, spots.createSpot);

router.get('/new', isLoggedIn, spots.renderNewForm);
router.get('/list', spots.showList);

router.route('/:id')
  .get(validSpotId, spots.showSpot)
  .put(isLoggedIn, validSpotId, isAuthor, receiveImages, validateImages, spots.updateSpot)
  .delete(isLoggedIn, validSpotId, isAuthor, spots.deleteSpot);

router.get('/:id/edit', isLoggedIn, validSpotId, isAuthor, spots.renderEditForm);

module.exports = router;
