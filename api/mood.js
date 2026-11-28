/* =====================================================================
   VERCEL ADAPTER
   =====================================================================
   Vercel turns every file in /api into an endpoint named after it, so
   this file is served at  /api/mood  — exactly the address the page
   already asks for.

   All the real work is in ../lib/market-mood.js. This just translates
   the answer into the shape Vercel wants.
   ===================================================================== */

'use strict';

var mood = require('../lib/market-mood.js');

module.exports = async function handler(req, res) {
  var payload;
  try {
    payload = await mood.getMood();
  } catch (err) {
    // getMood already swallows its own errors, so this is belt and braces.
    console.log('adapter caught', err && err.message);
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({
      state: 'Unknown', emoji: '🤷',
      line: "Can't read the market right now. Try later.",
      headlines: [], updated: 'just now'
    }));
    return;
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  /* s-maxage tells Vercel's CDN to hold this answer for 45 minutes, so
     most visits never wake the function at all. That matters more here
     than on Netlify: free-tier functions go cold often, which would
     otherwise make the in-memory cache nearly useless.
     stale-while-revalidate lets the CDN serve a slightly old answer
     while it quietly fetches a fresh one, so nobody ever waits. */
  res.setHeader(
    'Cache-Control',
    'public, max-age=0, s-maxage=' + mood.CACHE_SECONDS + ', stale-while-revalidate=600'
  );

  res.end(JSON.stringify(payload));
};
