const express = require('express');
const router = express.Router();
const store = require('../controllers/store.controller');
const { authenticate, optionalAuthenticate } = require('../middlewares/auth.middleware');

// Discovery, search and storefront are public, but personalise (favourite flag) for a
// signed-in customer.
router.get('/discover', optionalAuthenticate, store.discover);
router.get('/search', optionalAuthenticate, store.search);

// Store favourites (signed-in customers). Declared before '/:id' so it is not shadowed.
router.get('/favorites', authenticate, store.listFavorites);
router.post('/:id/favorite', authenticate, store.addFavorite);
router.delete('/:id/favorite', authenticate, store.removeFavorite);

router.get('/:id', optionalAuthenticate, store.storefront);

module.exports = router;
