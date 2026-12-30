const express = require('express');
const { guardWrite } = require('../write-gate');
const multer = require('multer');
const { isLoggedIn, validSpotId, isAuthor } = require('../middleware');
const spots = require('../controllers/spots');
const { verifyFormToken } = require('../csrf');
const { spotCreate, spotUpdate, addressLookup, validateForm, noFormFields } = require('../validation');
const limitRequests = require('../rate-limit');
const lookupAddress = require('../address-lookup');
const renderError = require('../render-error');
const { fishSpeciesLimits } = require('../spot-fields');
const { maxImages, prepareSpotImage } = require('../spot-images');

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: maxImages,
    fileSize: 5 * 1024 * 1024,
    fields: 11 + fishSpeciesLimits.inputCount,
    fieldSize: 8192,
    fieldNameSize: 64,
    fieldNestingDepth: 2,
    fieldArrayIndexLimit: 3,
    parts: 12 + fishSpeciesLimits.inputCount + maxImages
  }
}).array('image', maxImages);

let receivingImages = false;
let processingImages = false;

function imageUploadBusy(res) {
  res.set('Retry-After', '2');
  return renderError(res, 503, '写真の処理中です。少し待ってから再度お試しください。');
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
      return spots.renderFormError(req, res, { status:413, fieldErrors:{ images:'写真は3枚・各5 MiBまでです。入力項目の数と長さも確認してください。' } });
    }
    if (error) return spots.renderFormError(req, res, { status:400, fieldErrors:{ images:'写真または送信内容を確認してください。' } });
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
      return spots.renderFormError(req, res, { status:400, fieldErrors:{ images:'1,300万画素以下のJPEGまたはPNGの静止画を指定してください。' } });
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
  .post(isLoggedIn, receiveImages, validateForm(spotCreate, null, spots.invalidSpot),
    spots.validateLocationPrefecture, prepareImages, guardWrite(spots.createSpot));

router.get('/new', isLoggedIn, spots.renderNewForm);
router.post('/address-lookup', isLoggedIn, limitRequests(10, req => String(req.user._id)),
  validateForm(addressLookup, '住所を1〜200文字で入力してください。'), async (req, res) => {
    const result = await lookupAddress(req.body.address);
    res.set('Cache-Control', 'private, no-store');
    if (result.status === 503) res.set('Retry-After', '2');
    res.status(result.status).json(result.data);
  });

router.get('/list', spots.showList);
router.get('/map', spots.index);

router.route('/:id')
  .get(validSpotId, spots.showSpot)
  .put(isLoggedIn, validSpotId, isAuthor, receiveImages,
    validateForm(spotUpdate, null, spots.invalidSpot),
    spots.validateLocationPrefecture, prepareImages, guardWrite(spots.updateSpot))
  .delete(isLoggedIn, validSpotId, isAuthor, noFormFields, guardWrite(spots.deleteSpot));

router.get('/:id/weather', validSpotId, limitRequests(60, undefined, { rolling: true }), spots.weather);

router.get('/:id/edit', isLoggedIn, validSpotId, isAuthor, spots.renderEditForm);

module.exports = router;
