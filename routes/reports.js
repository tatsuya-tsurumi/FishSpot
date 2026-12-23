const express = require('express');
const Joi = require('joi');
const { isObjectIdOrHexString } = require('mongoose');
const Spot = require('../models/spot');
const Review = require('../models/review');
const AccountDeletion = require('../models/account-deletion');
const Report = require('../models/report');
const reportReasons = require('../report-reasons');
const { userSources } = require('../spot-fields');
const { validSpotId } = require('../middleware');
const limitRequests = require('../rate-limit');
const renderError = require('../render-error');

const router = express.Router({ mergeParams: true });
const limitReports = limitRequests(5, undefined, { rolling: true });
const dedupeMs = 10 * 60 * 1000;
const maxRecent = 10000;
const recent = new Map();
const schemas = Object.fromEntries(Object.entries(reportReasons).map(([type, reasons]) => [type, Joi.object({
  reason: Joi.string().valid(...Object.keys(reasons)).required(),
  description: Joi.string().trim().max(1000).when('reason', {
    is: 'other', then: Joi.string().required(), otherwise: Joi.string().allow('')
  })
}).required()]));

async function loadTarget(req, res, next) {
  const { id, reviewId } = req.params;
  if (reviewId !== undefined && !isObjectIdOrHexString(reviewId)) {
    return renderError(res, 400, 'レビューIDが無効です。');
  }
  const spot = await Spot.findOne({ _id: id, deletionPending: { $ne: true } })
    .select('_id title sourceType author reviews').lean();
  if (!spot || (userSources.includes(spot.sourceType ?? null) && spot.author && await AccountDeletion.exists({ _id: spot.author }))) {
    return renderError(res, 404, '報告対象が見つかりませんでした。');
  }
  const type = reviewId === undefined ? 'spot' : 'review';
  let targetId = spot._id;
  if (type === 'review') {
    const review = spot.reviews?.some(id => id.equals(reviewId)) &&
      await Review.findById(reviewId).select('_id body author').lean();
    if (!review || (review.author && await AccountDeletion.exists({ _id: review.author }))) {
      return renderError(res, 404, '報告対象が見つかりませんでした。');
    }
    targetId = review._id;
    req.reportExcerpt = review.body?.slice(0, 160);
  }
  const spotPath = '/spots/' + spot._id;
  req.reportTarget = { type, targetId, spotId: spot._id, title: spot.title, spotPath,
    formPath: type === 'spot' ? spotPath + '/reports' : spotPath + '/reviews/' + targetId + '/report' };
  next();
}

function renderForm(req, res, status = 200, fields = {}, errors = {}) {
  res.status(status).render('reports/new', {
    pageTitle: '不適切な情報を報告する', target: req.reportTarget, excerpt: req.reportExcerpt,
    reasons: reportReasons[req.reportTarget.type], fields, errors
  });
}

async function submitReport(req, res) {
  const target = req.reportTarget;
  const { error, value } = schemas[target.type].validate(req.body, { abortEarly: false });
  if (error) {
    const fields = {
      reason: typeof req.body?.reason === 'string' ? req.body.reason : '',
      description: typeof req.body?.description === 'string' ? req.body.description.slice(0, 1000) : ''
    };
    const errors = {};
    for (const detail of error.details) {
      if (detail.path[0] === 'reason') errors.reason = '報告理由を選択してください。';
      else if (detail.path[0] === 'description') {
        errors.description = detail.type === 'string.max' ? '補足説明は1,000文字以内で入力してください。'
          : fields.reason === 'other' ? '「その他」の場合は補足説明を入力してください。' : '補足説明を確認してください。';
      } else errors.form = '入力項目を確認してください。';
    }
    return renderForm(req, res, 400, fields, errors);
  }

  const now = Date.now();
  for (const [key, expiresAt] of recent) {
    if (expiresAt > now) break;
    recent.delete(key);
  }
  const key = [req.sessionID, target.type, target.targetId, value.reason].join(':');
  if (recent.has(key)) return renderForm(req, res, 429, value, { form: '同じ報告を続けて送信できません。10分ほど時間をおいてください。' });
  if (recent.size >= maxRecent) return renderForm(req, res, 429, value, { form: '時間をおいて再度お試しください。' });

  // Reserve before saving, including in-flight requests and uncertain DB outcomes.
  recent.set(key, now + dedupeMs);
  await Report.create({
    targetType: target.type, targetId: target.targetId, spotId: target.spotId,
    reason: value.reason, description: value.description
  });
  req.session.reportReceipt = String(target.spotId);
  res.redirect(303, target.spotPath);
}

for (const route of ['/reports', '/reviews/:reviewId/report']) {
  router.route(route)
    .get(validSpotId, loadTarget, (req, res) => renderForm(req, res))
    .post(validSpotId, limitReports, loadTarget, submitReport);
}

module.exports = router;
