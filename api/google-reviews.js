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

function sanitizeMessage(value, secrets) {
  var message = typeof value === 'string' ? value : '';

  secrets.forEach(function (secret) {
    if (!secret) return;
    message = message.split(secret).join('[REDACTED]');
    message = message.split(encodeURIComponent(secret)).join('[REDACTED]');
  });

  return message;
}

function getSafeErrorValue(value) {
  return typeof value === 'string' || typeof value === 'number' ? value : null;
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

  console.info('[google-reviews] environment', {
    hasApiKey: Boolean(apiKey),
    hasPlaceId: Boolean(placeId),
    hasCacheSeconds: Boolean(process.env.GOOGLE_REVIEWS_CACHE_SECONDS)
  });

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
      var upstreamPayload = {};
      try {
        upstreamPayload = await googleResponse.json();
      } catch (parseError) {
        upstreamPayload = {};
      }

      var upstreamError = upstreamPayload && upstreamPayload.error &&
        typeof upstreamPayload.error === 'object' ? upstreamPayload.error : {};
      var upstreamCode = getSafeErrorValue(upstreamError.code);
      var upstreamReason = getSafeErrorValue(upstreamError.status);
      var upstreamMessage = sanitizeMessage(upstreamError.message, [apiKey, placeId]);

      console.error('[google-reviews] upstream error', {
        status: googleResponse.status,
        code: upstreamCode,
        reason: upstreamReason,
        message: upstreamMessage
      });

      response.setHeader('Cache-Control', 'no-store');
      return response.status(502).json({
        error: 'Google Reviews are unavailable.',
        upstreamStatus: googleResponse.status,
        upstreamCode: upstreamCode,
        upstreamReason: upstreamReason
      });
    }

    var payload = mapPlace(await googleResponse.json());
    var cacheSeconds = getCacheSeconds(process.env.GOOGLE_REVIEWS_CACHE_SECONDS);
    response.setHeader(
      'Cache-Control',
      'public, s-maxage=' + cacheSeconds + ', stale-while-revalidate=' + cacheSeconds
    );
    return response.status(200).json(payload);
  } catch (error) {
    console.error('[google-reviews] exception', {
      name: error && typeof error.name === 'string' ? error.name : 'Error',
      message: sanitizeMessage(error && error.message, [apiKey, placeId])
    });
    response.setHeader('Cache-Control', 'no-store');
    return response.status(502).json({ error: 'Google Reviews are unavailable.' });
  }
}

module.exports = handler;
module.exports.mapPlace = mapPlace;
module.exports.getCacheSeconds = getCacheSeconds;
