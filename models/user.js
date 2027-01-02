//passport関連をインストールしてから作る
const mongoose = require('mongoose');
const { pbkdf2 } = require('node:crypto');
const { promisify } = require('node:util');
const { Schema } = mongoose;
const { default: passportLocalMongoose } = require('passport-local-mongoose');
const derivePasswordHash = promisify(pbkdf2);

const userSchema = new Schema({
  termsVersion: { type: String, immutable: true },
  privacyVersion: { type: String, immutable: true },
  consentedAt: { type: Date, immutable: true },
  authVersion: { type: Number, default: 0 },
  restrictedAt: Date,
  //ユーザー名・パスワード・salt(ソルト)はpassportLocalMongooseによって自動生成される
  email: {
    type: String,
    required: true,
    unique: true
  }
});

userSchema.plugin(passportLocalMongoose, {
  // A 32-byte salt identifies hashes written with the original plugin defaults.
  // Separate the new parameters by salt length so existing passwords still work.
  saltlen: 48,
  async generateHash(password, salt) {
    if (salt.length === 64) {
      const hash = await derivePasswordHash(password, salt, 25000, 512, 'sha256');
      // The old 512-byte result takes 16 SHA-256 blocks. Keep the total
      // work close to both new-account verification and the plugin's dummy hash.
      await derivePasswordHash(password, salt, 200000, 32, 'sha256');
      return hash;
    }
    return derivePasswordHash(password, salt, 600000, 32, 'sha256');
  },
  errorMessages: {
    UserExistsError: 'そのユーザー名はすでに使われています',
    MissingPasswordError:'パスワードが指定されていません',
    AttemptTooSoonError: 'アカウントは現在ロックされています。しばらく経ってからもう一度お試しください',
    TooManyAttemptsError: 'ログイン試行の失敗回数が多すぎるためアカウントがロックされました',
    NoSaltValueStoredError: '認証できません。ソルト値が保存されていません',
    IncorrectPasswordError: 'パスワードまたはユーザー名が間違っています',
    IncorrectUsernameError: 'パスワードまたはユーザー名が間違っています',
    MissingUsernameError: 'ユーザー名が指定されていません'
  }
});

// Older accounts can have addresses stored with mixed case.
userSchema.statics.emailOwner = function (email, excluding) {
  const filter = { email };
  if (excluding) filter._id = { $ne: excluding };
  return this.exists(filter).collation({ locale: 'en', strength: 2 });
};

// Sessions created before Phase 2-8 have version zero until a credential changes.
userSchema.statics.sessionFilter = function (identity) {
  const version = identity?.version ?? 0;
  if (!mongoose.isObjectIdOrHexString(identity?.id) || !Number.isSafeInteger(version) || version < 0) return null;
  return { _id: identity.id, restrictedAt: null, authVersion: version === 0 ? { $in: [null, 0] } : version };
};

module.exports = mongoose.model('User', userSchema);
