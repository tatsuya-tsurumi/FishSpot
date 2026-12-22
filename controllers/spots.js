const Spot = require('../models/spot');
const Review = require('../models/review');
const AccountDeletion = require('../models/account-deletion');
const { coordinates: coordinateSchema } = require('../validation');
const { uploadImages, deleteImages } = require('../cloudinary');
const { maxImages } = require('../spot-images');
const geocoding = require('@mapbox/mapbox-sdk/services/geocoding');
const mapBoxToken = process.env.MAPBOX_TOKEN;
const geocoder = geocoding({ accessToken: mapBoxToken });

function mapFeature(spot) {
  const coordinates = spot.geometry?.coordinates;
  if (coordinateSchema.validate(coordinates).error) return null;
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [...coordinates] },
    properties: { id: String(spot._id), title: spot.title ?? '', location: spot.location ?? '' }
  };
}

function mapSpots(spots) {
  return { type: 'FeatureCollection', features: spots.map(mapFeature).filter(Boolean) };
}

async function visibleSpots() {
  const withdrawn = await AccountDeletion.distinct('_id');
  const filter = { $nor: [{ author: { $in: withdrawn }, sourceType: { $in: [null, 'community'] } }] };
  return { filter, withdrawn };
}

module.exports.index = async (req, res) => {
  const { filter } = await visibleSpots();
  const spots = await Spot.find(filter).select('title location description images.url geometry');
  res.render('spots/index', { spots, mapData: mapSpots(spots) });
};

module.exports.renderNewForm =  (req, res) => {
  res.render('spots/new');
};

module.exports.showSpot = async (req, res) => {
  const {id} = req.params;
  const { filter, withdrawn } = await visibleSpots();
  const spot = await Spot.findOne({ _id: id, ...filter }).select('title location description aim images.url author reviews geometry deletionPending')
  .populate({
    path: 'reviews',
    match: { author: { $nin: withdrawn } },
    select: 'body rating author',
    populate: {
      path: 'author', select: 'username'
    }
  }).populate('author', 'username');
  if(!spot) {
    return res.status(404).send('スポットが見つかりませんでした。');
  }
  res.render('spots/show', { spot, mapData: mapFeature(spot) });
};

module.exports.renderEditForm = (req, res) => {
  res.render('spots/edit', { spot: req.spot });
};

async function locate(location) {
  const result = await geocoder.forwardGeocode({ query: location, limit: 1 }).send();
  const coordinates = result.body?.features?.[0]?.geometry?.coordinates;
  return coordinateSchema.validate(coordinates).error ? null : { type: 'Point', coordinates };
}

function ownedVersion(spot, user) {
  return { _id: spot._id, author: user._id, __v: spot.__v ?? { $exists: false } };
}

async function recoverImagesAfterWriteError(error, spotId, images) {
  if (!images.length) return;
  const rejectedWrite = ['ValidationError', 'CastError'].includes(error.name) ||
    (error.name === 'MongoServerError' && [11000, 121].includes(error.code));
  if (rejectedWrite) {
    await deleteImages(images);
    return;
  }
  // A lost acknowledgement can leave the new images referenced in MongoDB.
  console.error('Check spot and Cloudinary assets after an uncertain DB write:',
    String(spotId), images.map(({ filename }) => filename));
}

module.exports.createSpot = async (req, res) => {
  const { spot: fields } = req.body;

  const geometry = await locate(fields.location);
  if (!geometry) return res.status(400).send('入力した場所の座標を取得できませんでした。');

  const spot = new Spot({ ...fields, geometry, author: req.user._id });
  const images = await uploadImages(req.files || []);
  try {
    spot.images = images;
    await spot.save();
  } catch (error) {
    await recoverImagesAfterWriteError(error, spot._id, images);
    throw error;
  }

  req.flash('success', '新しいスポットを登録しました');
  res.redirect(`/spots/${spot._id}`);
};

module.exports.updateSpot = async (req, res) => {
  const spot = req.spot;
  const { spot: fields } = req.body;

  const selected = new Set(req.body.deleteImages);
  const removed = spot.images.filter(({ filename }) => selected.has(filename));
  if (removed.length !== selected.size) {
    return res.status(400).send('削除対象の写真を確認してください。');
  }

  const retained = spot.images.filter(({ filename }) => !selected.has(filename));
  const files = req.files || [];
  if (files.length && retained.length + files.length > maxImages) {
    return res.status(413).send('保存できる写真は1スポット3枚までです。');
  }

  const storedGeometryIsValid = !coordinateSchema.validate(spot.geometry?.coordinates).error;
  const geometry = fields.location === spot.location && storedGeometryIsValid
    ? spot.geometry
    : await locate(fields.location);
  if (!geometry) return res.status(400).send('入力した場所の座標を取得できませんでした。');

  const added = await uploadImages(files);
  let result;
  try {
    result = await Spot.updateOne(ownedVersion(spot, req.user), {
      $set: { ...fields, geometry, images: [...retained, ...added] },
      $inc: { __v: 1 }
    }, { runValidators: true });
  } catch (error) {
    await recoverImagesAfterWriteError(error, spot._id, added);
    throw error;
  }
  if (!result.matchedCount) {
    await deleteImages(added);
    return res.status(409).send('スポットが変更されました。編集画面を開き直してください。');
  }

  const cleanedUp = await deleteImages(removed);
  req.flash(cleanedUp ? 'success' : 'error', cleanedUp ? '更新が完了しました' : '更新しましたが、一部の写真を削除できませんでした');
  res.redirect(`/spots/${spot._id}`);
};

module.exports.deleteSpot = async (req, res) => {
  // Leave the review IDs and images available for a retry until the DB deletion succeeds.
  const spot = await Spot.findOneAndUpdate(ownedVersion(req.spot, req.user), {
    $set: { deletionPending: true },
    $inc: { __v: 1 }
  }, { returnDocument: 'after' });
  if (!spot) return res.status(409).send('スポットが変更されました。画面を開き直してください。');

  if (spot.reviews.length) await Review.deleteMany({ _id: { $in: spot.reviews } });
  let deleted;
  try {
    deleted = await Spot.findOneAndDelete(ownedVersion(spot, req.user));
  } catch (error) {
    if (spot.images.length) {
      console.error('Check spot and Cloudinary assets after an uncertain spot deletion:',
        String(spot._id), spot.images.map(({ filename }) => filename));
    }
    throw error;
  }
  if (!deleted) return res.status(409).send('スポットが変更されました。画面を開き直してください。');

  const cleanedUp = await deleteImages(deleted.images);
  req.flash(cleanedUp ? 'success' : 'error', cleanedUp ? '削除が完了しました' : 'スポットを削除しましたが、一部の写真を削除できませんでした');
  res.redirect('/spots');
};

module.exports.showList = async (req, res) => {
  const { filter } = await visibleSpots();
  const spots = await Spot.find(filter).select('title location description images.url geometry');
  res.render('spots/list', { spots, mapData: mapSpots(spots) });
};

