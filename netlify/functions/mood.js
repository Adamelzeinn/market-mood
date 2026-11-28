/* =====================================================================
   NETLIFY ADAPTER
   =====================================================================
   Kept so you can move back to Netlify whenever you want — nothing
   here is Vercel-specific and nothing is duplicated. All the real work
   is in ../../lib/market-mood.js, shared with api/mood.js.
   ===================================================================== */

'use strict';

var mood = require('../../lib/market-mood.js');

exports.handler = async function () {
  var payload = await mood.getMood();   // never throws

  return {
    statusCode: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control':
        'public, max-age=0, s-maxage=' + mood.CACHE_SECONDS + ', stale-while-revalidate=600'
    },
    body: JSON.stringify(payload)
  };
};
