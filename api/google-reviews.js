'use strict';

var DEFAULT_CACHE_SECONDS = 432000;
var EXCLUDED_AUTHOR_NAME = 'Neex Creative';

function getCacheSeconds(value) {
  var parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_CACHE_SECONDS;
}

function getLocalizedText(value) {
  return value && typeof value.text === 'string' ? value.text : '';
}

function mapReview(review) {
  var author = review && review.authorAttribution ? review.authorAttribution : {};

  return {
    name: typeof author.displayName === 'string' ? author.displayName : '',
    photo: typeof author.photoUri === 'string' ? author.photoUri : '',
    rating: review && typeof review.rating === 'number' ? review.rating : null,
    text: getLocalizedText(review && review.text),
    relativeTime: review && typeof review.relativePublishTimeDescription === 'string'
      ? review.relativePublishTimeDescription
      : '',
    googleMapsUri: review && typeof review.googleMapsUri === 'string' ? review.googleMapsUri : ''
  };
}

function mapPlace(place) {
  var reviews = Array.isArray(place && place.reviews) ? place.reviews : [];

  return {
    businessName: getLocalizedText(place && place.displayName),
    rating: place && typeof place.rating === 'number' ? place.rating : null,
    userRatingCount: place && Number.isFinite(place.userRatingCount) ? place.userRatingCount : null,
    reviews: reviews
      .filter(function (review) {
        return !review || !review.authorAttribution ||
          review.authorAttribution.displayName !== EXCLUDED_AUTHOR_NAME;
      })
      .map(mapReview)
  };
}

async function handler(request, response) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (request.method && request.method !== 'GET') {
    response.setHeader('Allow', 'GET');
    return response.status(405).json({ error: 'Method not allowed.' });
  }

  var apiKey = process.env.GOOGLE_PLACES_API_KEY;
  var placeId = process.env.GOOGLE_PLACE_ID;

  if (!apiKey || !placeId) {
    response.setHeader('Cache-Control', 'no-store');
    return response.status(503).json({ error: 'Google Reviews are unavailable.' });
  }

  try {
    var endpoint = 'https://places.googleapis.com/v1/places/' + encodeURIComponent(placeId);
    var googleResponse = await fetch(endpoint, {
      headers: {
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'displayName,rating,userRatingCount,reviews'
      }
    });

    if (!googleResponse.ok) {
      response.setHeader('Cache-Control', 'no-store');
      return response.status(502).json({ error: 'Google Reviews are unavailable.' });
    }

    var payload = mapPlace(await googleResponse.json());
    var cacheSeconds = getCacheSeconds(process.env.GOOGLE_REVIEWS_CACHE_SECONDS);
    response.setHeader(
      'Cache-Control',
      'public, s-maxage=' + cacheSeconds + ', stale-while-revalidate=' + cacheSeconds
    );
    return response.status(200).json(payload);
  } catch (error) {
    response.setHeader('Cache-Control', 'no-store');
    return response.status(502).json({ error: 'Google Reviews are unavailable.' });
  }
}

module.exports = handler;
module.exports.mapPlace = mapPlace;
module.exports.getCacheSeconds = getCacheSeconds;
