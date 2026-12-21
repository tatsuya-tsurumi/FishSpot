const Spot = require('../models/spot');
const { uploadImages, deleteImages } = require('../cloudinary');
const geocoding = require('@mapbox/mapbox-sdk/services/geocoding');
const mapBoxToken = process.env.MAPBOX_TOKEN;
const geocoder = geocoding({ accessToken: mapBoxToken });

function mapFeature(spot) {
  const coordinates = spot.geometry?.coordinates;
  if (coordinates?.length !== 2 || !coordinates.every(Number.isFinite)) return null;
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [...coordinates] },
    properties: { id: String(spot._id), title: spot.title ?? '', location: spot.location ?? '' }
  };
}

function mapSpots(spots) {
  return { type: 'FeatureCollection', features: spots.map(mapFeature).filter(Boolean) };
}

module.exports.index = async (req, res) => {
  const spots = await Spot.find({}).select('title location description images.url geometry');
  res.render('spots/index', { spots, mapData: mapSpots(spots) });
};

module.exports.renderNewForm =  (req, res) => {
  res.render('spots/new');
};

module.exports.showSpot = async (req, res) => {
  const {id} = req.params;
  const spot = await Spot.findById(id).select('title location description aim images.url author reviews geometry')
  .populate({
    path: 'reviews',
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

function spotFields(input) {
  const { title, location, aim, description } = input || {};
  if (![title, location, aim, description].every(value => typeof value === 'string' && value.trim())) {
    return null;
  }
  return { title, location, aim, description };
}

async function locate(location) {
  const result = await geocoder.forwardGeocode({ query: location, limit: 1 }).send();
  const coordinates = result.body.features[0]?.geometry.coordinates;
  return coordinates ? { type: 'Point', coordinates } : null;
}

function ownedVersion(spot, user) {
  return { _id: spot._id, author: user._id, __v: spot.__v ?? { $exists: false } };
}

module.exports.createSpot = async (req, res) => {
  const fields = spotFields(req.body?.spot);
  if (!fields) return res.status(400).send('釣り場の入力項目を確認してください。');

  const geometry = await locate(fields.location);
  if (!geometry) return res.status(400).send('入力した場所の座標を取得できませんでした。');

  const spot = new Spot({ ...fields, geometry, author: req.user._id });
  const images = await uploadImages(req.files || []);
  try {
    spot.images = images;
    await spot.save();
  } catch (error) {
    await deleteImages(images);
    throw error;
  }

  req.flash('success', '新しいスポットを登録しました');
  res.redirect(`/spots/${spot._id}`);
};

module.exports.updateSpot = async (req, res) => {
  const spot = req.spot;
  const fields = spotFields(req.body?.spot);
  if (!fields) return res.status(400).send('釣り場の入力項目を確認してください。');

  const requested = [].concat(req.body.deleteImages ?? []);
  const selected = new Set(requested);
  const removed = spot.images.filter(({ filename }) => selected.has(filename));
  if (removed.length !== selected.size) {
    return res.status(400).send('削除対象の写真を確認してください。');
  }

  const retained = spot.images.filter(({ filename }) => !selected.has(filename));
  const files = req.files || [];
  if (files.length && retained.length + files.length > 3) {
    return res.status(413).send('保存できる写真は1スポット3枚までです。');
  }

  const geometry = fields.location === spot.location ? spot.geometry : await locate(fields.location);
  if (!geometry) return res.status(400).send('入力した場所の座標を取得できませんでした。');

  const added = await uploadImages(files);
  let result;
  try {
    result = await Spot.updateOne(ownedVersion(spot, req.user), {
      $set: { ...fields, geometry, images: [...retained, ...added] },
      $inc: { __v: 1 }
    }, { runValidators: true });
  } catch (error) {
    await deleteImages(added);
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
  const spot = await Spot.findOneAndDelete(ownedVersion(req.spot, req.user));
  if (!spot) return res.status(409).send('スポットが変更されました。画面を開き直してください。');

  const cleanedUp = await deleteImages(spot.images);
  req.flash(cleanedUp ? 'success' : 'error', cleanedUp ? '削除が完了しました' : 'スポットを削除しましたが、一部の写真を削除できませんでした');
  res.redirect('/spots');
};

module.exports.showList = async (req, res) => {
  const spots = await Spot.find({}).select('title location description images.url geometry');
  res.render('spots/list', { spots, mapData: mapSpots(spots) });
};

