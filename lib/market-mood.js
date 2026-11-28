/* =====================================================================
   MARKET MOOD — FETCHING AND CACHING
   =====================================================================
   The browser is not allowed to call Yahoo or the news feeds directly
   (cross-origin rules), so this runs on a server instead.

   This file is host-neutral: it knows nothing about Vercel or Netlify.
   The thin adapters in api/mood.js and netlify/functions/mood.js each
   call getMood() and hand the answer back in their host's own format.
   Keeping it here means there is ONE copy of this logic, not two that
   quietly drift apart.

   It returns ONLY:  { state, emoji, line, headlines, updated }
   No prices. No percentages. No tickers. Nothing with a digit in it.
   ===================================================================== */

'use strict';

var L = require('./mood-logic.js');

/* ---------------- WHAT WE FETCH ---------------- */

var INDEX_SYMBOLS = ['^GSPC', '^IXIC', '^DJI', '^FTSE'];

var FEEDS = [
  'https://rss.nytimes.com/services/xml/rss/nyt/Business.xml',
  'https://feeds.bbci.co.uk/news/business/rss.xml',
  'https://feeds.bbci.co.uk/news/world/rss.xml',
  'https://rss.nytimes.com/services/xml/rss/nyt/World.xml'
];

var CACHE_MINUTES = 45;
var CACHE_SECONDS = CACHE_MINUTES * 60;
var FETCH_TIMEOUT_MS = 6000;          // 8 fetches run in parallel, so the
                                      // whole thing finishes well inside
                                      // the free tiers' 10-second limit
var UA = 'Mozilla/5.0 (compatible; market-mood/1.0)';

/* Lives as long as the server instance does. A cold start simply
   refetches. The CDN cache (see the adapters) does the heavy lifting. */
var cache = { at: 0, payload: null };

/* ---------------- SMALL HELPERS ---------------- */

function getText(url) {
  var controller = new AbortController();
  var timer = setTimeout(function () { controller.abort(); }, FETCH_TIMEOUT_MS);
  return fetch(url, {
    signal: controller.signal,
    headers: { 'User-Agent': UA, 'Accept': '*/*' }
  }).then(function (res) {
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.text();
  }).finally(function () { clearTimeout(timer); });
}

/* London date and part of day, without putting a clock on screen. */
function londonParts(date) {
  var d = date || new Date();
  var day = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(d);
  var hour = parseInt(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', hour: '2-digit', hour12: false
  }).format(d), 10);
  var weekday = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', weekday: 'short'
  }).format(d);
  var partOfDay = hour < 12 ? 'this morning' : (hour < 18 ? 'this afternoon' : 'this evening');
  return { day: day, hour: hour, weekday: weekday, partOfDay: partOfDay };
}

/* ---------------- INDEX QUOTES ---------------- */

function fetchQuote(symbol) {
  var url = 'https://query1.finance.yahoo.com/v8/finance/chart/' +
            encodeURIComponent(symbol) + '?range=5d&interval=1d';
  return getText(url).then(function (body) {
    var json = JSON.parse(body);
    var r = json && json.chart && json.chart.result && json.chart.result[0];
    if (!r || !r.meta) throw new Error('unexpected shape');
    var m = r.meta;
    var price = m.regularMarketPrice;
    var prev = m.chartPreviousClose || m.previousClose;
    if (typeof price !== 'number' || typeof prev !== 'number' || !prev) {
      throw new Error('no usable price');
    }
    return {
      symbol: symbol,
      changePercent: ((price - prev) / prev) * 100,
      lastTradeAt: typeof m.regularMarketTime === 'number' ? m.regularMarketTime : null
    };
  }).catch(function (err) {
    console.log('quote failed', symbol, err.message);
    return null;
  });
}

/* ---------------- HEADLINES ---------------- */

function parseRss(xml) {
  var titles = [];
  var itemRe = /<item[\s\S]*?<\/item>/gi;
  var titleRe = /<title>([\s\S]*?)<\/title>/i;
  var items = xml.match(itemRe) || [];
  for (var i = 0; i < items.length; i++) {
    var m = items[i].match(titleRe);
    if (!m) continue;
    var t = m[1]
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&apos;/g, "'")
      .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&nbsp;/g, ' ').replace(/&[a-z]+;/gi, ' ')
      .replace(/\s+/g, ' ').trim();
    if (t) titles.push({ title: t });
  }
  return titles;
}

function fetchFeed(url) {
  return getText(url)
    .then(parseRss)
    .catch(function (err) {
      console.log('feed failed', url, err.message);
      return [];
    });
}

/* Interleave the feeds so one chatty source cannot own the whole sample. */
function interleave(lists, limit) {
  var out = [], i = 0, added = true;
  while (added && out.length < limit) {
    added = false;
    for (var f = 0; f < lists.length && out.length < limit; f++) {
      if (lists[f][i]) { out.push(lists[f][i]); added = true; }
    }
    i++;
  }
  return out;
}

/* ---------------- PUT IT TOGETHER ---------------- */

function build() {
  return Promise.all([
    Promise.all(INDEX_SYMBOLS.map(fetchQuote)),
    Promise.all(FEEDS.map(fetchFeed))
  ]).then(function (res) {
    var quotes = res[0].filter(Boolean);
    var headlines = interleave(res[1], L.CONFIG.maxHeadlines);
    var now = londonParts();

    /* MARKETS CLOSED?
       The logic doc says "weekend/holiday, quote unchanged". A single
       fetch cannot see "unchanged", so this is my reading of it: the
       market counts as OPEN if ANY of the four indices has traded today
       in London. On a Saturday every last-trade stamp is Friday, so it
       reads closed. On a US holiday the FTSE still trades, so it reads
       open — which is the behaviour you want.
       A judgement call, not something the doc states. */
    var tradedToday = quotes.some(function (q) {
      if (!q.lastTradeAt) return false;
      return londonParts(new Date(q.lastTradeAt * 1000)).day === now.day;
    });
    var marketsClosed = quotes.length > 0 ? !tradedToday : true;

    var raw = L.computeMood({
      quotes: quotes,
      headlines: headlines,
      marketsClosed: marketsClosed,
      partOfDay: now.partOfDay
    });

    console.log('mood built', JSON.stringify({
      state: raw.state, quotes: quotes.length,
      headlines: headlines.length, debug: raw._debug
    }));

    /* _debug stays in the logs, never in the response. */
    return L.stripNumbers({
      state: raw.state,
      emoji: raw.emoji,
      line: raw.line,
      headlines: raw.headlines,
      updated: raw.updated
    });
  });
}

function shrug() {
  return {
    state: L.CONFIG.unknown.state,
    emoji: L.CONFIG.unknown.emoji,
    line: L.CONFIG.unknown.line,
    headlines: [],
    updated: londonParts().partOfDay
  };
}

/* The one thing the adapters call. Never throws. */
function getMood() {
  if (cache.payload && Date.now() - cache.at < CACHE_SECONDS * 1000) {
    return Promise.resolve(cache.payload);
  }
  return build().then(function (payload) {
    cache = { at: Date.now(), payload: payload };
    return payload;
  }).catch(function (err) {
    console.log('mood failed completely', err && err.message);
    return shrug();
  });
}

module.exports = {
  getMood: getMood,
  CACHE_SECONDS: CACHE_SECONDS,
  // exported for testing
  build: build,
  parseRss: parseRss,
  interleave: interleave,
  londonParts: londonParts
};
