const mongoose = require('mongoose');
const reasons = require('../report-reasons');
const { Schema } = mongoose;
const retentionSeconds = 90 * 24 * 60 * 60;

const moderationActions = Object.freeze(['delete-spot', 'delete-review', 'correct-spot', 'restrict-account']);
const actionSchema = new Schema({
  action: { type: String, enum: moderationActions, required: true },
  objectId: { type: Schema.Types.ObjectId, required: true },
  startedAt: { type: Date, required: true },
  finishedAt: Date,
  reason: { type: String, required: true, maxlength: 1000 },
  outcome: { type: String, enum: ['running', 'applied', 'check-required', 'not-applied'], required: true },
  checkedAt: Date,
  checkNote: { type: String, maxlength: 1000 },
  corrected: {
    description: { type: String, maxlength: 2000 },
    rules: { type: String, maxlength: 2000 },
    fishingStatus: String
  },
  imageIds: { type: [String], default: undefined },
  reviewIds: { type: [Schema.Types.ObjectId], default: undefined }
});

const reportSchema = new Schema({
  targetType: { type: String, enum: ['spot', 'review'], required: true },
  targetId: { type: Schema.Types.ObjectId, required: true },
  spotId: { type: Schema.Types.ObjectId, required: true },
  reason: {
    type: String,
    required: true,
    validate(value) { return Object.hasOwn(reasons[this.targetType] ?? {}, value); }
  },
  description: { type: String, trim: true, maxlength: 1000, required() { return this.reason === 'other'; } },
  status: { type: String, enum: ['open', 'resolved', 'dismissed'], required: true, default: 'open' },
  resolutionNote: { type: String, trim: true, maxlength: 1000 },
  createdAt: { type: Date, default: Date.now, immutable: true },
  resolvedAt: Date,
  moderation: { type: [actionSchema], default: undefined, select: false }
});

reportSchema.pre('validate', function () {
  if (this.status === 'open' && this.resolvedAt != null) {
    this.invalidate('resolvedAt', 'Open reports have no resolution date');
  }
});

reportSchema.index({ status: 1, createdAt: 1, _id: 1 });
reportSchema.index({ resolvedAt: 1 }, {
  expireAfterSeconds: retentionSeconds,
  partialFilterExpression: { status: { $in: ['resolved', 'dismissed'] } }
});

module.exports = mongoose.model('Report', reportSchema);
module.exports.moderationActions = moderationActions;
