const express = require('express');
const router = express.Router({mergeParams: true});
const { isLoggedIn, validSpotId, isReviewAuthor } = require('../middleware');
const Reviews = require('../controllers/reviews');


router.post('/', isLoggedIn, validSpotId, Reviews.createReview);

router.delete('/:reviewId', isLoggedIn, validSpotId, isReviewAuthor, Reviews.deleteReview);

module.exports = router;