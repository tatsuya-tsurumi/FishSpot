const express = require('express');
const { guardWrite } = require('../write-gate');
const router = express.Router({mergeParams: true});
const { isLoggedIn, validSpotId, isReviewAuthor } = require('../middleware');
const Reviews = require('../controllers/reviews');
const { reviewCreate, validateForm, noFormFields } = require('../validation');


router.post('/', isLoggedIn, validSpotId,
  validateForm(reviewCreate, 'レビューの入力を確認してください。'), guardWrite(Reviews.createReview));

router.delete('/:reviewId', isLoggedIn, validSpotId, isReviewAuthor, noFormFields, guardWrite(Reviews.deleteReview));

module.exports = router;
