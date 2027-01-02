const express = require('express');
const Joi = require('joi');
const { randomUUID } = require('node:crypto');
const { replyAddress } = require('../contact-mail');

const categories = ['掲載情報について', '権利侵害・個人情報について', '不具合について', 'その他'];
// A single bare address only. Reject control characters, whitespace, and address-list syntax before trimming.
const input = Joi.object({
  name: Joi.string().trim().max(60).allow(''),
  email: Joi.string().max(254).pattern(replyAddress)
    .email({ tlds: false }).required(),
  category: Joi.string().valid(...categories).required(),
  message: Joi.string().trim().min(1).max(2000).required(),
  consent: Joi.string().valid('yes').required(),
  website: Joi.string().allow('').max(0),
  ticket: Joi.string().guid({ version: 'uuidv4' }).required()
}).required();

function createContactRouter(send) {
  const router = express.Router();
  const ticketLifetime = 30 * 60 * 1000;
  const claimed = new Map();
  const ipAttempts = new Map();
  const ipWindow = 15 * 60 * 1000;
  const day = 24 * 60 * 60 * 1000;
  let resetAt = 0;
  let total = 0;

  function render(req, res, status = 200, fields = {}, contactError = '', retry = true) {
    const now = Date.now();
    if (!req.session.contactTicket || req.session.contactTicket.until <= now) {
      req.session.contactTicket = { id: randomUUID(), until: now + ticketLifetime };
    }
    return res.status(status).render('contact', {
      pageTitle: 'お問い合わせ', categories, fields, contactError,
      retry: Boolean(send) && retry && !req.session.contactTicket.claimed,
      configured: Boolean(send), ticket: req.session.contactTicket.id
    });
  }

  router.get('/', (req, res) => render(req, res));
  router.post('/', async (req, res) => {
    const fields = Object.fromEntries(Object.entries({ name: 60, email: 254, category: 40, message: 2000 })
      .map(([key, max]) => [key, typeof req.body?.[key] === 'string' ? req.body[key].slice(0, max) : '']));
    fields.consent = req.body?.consent === 'yes';
    if (!send) return render(req, res, 503, fields, '現在フォームから送信できません。メール窓口をご利用ください。');
    if (req.body?.website) return render(req, res, 400, fields, '送信内容を確認してください。');
    const { error, value } = input.validate(req.body);
    if (error) return render(req, res, 400, fields, '必須項目・メールアドレス・文字数と、同意欄を確認してください。');

    const now = Date.now();
    const ticket = req.session.contactTicket;
    if (ticket?.id !== value.ticket || ticket.until <= now) {
      return render(req, res, 409, fields, 'フォームの状態が変わりました。送信済みでないことを確認してください。', false);
    }
    for (const [id, until] of claimed) if (until <= now) claimed.delete(id);
    if (ticket.claimed || claimed.has(ticket.id)) return render(req, res, 409, fields, 'このフォームは送信済みか処理中です。再送せず、結果を確認してください。', false);
    if (now >= resetAt) {
      resetAt = now + day;
      total = 0;
    }
    for (const [ip, entry] of ipAttempts) if (entry.until <= now) ipAttempts.delete(ip);
    const ip = req.ip;
    const attempt = ipAttempts.get(ip) ?? { count: 0, until: now + ipWindow };
    if (attempt.count >= 3 || total >= 30) {
      const next = total >= 30 ? resetAt : attempt.until;
      res.set('Retry-After', String(Math.ceil((next - now) / 1000)));
      return render(req, res, 429, fields, '送信回数の上限に達しました。時間をおくか、メール窓口をご利用ください。');
    }

    attempt.count++;
    ipAttempts.set(ip, attempt);
    total++;
    claimed.set(ticket.id, ticket.until);
    ticket.claimed = true;
    try {
      // Only persist the ticket state. Never save submitted fields in the session.
      await new Promise((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
    } catch {
      return render(req, res, 503, fields, '送信を開始できませんでした。メール窓口をご利用ください。', false);
    }
    const result = await send(value).catch(() => 'unknown');
    if (result === 'accepted') {
      delete req.session.contactTicket;
      req.flash('success', 'お問い合わせを受け付けました。');
      return res.redirect(303, '/contact');
    }
    if (result === 'rejected') {
      claimed.delete(ticket.id);
      delete ticket.claimed;
      return render(req, res, 503, fields, '送信できませんでした。もう一度試すか、メール窓口をご利用ください。');
    }
    return render(req, res, 503, fields, '送信結果を確認できませんでした。重複を避けるため再送せず、必要に応じてメール窓口に送信状況をお問い合わせください。', false);
  });
  return router;
}

module.exports = createContactRouter;
