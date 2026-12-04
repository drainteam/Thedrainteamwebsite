'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var endpoint = require('../api/google-reviews');

test('maps the Place Details response and filters Neex Creative', function () {
  var result = endpoint.mapPlace({
    displayName: { text: 'The Drain Team' },
    rating: 4.9,
    userRatingCount: 123,
    reviews: [
      {
        authorAttribution: {
          displayName: 'Real Customer',
          photoUri: 'https://example.com/photo.jpg'
        },
        rating: 5,
        text: { text: 'Excellent work.' },
        relativePublishTimeDescription: 'a week ago',
        googleMapsUri: 'https://maps.google.com/review/1'
      },
      { authorAttribution: { displayName: 'Neex Creative' }, rating: 5 }
    ]
  });

  assert.deepEqual(result, {
    businessName: 'The Drain Team',
    rating: 4.9,
    userRatingCount: 123,
    reviews: [{
      name: 'Real Customer',
      photo: 'https://example.com/photo.jpg',
      rating: 5,
      text: 'Excellent work.',
      relativeTime: 'a week ago',
      googleMapsUri: 'https://maps.google.com/review/1'
    }]
  });
});

test('uses the configured cache duration and defaults to 432000', function () {
  assert.equal(endpoint.getCacheSeconds('7200'), 7200);
  assert.equal(endpoint.getCacheSeconds(undefined), 432000);
  assert.equal(endpoint.getCacheSeconds('invalid'), 432000);
});

test('handler calls Place Details with server-only credentials and returns the clean contract', async function () {
  var originalFetch = global.fetch;
  var originalApiKey = process.env.GOOGLE_PLACES_API_KEY;
  var originalPlaceId = process.env.GOOGLE_PLACE_ID;
  var originalCache = process.env.GOOGLE_REVIEWS_CACHE_SECONDS;
  var requestDetails;
  var headers = {};
  var statusCode;
  var body;

  process.env.GOOGLE_PLACES_API_KEY = 'test-secret-key';
  process.env.GOOGLE_PLACE_ID = 'place/id';
  process.env.GOOGLE_REVIEWS_CACHE_SECONDS = '1800';
  global.fetch = async function (url, options) {
    requestDetails = { url: url, options: options };
    return {
      ok: true,
      json: async function () {
        return {
          displayName: { text: 'The Drain Team' },
          rating: 5,
          userRatingCount: 42,
          reviews: [{
            authorAttribution: { displayName: 'Customer' },
            rating: 5,
            text: { text: 'Great.' }
          }]
        };
      }
    };
  };

  var response = {
    setHeader: function (name, value) { headers[name] = value; },
    status: function (value) {
      statusCode = value;
      return this;
    },
    json: function (value) {
      body = value;
      return value;
    }
  };

  try {
    await endpoint({ method: 'GET' }, response);
  } finally {
    global.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.GOOGLE_PLACES_API_KEY;
    else process.env.GOOGLE_PLACES_API_KEY = originalApiKey;
    if (originalPlaceId === undefined) delete process.env.GOOGLE_PLACE_ID;
    else process.env.GOOGLE_PLACE_ID = originalPlaceId;
    if (originalCache === undefined) delete process.env.GOOGLE_REVIEWS_CACHE_SECONDS;
    else process.env.GOOGLE_REVIEWS_CACHE_SECONDS = originalCache;
  }

  assert.equal(statusCode, 200);
  assert.equal(requestDetails.url, 'https://places.googleapis.com/v1/places/place%2Fid');
  assert.equal(requestDetails.options.headers['X-Goog-Api-Key'], 'test-secret-key');
  assert.equal(
    requestDetails.options.headers['X-Goog-FieldMask'],
    'displayName,rating,userRatingCount,reviews'
  );
  assert.equal(headers['Cache-Control'], 'public, s-maxage=1800, stale-while-revalidate=1800');
  assert.deepEqual(Object.keys(body), ['businessName', 'rating', 'userRatingCount', 'reviews']);
  assert.doesNotMatch(JSON.stringify(body), /test-secret-key/);
});

test('manual reviews render before the live request and remain as fallback', function () {
  var client = fs.readFileSync(path.join(__dirname, '..', 'js', 'global.js'), 'utf8');
  var fallbackRender = client.indexOf('renderReviewSlider(temporaryReviews)');
  var liveRequest = client.indexOf("window.fetch('/api/google-reviews'");

  assert.ok(fallbackRender > -1);
  assert.ok(liveRequest > fallbackRender);
  assert.match(client, /\.catch\(function \(\) \{ \/\* Keep the temporary review data visible\. \*\/ \}\)/);
});

test('the browser assets do not contain the server-side API key variable', function () {
  ['index.html', 'js/global.js', 'css/style.css'].forEach(function (relativePath) {
    var contents = fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');
    assert.doesNotMatch(contents, /GOOGLE_PLACES_API_KEY/);
  });
});
