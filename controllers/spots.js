const Spot = require('../models/spot');
const Review = require('../models/review');
const AccountDeletion = require('../models/account-deletion');
const renderError = require('../render-error');
const { coordinates: coordinateSchema, spotSearch } = require('../validation');
const { uploadImages, deleteImages } = require('../cloudinary');
const { prefectures, spotTypes, userSources, fishSpeciesLimits } = require('../spot-fields');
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
    properties: {
      id: String(spot._id), title: spot.title ?? '', location: spot.location ?? '',
      spotType: Object.hasOwn(spotTypes, spot.spotType) ? spotTypes[spot.spotType] : '',
      fishSpecies: spot.fishSpecies?.join('、') ?? ''
    }
  };
}

function mapSpots(spots) {
  return { type: 'FeatureCollection', features: spots.map(mapFeature).filter(Boolean) };
}

async function visibleSpots() {
  const withdrawn = await AccountDeletion.distinct('_id');
  const filter = { $nor: [{ author: { $in: withdrawn }, sourceType: { $in: userSources } }] };
  return { filter, withdrawn };
}

function cardSpots(filter, withdrawn) {
  return Spot.find(filter).sort({ _id: -1 }).select('title location prefecture spotType fishSpecies images.url reviews')
    .populate({ path: 'reviews', select: 'rating', match: { author: { $nin: withdrawn } } });
}

module.exports.home = async (req, res) => {
  const { filter, withdrawn } = await visibleSpots();
  const [spots, locations] = await Promise.all([
    cardSpots(filter, withdrawn).limit(6),
    Spot.find(filter).select('title location spotType fishSpecies geometry').lean()
  ]);
  res.render('home', { spots, prefectures, spotTypes, fishSpeciesLimits, search: {}, mapData: mapSpots(locations), mapPage: 'home' });
};

function showResults(onMap) {
  return async (req, res) => {
    const { value: search, error } = spotSearch.validate(req.query);
    if (error) return renderError(res, 400, '検索条件を確認してください。都道府県と対象魚をそれぞれ1つ指定できます。');

    const { filter, withdrawn } = await visibleSpots();
    const query = new URLSearchParams();
    if (search.prefecture) {
      filter.prefecture = search.prefecture;
      query.set('prefecture', search.prefecture);
    }
    if (search.fish) {
      filter.fishSpecies = search.fish;
      query.set('fish', search.fish);
    }
    const results = cardSpots(filter, withdrawn);
    const spots = await (onMap ? results.select('geometry') : results);
    const mapData = onMap ? mapSpots(spots) : null;
    res.render(onMap ? 'spots/index' : 'spots/list', {
      spots, mapData, search, prefectures, spotTypes, fishSpeciesLimits,
      querySuffix: query.size ? '?' + query : '',
      mapPage: onMap ? 'list' : null,
      pageTitle: onMap ? '地図' : '釣り場を探す'
    });
  };
}

module.exports.index = showResults(true);
module.exports.showList = showResults(false);

const fieldLabels = { title:'釣り場の名前', location:'所在地', description:'説明' };
const fieldLimits = { title:100, location:200, description:2000 };

function renderSpotForm(req, res, options = {}) {
  const { status = 200, fieldErrors = {}, message } = options;
  const spot = req.spot ?? null;
  const submitted = status === 200 ? spot : req.body?.spot;
  const fields = Object.fromEntries(Object.keys(fieldLabels).map(key => {
    const value = submitted?.[key];
    return [key, typeof value === 'string' ? value.slice(0, fieldLimits[key]) : ''];
  }));
  for (const key of ['prefecture', 'spotType']) fields[key] = submitted?.[key];
  fields.fishSpecies = Array.isArray(submitted?.fishSpecies)
    ? submitted.fishSpecies.slice(0, fishSpeciesLimits.inputCount).filter(value => typeof value === 'string' && value.trim())
    : [];
  const selectedImages = Array.isArray(req.body?.deleteImages) ? req.body.deleteImages.filter(value => typeof value === 'string') : [];
  return res.status(status).render(spot ? 'spots/edit' : 'spots/new', {
    spot, fields, selectedImages, fieldErrors, prefectures, spotTypes, fishSpeciesLimits, pageTitle: spot ? '釣り場を編集する' : '釣り場を投稿する',
    error: message ? [message] : res.locals.error
  });
}

module.exports.renderNewForm = renderSpotForm;
module.exports.renderEditForm = renderSpotForm;
module.exports.renderFormError = renderSpotForm;
module.exports.invalidSpot = (req, res, error) => {
  const fieldErrors = {};
  for (const detail of error.details) {
    const [group, key] = detail.path;
    if (group === 'spot' && Object.hasOwn(fieldLabels, key)) {
      fieldErrors[key] = fieldLabels[key] + 'を1〜' + fieldLimits[key] + '文字で入力してください。';
    } else if (group === 'spot' && key === 'prefecture') {
      fieldErrors.prefecture = '都道府県を選択してください。';
    } else if (group === 'spot' && key === 'spotType') {
      fieldErrors.spotType = '釣り場の種類を選択してください。';
    } else if (group === 'spot' && key === 'fishSpecies') {
      fieldErrors.fishSpecies = `対象魚は1種類${fishSpeciesLimits.length}文字、最大${fishSpeciesLimits.count}種類です。`;
    } else if (group === 'deleteImages') {
      fieldErrors.images = '削除対象の写真を確認してください。';
    }
  }
  return renderSpotForm(req, res, { status:400, fieldErrors, message:'入力内容を確認してください。写真は必要に応じて選び直してください。' });
};

module.exports.showSpot = async (req, res) => {
  const {id} = req.params;
  const { filter, withdrawn } = await visibleSpots();
  const spot = await Spot.findOne({ _id: id, ...filter }).select('title location description prefecture spotType fishSpecies images.url author reviews geometry deletionPending sourceType')
  .populate({
    path: 'reviews',
    match: { author: { $nin: withdrawn } },
    select: 'body rating author',
    populate: {
      path: 'author', select: 'username'
    }
  }).populate('author', 'username');
  if(!spot) {
    return renderError(res, 404, '釣り場が見つかりませんでした。');
  }
  const mapData = mapFeature(spot);
  res.render('spots/show', { spot, mapData, spotTypes, pageTitle: spot.title, mapPage: mapData ? 'detail' : null });
};


async function locate(location) {
  const result = await geocoder.forwardGeocode({ query: location, limit: 1 }).send();
  const coordinates = result.body?.features?.[0]?.geometry?.coordinates;
  return coordinateSchema.validate(coordinates).error ? null : { type: 'Point', coordinates };
}

function ownedVersion(spot, user) {
  return { _id: spot._id, author: user._id, sourceType: { $in: userSources }, __v: spot.__v ?? { $exists: false } };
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
  if (!geometry) return renderSpotForm(req, res, { status:400, fieldErrors:{ location:'入力した場所を地図で確認できませんでした。地名や住所を確認してください。' } });

  const spot = new Spot({ ...fields, geometry, author: req.user._id, sourceType: 'user', verificationStatus: 'unverified' });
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
    return renderSpotForm(req, res, { status:400, fieldErrors:{ images:'削除対象の写真を確認してください。' } });
  }

  const retained = spot.images.filter(({ filename }) => !selected.has(filename));
  const files = req.files || [];
  if (files.length && retained.length + files.length > maxImages) {
    return renderSpotForm(req, res, { status:413, fieldErrors:{ images:'写真は既存分と合わせて3枚までです。選び直してください。' } });
  }

  const storedGeometryIsValid = !coordinateSchema.validate(spot.geometry?.coordinates).error;
  const geometry = fields.location === spot.location && storedGeometryIsValid
    ? spot.geometry
    : await locate(fields.location);
  if (!geometry) return renderSpotForm(req, res, { status:400, fieldErrors:{ location:'入力した場所を地図で確認できませんでした。地名や住所を確認してください。' } });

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
