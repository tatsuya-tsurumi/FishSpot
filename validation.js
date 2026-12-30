const Joi = require('joi');
const { renderBrowserError } = require('./render-error');
const { prefectures, spotTypes, fishSpeciesLimits } = require('./spot-fields');

const username = Joi.string().trim().min(3).max(30).pattern(/^[\p{L}\p{N}_-]+$/u).required();
const email = Joi.string().trim().lowercase().max(254).email().required();
const newPassword = Joi.string().min(15).max(128).required();

const text = (max) => Joi.string().trim().min(1).max(max).required();
const reviewCreate = Joi.object({
  review: Joi.object({
    body: text(1000),
    rating: Joi.any().valid('1', '2', '3', '4', '5').required()
  }).required()
}).required();
const coordinates = Joi.array().ordered(
  Joi.number().strict().min(-180).max(180).required(),
  Joi.number().strict().min(-90).max(90).required()
).length(2).required();

const fishSpecies = Joi.array()
  .items(Joi.string().strict().allow(''))
  .max(fishSpeciesLimits.inputCount)
  .custom((items, helpers) => {
    const names = [...new Set(items.map(name => name.trim()).filter(Boolean))];
    if (names.length > fishSpeciesLimits.count || names.some(name => name.length > fishSpeciesLimits.length)) {
      return helpers.error('any.invalid');
    }
    return names;
  });

const spot = Joi.object({
  longitude: Joi.number().min(-180).max(180).required(),
  latitude: Joi.number().min(-90).max(90).required(),
  title: text(100),
  location: text(200),
  prefecture: Joi.string().valid(...prefectures).required(),
  spotType: Joi.string().valid(...Object.keys(spotTypes)).required(),
  fishSpecies: fishSpecies.default([]),
  description: text(2000)
}).required();

const addressLookup = Joi.object({ address: text(200) }).required();
const spotCreate = Joi.object({ spot }).required();
const spotUpdate = spotCreate.keys({
  deleteImages: Joi.array().items(Joi.string().min(1).max(512)).max(3).unique()
});
const spotTitleSearchMaxLength = 100;
const spotSearch = Joi.object({
  prefecture: Joi.string().valid('', ...prefectures).default(''),
  title: Joi.string().trim().max(spotTitleSearchMaxLength).pattern(/^[^\0]*$/u).allow('').default('')
}).required();

function validateForm(schema, message, onError) {
  return (req, res, next) => {
    const { error, value } = schema.validate(req.body, { abortEarly: !onError });
    if (error) return onError ? onError(req, res, error) : renderBrowserError(res, 400, message);
    req.body = value;
    next();
  };
}

function noFormFields(req, res, next) {
  if (Object.keys(req.body || {}).length) return renderBrowserError(res, 400, '入力を確認してください。');
  next();
}

module.exports = { username, email, newPassword, spotCreate, spotUpdate, spotSearch, spotTitleSearchMaxLength, addressLookup, reviewCreate, coordinates, fishSpecies, validateForm, noFormFields };
