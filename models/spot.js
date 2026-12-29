const mongoose = require('mongoose');
const { Schema } = mongoose;
const {
  prefectures, spotTypes, facilityStatuses, fishingStatuses, sourceTypes, verificationStatuses
} = require('../spot-fields');
const { coordinates, fishSpecies } = require('../validation');

function normalizeFishSpecies(value) {
  const result = fishSpecies.validate(value);
  if (result.error) throw new mongoose.Error.CastError('fishSpecies array', value, 'fishSpecies', result.error);
  return result.value;
}

function validSourceUrl(value) {
  if (!/^https?:\/\/[^/?#]/i.test(value) || /[\s\\\x00-\x1f\x7f]/u.test(value)) return false;
  try {
    const url = new URL(value);
    return !!url.hostname && !url.username && !url.password;
  } catch {
    return false;
  }
}

function isOfficial() {
  return this.sourceType === 'official';
}

function needsEvidence() {
  return isOfficial.call(this) || this.verificationStatus === 'verified';
}

const pointSchema = new Schema({
  type: { type: String, enum: ['Point'], required: true },
  coordinates: {
    type: [Number],
    default: undefined,
    required: true,
    validate: value => !coordinates.validate(value).error
  }
}, { _id: false });

const officialPhotoSchema = new Schema({
  sha256: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
  author: { type: String, required: true },
  photoOrigin: { type: String, enum: ['operator'] },
  sourcePageUrl: { type: String, required() { return this.photoOrigin !== 'operator'; } },
  license: { type: String, required() { return this.photoOrigin !== 'operator'; } },
  licenseUrl: { type: String, required() { return this.photoOrigin !== 'operator'; } },
  photographedAt: {
    type: String,
    required() { return this.photoOrigin === 'operator'; },
    validate(value) { return this.photoOrigin !== 'operator' || /^\d{4}-(?:0[1-9]|1[0-2])$/u.test(value); }
  },
  subjectType: { type: String, enum: ['actual', 'surrounding'], required: true },
  modification: { type: String, required: true },
  licenseCheckedAt: { type: String, required: true },
  creditRequired: { type: Boolean, required: true },
  attribution: { type: String, required() { return this.creditRequired; } }
}, { _id: false });

officialPhotoSchema.pre('validate', function () {
  if (this.photoOrigin !== 'operator') return;
  for (const field of ['sourcePageUrl', 'license', 'licenseUrl']) {
    if (this[field] !== undefined) this.invalidate(field, 'Operator photos cannot specify an external source or license');
  }
  if (this.subjectType !== 'actual') this.invalidate('subjectType', 'An operator photo must be a site photo');
  if (!this.creditRequired) this.invalidate('creditRequired', 'Operator photos require attribution');
});

const spotSchema = new Schema({
  title: String,
  location: String,
  description: String,
  prefecture: { type: String, enum: prefectures },
  spotType: { type: String, enum: Object.keys(spotTypes) },
  fishSpecies: {
    type: [String],
    default: [],
    set: normalizeFishSpecies,
    validate: value => {
      const normalized = fishSpecies.validate(value);
      return !normalized.error && normalized.value.length === value.length &&
        normalized.value.every((name, index) => name === value[index]);
    }
  },
  fee: { type: String, trim: true, maxlength: 300 },
  openingHours: { type: String, trim: true, maxlength: 300 },
  parking: { type: String, enum: facilityStatuses, default: 'unknown', required: true },
  toilet: { type: String, enum: facilityStatuses, default: 'unknown', required: true },
  fishingStatus: { type: String, enum: fishingStatuses, default: 'unknown', required: true },
  rules: { type: String, trim: true, maxlength: 2000 },
  sourceType: { type: String, enum: sourceTypes, default: 'user', required: true },
  sourceUrl: { type: String, trim: true, maxlength: 2048, required: needsEvidence, validate: validSourceUrl },
  verifiedAt: { type: Date, max: Date.now, required: needsEvidence },
  verificationStatus: { type: String, enum: verificationStatuses, default: 'unverified', required: true },
  externalId: { type: String, trim: true, maxlength: 200, required: isOfficial },
  deletionPending: Boolean,
  images: [{ url: String, filename: String, officialPhoto: officialPhotoSchema }],
  author: { type: Schema.Types.ObjectId, ref: 'User' },
  reviews: [{ type: Schema.Types.ObjectId, ref: 'Review' }],
  geometry: { type: pointSchema, required: true }
}, { timestamps: true });

spotSchema.index({ prefecture: 1 });
spotSchema.index({ fishSpecies: 1 });
spotSchema.index({ externalId: 1 }, {
  unique: true,
  partialFilterExpression: { sourceType: 'official', externalId: { $type: 'string' } }
});

spotSchema.pre('validate', function () {
  if (!this.isNew && !this.isModified('sourceType') && [null, 'community'].includes(this.sourceType)) {
    this.sourceType = 'user';
  }
  if (!isOfficial.call(this) && this.externalId != null) {
    this.invalidate('externalId', 'externalId is reserved for official spots');
  }
});

// Evidence is validated together on document save. Ordinary partial writes
// can update other fields but cannot bypass those cross-field requirements.
const evidenceFields = new Set(['sourceType', 'sourceUrl', 'verifiedAt', 'verificationStatus', 'externalId']);
function validatePartialUpdate() {
  const update = this.getUpdate();
  if (!update) return;
  if (Array.isArray(update) || this.getOptions().upsert) {
    throw new Error('Use Spot document validation for new or imported records');
  }
  for (const [operation, values] of Object.entries(update)) {
    const fields = operation === '$rename' ? [...Object.keys(values), ...Object.values(values)]
      : operation.startsWith('$') ? Object.keys(values) : [operation];
    for (const field of fields) {
      const [root] = field.split('.');
      if (evidenceFields.has(root)) throw new Error('Use Spot document validation to change source evidence');
      if ((root === 'fishSpecies' || root === 'geometry') &&
          (field !== root || (operation.startsWith('$') && operation !== '$set'))) {
        throw new Error('Set the complete species array or GeoJSON point');
      }
    }
  }
  this.setOptions({ runValidators: true });
}

spotSchema.pre(['updateOne', 'updateMany', 'findOneAndUpdate'], validatePartialUpdate);

module.exports = mongoose.model('Spot', spotSchema);
