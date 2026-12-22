const Joi = require('joi');
const { fishSpeciesLimits } = require('./spot-fields');

const username = Joi.string().trim().min(3).max(30).pattern(/^[\p{L}\p{N}_-]+$/u).required();
const email = Joi.string().trim().lowercase().max(254).email().required();
const newPassword = Joi.string().min(15).max(128).required();

const text = (max) => Joi.string().trim().min(1).max(max).required();
const spot = Joi.object({
  title: text(100),
  location: text(200),
  aim: text(100),
  description: text(2000)
}).required();

const spotCreate = Joi.object({ spot }).required();
const spotUpdate = spotCreate.keys({
  deleteImages: Joi.array().items(Joi.string().min(1).max(512)).max(3).unique()
});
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

function validateForm(schema, message, onError) {
  return (req, res, next) => {
    const { error, value } = schema.validate(req.body, { abortEarly: !onError });
    if (error) return onError ? onError(req, res, error) : res.status(400).send(message);
    req.body = value;
    next();
  };
}

function noFormFields(req, res, next) {
  if (Object.keys(req.body || {}).length) return res.status(400).send('入力を確認してください。');
  next();
}

module.exports = { username, email, newPassword, spotCreate, spotUpdate, reviewCreate, coordinates, fishSpecies, validateForm, noFormFields };
