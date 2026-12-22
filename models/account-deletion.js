const { Schema, model } = require('mongoose');

const schema = new Schema({
  _id: Schema.Types.ObjectId,
  requestedAt: { type: Date, required: true },
  completedAt: Date,
  expiresAt: Date,
  reviewIds: { type: [Schema.Types.ObjectId], default: undefined },
  imageIds: { type: [String], default: undefined }
}, { versionKey: false, collection: 'account_deletions' });

schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = model('AccountDeletion', schema);
