const { promisify } = require('node:util');
const Spot = require('../models/spot');
const Review = require('../models/review');
const AccountDeletion = require('../models/account-deletion');
const renderError = require('../render-error');
const { coordinates: coordinateSchema, spotSearch, spotTitleSearchMaxLength } = require('../validation');
const { uploadImages, deleteImages, recoverImagesAfterWriteError } = require('../cloudinary');
const { prefectures, spotTypes, userSources, fishSpeciesLimits } = require('../spot-fields');
const { getWeather } = require('../spot-weather');
const { maxImages } = require('../spot-images');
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

function cardSpots(filter, withdrawn, order = { _id: -1 }) {
  return Spot.find(filter).sort(order).select('title location prefecture spotType fishSpecies images.url images.officialPhoto reviews')
    .populate({ path: 'reviews', select: 'rating', match: { author: { $nin: withdrawn } } });
}

module.exports.home = async (req, res) => {
  const { filter, withdrawn } = await visibleSpots();
  const spots = await cardSpots(filter, withdrawn).limit(3);
  res.render('home', { spots, prefectures, spotTypes, spotTitleSearchMaxLength, search: {} });
};

function showResults(onMap) {
  return async (req, res) => {
    const { page: requestedPage, ...filters } = req.query;
    // Express's simple query parser can expose bracket notation as literal keys.
    const nestedPageKeys = Object.keys(filters).filter(key => key.startsWith('page['));
    for (const key of nestedPageKeys) delete filters[key];
    const { value: search, error } = spotSearch.validate(filters);
    if (error) return renderError(res, 400, `検索条件を確認してください。都道府県は1つ、釣り場名は${spotTitleSearchMaxLength}文字まで指定できます。`);

    const { filter, withdrawn } = await visibleSpots();
    const query = new URLSearchParams();
    if (search.prefecture) {
      filter.prefecture = search.prefecture;
      query.set('prefecture', search.prefecture);
    }
    if (search.title) {
      const literalTitle = search.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.title = new RegExp(literalTitle, 'i');
      query.set('title', search.title);
    }
    let pagination;
    const results = cardSpots(filter, withdrawn, onMap ? undefined : { createdAt: -1, _id: -1 });
    if (!onMap) {
      const pageSize = 12;
      const total = await Spot.countDocuments(filter);
      const last = Math.max(1, Math.ceil(total / pageSize));
      const validPage = !nestedPageKeys.length && typeof requestedPage === 'string' && !/\D/.test(requestedPage);
      const parsed = validPage ? Number(requestedPage) : 1;
      const page = Math.min(last, Math.max(1, parsed));
      const offset = (page - 1) * pageSize;
      results.skip(offset).limit(pageSize);
      pagination = { page, last, offset, total, query };
    }
    const spots = await (onMap ? results.select('geometry') : results);
    const mapData = onMap ? mapSpots(spots) : null;
    res.render(onMap ? 'spots/index' : 'spots/list', {
      spots, mapData, search, prefectures, spotTypes, spotTitleSearchMaxLength, pagination,
      browsePage: onMap ? 'map' : 'list',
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
  const point = status === 200 ? spot?.geometry?.coordinates : [submitted?.longitude, submitted?.latitude];
  const coordinates = status === 200 ? point : point.map(value =>
    typeof value === 'number' || (typeof value === 'string' && value.trim()) ? Number(value) : NaN);
  if (!coordinateSchema.validate(coordinates).error) {
    [fields.longitude, fields.latitude] = coordinates;
  }
  const selectedImages = Array.isArray(req.body?.deleteImages) ? req.body.deleteImages.filter(value => typeof value === 'string') : [];
  return res.status(status).render(spot ? 'spots/edit' : 'spots/new', {
    spot, fields, selectedImages, fieldErrors, prefectures, spotTypes, fishSpeciesLimits, spotPage: 'form', mapPage: 'picker', pageTitle: spot ? '釣り場を編集する' : '釣り場を投稿する',
    error: message ? [message] : res.locals.error
  });
}

module.exports.renderNewForm = renderSpotForm;
module.exports.renderEditForm = renderSpotForm;
module.exports.renderFormError = renderSpotForm;
module.exports.validateLocationPrefecture = (req, res, next) => {
  const { location, prefecture } = req.body.spot;
  const saved = req.spot;
  if (saved && location === saved.location?.trim() && prefecture === saved.prefecture) return next();

  const inferred = prefectures.find(name => location.startsWith(name));
  if (!inferred || inferred === prefecture) return next();

  return renderSpotForm(req, res, {
    status: 400,
    fieldErrors: { prefecture: `所在地は${inferred}で始まっています。所在地と都道府県を確認してください。` },
    message: '入力内容を確認してください。写真は必要に応じて選び直してください。'
  });
};
module.exports.invalidSpot = (req, res, error) => {
  const fieldErrors = {};
  for (const detail of error.details) {
    const [group, key] = detail.path;
    if (group === 'spot' && Object.hasOwn(fieldLabels, key)) {
      fieldErrors[key] = fieldLabels[key] + 'を1〜' + fieldLimits[key] + '文字で入力してください。';
    } else if (group === 'spot' && (key === 'longitude' || key === 'latitude')) {
      fieldErrors.position = '地図上で釣り場の位置を指定してください。';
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
  const spot = await Spot.findOne({ _id: id, ...filter }).select('title location description prefecture spotType fishSpecies images.url images.officialPhoto author reviews geometry deletionPending sourceType sourceUrl verificationStatus verifiedAt')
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
  if (req.session?.reportReceipt === String(spot._id)) {
    delete req.session.reportReceipt;
    res.locals.success.push('報告を受け付けました。ご協力ありがとうございます。運営者が内容を確認します。');
  }
  const mapData = mapFeature(spot);
  const source = URL.parse(spot.sourceUrl ?? '');
  const sourceLink = source && ['http:', 'https:'].includes(source.protocol) && !source.username && !source.password
    ? source.href : null;
  const sourceCheckedOn = spot.verifiedAt?.toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo' });
  res.render('spots/show', { spot, mapData, spotTypes, sourceLink, sourceCheckedOn,
    pageTitle: spot.title, spotPage: 'detail', mapPage: mapData ? 'detail' : null });
};


module.exports.weather = async (req, res) => {
  if (Object.keys(req.query).length) return res.status(400).json({});
  if (req.method === 'HEAD') return res.status(204).end();
  const { filter } = await visibleSpots();
  const spot = await Spot.findOne({ _id: req.params.id, ...filter, deletionPending: { $ne: true } })
    .select('geometry').lean();
  const point = spot?.geometry?.coordinates;
  if (coordinateSchema.validate(point).error) return res.status(404).json({});
  const { status, data } = await getWeather(point);
  if (status === 429) res.set('Retry-After', '60');
  return res.status(status).json(data ?? {});
};

function ownedVersion(spot, user) {
  return { _id: spot._id, author: user._id, sourceType: { $in: userSources }, __v: spot.__v ?? { $exists: false } };
}

module.exports.createSpot = async (req, res) => {
  const { spot: { longitude, latitude, ...fields } } = req.body;
  const geometry = { type: 'Point', coordinates: [longitude, latitude] };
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
  const { spot: { longitude, latitude, ...fields } } = req.body;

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

  const geometry = { type: 'Point', coordinates: [longitude, latitude] };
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
    return renderError(res, 409, 'スポットが変更されました。編集画面を開き直してください。');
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
  if (!spot) return renderError(res, 409, 'スポットが変更されました。画面を開き直してください。');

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
  if (!deleted) return renderError(res, 409, 'スポットが変更されました。画面を開き直してください。');

  const cleanedUp = await deleteImages(deleted.images);
  req.flash(cleanedUp ? 'success' : 'error', cleanedUp ? '削除が完了しました' : 'スポットを削除しましたが、一部の写真を削除できませんでした');
  if (!cleanedUp) return res.redirect('/spots');
  // Persist the flash before the browser follows the redirect.
  await promisify(req.session.save).call(req.session);
  res.redirect('/');
};
