/* =====================================================================
   MARKET MOOD — SCORING LOGIC
   =====================================================================
   This file holds EVERYTHING you might want to tweak, in one object
   called CONFIG, right at the top. Nothing else in the project needs
   editing to change how the mood is scored.

   It is a pure calculator: it takes numbers in, it gives a mood out.
   It never fetches anything and never touches the internet. That lives
   in mood.js next door.
   ===================================================================== */

(function (root) {
  'use strict';

  var CONFIG = {

    /* ---------------- 1. WORD LISTS ----------------
       Crude on purpose. Tune after a week of real headlines.
       Words are matched loosely: "surge" also catches surges /
       surged / surging. Phrases ("cut rates") are matched as-is. */

    negativeWords: [
      'plunge', 'tumble', 'crash', 'slump', 'sell-off', 'selloff', 'fear',
      'recession', 'layoffs', 'cuts', 'war', 'crisis', 'default', 'probe',
      'lawsuit', 'slide', 'warns', 'downgrade', 'tariff', 'inflation',
      'shutdown'
    ],

    positiveWords: [
      'surge', 'rally', 'record', 'jumps', 'gains', 'beats', 'soars',
      'rebound', 'growth', 'upgrade', 'deal', 'boom', 'cools', 'cut rates'
    ],

    /* A headline naming one of these counts DOUBLE. */
    techNames: [
      'nvidia', 'apple', 'microsoft', 'alphabet', 'google', 'amazon',
      'meta', 'tesla'
    ],
    techMultiplier: 2,

    /* ---------------- 2. HOW MANY HEADLINES ---------------- */
    maxHeadlines: 30,

    /* ---------------- 3. BANDS ----------------
       Each list is the four cut-off points that turn a raw number into
       a score of -2, -1, 0, +1 or +2.
       Rule at the edges: the middle band includes both its ends, the
       outer bands include their outer cut.
         e.g. index avg of exactly -0.5 scores 0; exactly -2.0 scores -2. */

    bands: {
      index:    [-2.0, -0.5, 0.5, 2.0],      // average % move of the 4 indices
      headline: [-0.15, -0.05, 0.05, 0.15],  // (positive - negative) / total
      mood:     [-1.5, -0.5, 0.5, 1.5]       // the final blended score
    },

    /* ---------------- 4. WEIGHTS ---------------- */
    weights: {
      open:   { index: 0.6, headline: 0.4 },  // normal trading day
      closed: { index: 0.3, headline: 0.7 }   // weekend / holiday
    },

    /* ---------------- 5. THE DENOMINATOR ----------------
       The logic doc says headline score = (pos - neg) / total but does
       not say what "total" is. Two readings, both defensible:
         'matches'   -> total = positive + negative words found.
                        Measures the BALANCE of tone. (default)
         'headlines' -> total = number of headlines read.
                        Measures how LOADED the news is overall.
       Flip this if the app feels too twitchy or too sleepy. */
    ratioDenominator: 'matches',

    /* ---------------- 5b. THIN-EVIDENCE GUARD ----------------
       NOT in the logic doc. This is Ari's addition, switched OFF so the
       app behaves exactly as the doc says until you decide otherwise.

       Why it exists: on a real Saturday sample, only 6 of 30 headlines
       contained ANY word from the lists above, so the whole tone reading
       rested on six words — and three of them were the word "deal" in
       Black Friday shopping stories. Set this to a number (8 is a
       sensible start) and the headline signal reports flat whenever it
       found fewer mood words than that, rather than guessing loudly.
       0 = off. */
    minMoodWords: 0,

    /* ---------------- 6. THE FIVE MOODS ---------------- */
    states: {
      '-2': { state: 'Very bad', emoji: '😱', line: 'Rough one out there. Nothing much went right.' },
      '-1': { state: 'Bad',      emoji: '😟', line: 'A bit grim, but nothing dramatic.' },
      '0':  { state: 'Flat',     emoji: '😐', line: 'Quiet. Nothing here worth your attention.' },
      '1':  { state: 'Good',     emoji: '🙂', line: 'Decent day. The mood is positive.' },
      '2':  { state: 'Great',    emoji: '🤩', line: 'Strong day. Everything pulling the same way.' }
    },

    /* Shown when every source fails. Not one of the five moods. */
    unknown: {
      state: 'Unknown',
      emoji: '🤷',
      line: "Can't read the market right now. Try later."
    },

    /* ---------------- 7. THE SECOND HALF OF THE LINE ---------------- */
    drivers: {
      index:    'Mostly the markets.',
      headline: 'Mostly the headlines.',
      both:     'Markets and headlines agree.',
      closed:   'Markets are shut, so this is the news talking.'
    },

    /* How many headline snippets to show under the line (0 to turn off) */
    showHeadlines: 3
  };

  /* =====================================================================
     Below here is the machinery. You should not need to touch it.
     ===================================================================== */

  /* Turn a raw number into -2 / -1 / 0 / +1 / +2 using four cut-offs. */
  function bandScore(value, cuts) {
    if (value <= cuts[0]) return -2;
    if (value < cuts[1]) return -1;
    if (value <= cuts[2]) return 0;
    if (value < cuts[3]) return 1;
    return 2;
  }

  /* Build the matcher for one term, once, and remember it. */
  var regexCache = {};
  function termRegex(term) {
    if (regexCache[term]) return regexCache[term];
    var escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // allow the usual endings on the last word: surge -> surges/surged/surging
    var re = new RegExp('(^|[^a-z])' + escaped + '(s|es|ed|ing)?($|[^a-z])', 'i');
    regexCache[term] = re;
    return re;
  }

  function countTerms(text, terms) {
    var hits = [];
    for (var i = 0; i < terms.length; i++) {
      if (termRegex(terms[i]).test(text)) hits.push(terms[i]);
    }
    return hits;
  }

  function isTech(text, cfg) {
    for (var i = 0; i < cfg.techNames.length; i++) {
      if (termRegex(cfg.techNames[i]).test(text)) return true;
    }
    return false;
  }

  /* ---- INDEX SIGNAL ----
     quotes: [{ symbol, changePercent }]  (failed sources simply left out) */
  function scoreIndices(quotes, cfg) {
    cfg = cfg ? merge(CONFIG, cfg) : CONFIG;
    var usable = (quotes || []).filter(function (q) {
      return q && typeof q.changePercent === 'number' && isFinite(q.changePercent);
    });
    if (!usable.length) return { ok: false, score: 0, average: null, used: 0 };

    var sum = 0;
    for (var i = 0; i < usable.length; i++) sum += usable[i].changePercent;
    var avg = sum / usable.length;

    return {
      ok: true,
      score: bandScore(avg, cfg.bands.index),
      average: avg,
      used: usable.length
    };
  }

  /* ---- HEADLINE SIGNAL ----
     headlines: [{ title }] */
  function scoreHeadlines(headlines, cfg) {
    cfg = cfg ? merge(CONFIG, cfg) : CONFIG;
    var list = (headlines || []).slice(0, cfg.maxHeadlines);
    if (!list.length) return { ok: false, score: 0, ratio: 0, used: 0, ranked: [], thin: false };

    var pos = 0, neg = 0, weightTotal = 0, ranked = [];

    for (var i = 0; i < list.length; i++) {
      var title = String(list[i].title || '');
      var weight = isTech(title, cfg) ? cfg.techMultiplier : 1;

      var posHits = countTerms(title, cfg.positiveWords);
      var negHits = countTerms(title, cfg.negativeWords);

      pos += posHits.length * weight;
      neg += negHits.length * weight;
      weightTotal += weight;

      if (posHits.length || negHits.length) {
        ranked.push({
          title: title,
          pull: (posHits.length - negHits.length) * weight,
          strength: (posHits.length + negHits.length) * weight,
          tech: weight > 1
        });
      }
    }

    var total = cfg.ratioDenominator === 'headlines' ? weightTotal : (pos + neg);
    var ratio = total > 0 ? (pos - neg) / total : 0;

    ranked.sort(function (a, b) { return b.strength - a.strength; });

    // Too few mood words found to trust the reading? (off by default)
    var thin = cfg.minMoodWords > 0 && (pos + neg) < cfg.minMoodWords;

    return {
      ok: true,
      score: thin ? 0 : bandScore(ratio, cfg.bands.headline),
      ratio: ratio,
      used: list.length,
      moodWords: pos + neg,
      thin: thin,
      ranked: ranked
    };
  }

  /* ---- THE WHOLE THING ----
     input = {
       quotes:        [{ symbol, changePercent }],
       headlines:     [{ title }],
       marketsClosed: true/false,
       partOfDay:     'this morning' | 'this afternoon' | 'this evening'
     }
     Returns the exact shape the browser receives. No numbers in it. */
  function computeMood(input, overrides) {
    var cfg = overrides ? merge(CONFIG, overrides) : CONFIG;
    input = input || {};

    var idx = scoreIndices(input.quotes, cfg);
    var hl = scoreHeadlines(input.headlines, cfg);

    // Nothing worked at all -> the shrug. Never a stale number.
    if (!idx.ok && !hl.ok) {
      return {
        state: cfg.unknown.state,
        emoji: cfg.unknown.emoji,
        line: cfg.unknown.line,
        headlines: [],
        updated: input.partOfDay || 'just now',
        _debug: { reason: 'all sources failed' }
      };
    }

    var closed = !!input.marketsClosed;
    var w = closed ? cfg.weights.closed : cfg.weights.open;

    // If one signal is missing entirely, the other carries the whole thing.
    var wIndex = w.index, wHeadline = w.headline;
    if (!idx.ok) { wIndex = 0; wHeadline = 1; }
    if (!hl.ok) { wIndex = 1; wHeadline = 0; }

    var mood = wIndex * idx.score + wHeadline * hl.score;
    var band = bandScore(mood, cfg.bands.mood);
    var picked = cfg.states[String(band)];

    // Which signal did the work?
    var pullIndex = Math.abs(wIndex * idx.score);
    var pullHeadline = Math.abs(wHeadline * hl.score);
    var driver;
    if (closed) driver = cfg.drivers.closed;
    else if (pullIndex === 0 && pullHeadline === 0) driver = cfg.drivers.both;
    else if (Math.abs(pullIndex - pullHeadline) < 0.0001) driver = cfg.drivers.both;
    else driver = pullIndex > pullHeadline ? cfg.drivers.index : cfg.drivers.headline;

    return {
      state: picked.state,
      emoji: picked.emoji,
      line: picked.line + ' ' + driver,
      headlines: pickHeadlines(hl.ranked, cfg),
      updated: input.partOfDay || 'just now',
      // _debug is stripped before the browser sees it (see mood.js).
      _debug: {
        indexScore: idx.ok ? idx.score : null,
        indexAverage: idx.average,
        indexesUsed: idx.used,
        headlineScore: hl.ok ? hl.score : null,
        headlineRatio: hl.ratio,
        headlinesUsed: hl.used,
        moodWordsFound: hl.moodWords || 0,
        thinEvidence: !!hl.thin,
        weights: { index: wIndex, headline: wHeadline },
        moodScore: mood,
        marketsClosed: closed
      }
    };
  }

  /* Pick the 2-3 headlines that moved the score, words only.
     Any headline containing a digit is dropped — that is how we keep the
     promise that no number ever reaches the screen. */
  function pickHeadlines(ranked, cfg) {
    if (!cfg.showHeadlines) return [];
    var out = [];
    for (var i = 0; i < ranked.length && out.length < cfg.showHeadlines; i++) {
      var t = ranked[i].title.replace(/\s+/g, ' ').trim();
      if (/[0-9]/.test(t)) continue;          // no numbers, ever
      if (t.length < 8) continue;
      if (t.length > 110) t = t.slice(0, 107).replace(/[\s,;:.-]+$/, '') + '...';
      out.push(t);
    }
    return out;
  }

  /* Last line of defence: if a digit somehow made it into the payload,
     bin the headlines and, if it is still there, fall back to the shrug. */
  function stripNumbers(result, cfg) {
    cfg = cfg || CONFIG;
    var probe = function (r) {
      return [r.state, r.line, r.updated].concat(r.headlines || []).join(' ');
    };
    if (!/[0-9]/.test(probe(result))) return result;

    result.headlines = [];
    if (!/[0-9]/.test(probe(result))) return result;

    return {
      state: cfg.unknown.state,
      emoji: cfg.unknown.emoji,
      line: cfg.unknown.line,
      headlines: [],
      updated: result.updated && !/[0-9]/.test(result.updated) ? result.updated : 'just now'
    };
  }

  function merge(base, over) {
    var out = {}, k;
    for (k in base) if (Object.prototype.hasOwnProperty.call(base, k)) out[k] = base[k];
    for (k in over) if (Object.prototype.hasOwnProperty.call(over, k)) out[k] = over[k];
    return out;
  }

  var api = {
    CONFIG: CONFIG,
    computeMood: computeMood,
    stripNumbers: stripNumbers,
    scoreIndices: scoreIndices,
    scoreHeadlines: scoreHeadlines,
    bandScore: bandScore
  };

  root.MoodLogic = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;

})(typeof globalThis !== 'undefined' ? globalThis : this);
