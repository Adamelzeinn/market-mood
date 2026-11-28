/* =====================================================================
   TESTS — five made-up days, no internet involved.
   Run with:
     cd "market-mood"
     /System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc \
        netlify/functions/mood-logic.js tests.js
   ===================================================================== */

var L = MoodLogic;

/* Try a setting without editing CONFIG: load a file that sets
   MOOD_OVERRIDE before this one. Otherwise the shipped config is used. */
var OVERRIDE = (typeof MOOD_OVERRIDE !== 'undefined') ? MOOD_OVERRIDE : {};

function q(a, b, c, d) {
  return [
    { symbol: '^GSPC', changePercent: a },
    { symbol: '^IXIC', changePercent: b },
    { symbol: '^DJI',  changePercent: c },
    { symbol: '^FTSE', changePercent: d }
  ];
}
function h(titles) {
  return titles.map(function (t) { return { title: t }; });
}

var scenarios = [

  { name: '1. Indices about -2.5%, headlines full of plunge/crash/fear',
    expect: 'Very bad',
    input: {
      quotes: q(-2.6, -2.9, -2.2, -2.3),
      marketsClosed: false,
      partOfDay: 'this afternoon',
      headlines: h([
        'Shares plunge as recession fear grips Wall Street',
        'Nasdaq crash wipes out the autumn rally',
        'Tech sell-off deepens as Nvidia tumbles',
        'Investors warn of a looming crisis',
        'Layoffs announced as the slump bites',
        'Dow slides on tariff crisis',
        'Apple downgrade adds to the fear',
        'Bond default probe widens'
      ])
    } },

  { name: '2. Indices about -0.8%, headlines genuinely mixed',
    expect: 'Bad or Flat',
    input: {
      quotes: q(-0.7, -1.0, -0.8, -0.7),
      marketsClosed: false,
      partOfDay: 'this afternoon',
      headlines: h([
        'Retailer beats expectations as growth returns',
        'Shares slide on tariff worry',
        'Housebuilder warns on costs',
        'Airline gains after upgrade',
        'Inflation cools but spending stays weak',
        'Carmaker announces deal with battery supplier',
        'Supermarket probe opened by regulator',
        'Energy group rebound continues'
      ])
    } },

  { name: '3. Indices about +0.1%, neutral headlines',
    expect: 'Flat',
    input: {
      quotes: q(0.1, 0.2, 0.0, 0.1),
      marketsClosed: false,
      partOfDay: 'this morning',
      headlines: h([
        'Bank appoints new chief executive',
        'Rail operator publishes timetable changes',
        'Supermarket opens distribution centre in Kent',
        'Regulator consults on insurance rules',
        'Water company names interim finance chief',
        'Shipping firm reroutes vessels'
      ])
    } },

  { name: '4. Indices about +1%, positive tech headlines',
    expect: 'Good or Great',
    input: {
      quotes: q(1.0, 1.3, 0.8, 0.9),
      marketsClosed: false,
      partOfDay: 'this afternoon',
      headlines: h([
        'Nvidia surges to a record high',
        'Microsoft jumps as cloud growth beats forecasts',
        'Apple soars on strong demand',
        'Amazon rally lifts the wider market',
        'Alphabet upgrade sparks gains',
        'Tesla rebound continues'
      ])
    } },

  { name: '5. Weekend, quotes unchanged, grim world headlines',
    expect: 'Bad',
    input: {
      quotes: q(0.0, 0.0, 0.0, 0.0),
      marketsClosed: true,
      partOfDay: 'this morning',
      headlines: h([
        'War widens as ceasefire talks collapse',
        'Crisis deepens in the capital',
        'Government shutdown enters a second week',
        'Aid agency warns of famine',
        'Currency default fear grows',
        'Mass layoffs reported across the sector',
        'Tariff war escalates',
        'Probe opened into the collapse'
      ])
    } },

  { name: '6. Every source dead (the shrug)',
    expect: 'Unknown',
    input: { quotes: [], headlines: [], marketsClosed: false, partOfDay: 'this morning' } }
];

function round(n) {
  if (n === null || n === undefined) return 'n/a';
  return (Math.round(n * 1000) / 1000).toString();
}

var problems = [];

print('==================================================================');
print(' MARKET MOOD — TEST RUN');
print('==================================================================');

scenarios.forEach(function (s) {
  var raw = L.computeMood(s.input, OVERRIDE);
  var d = raw._debug;
  var safe = L.stripNumbers({
    state: raw.state, emoji: raw.emoji, line: raw.line,
    headlines: raw.headlines, updated: raw.updated
  });

  print('');
  print(s.name);
  print('  expected : ' + s.expect);
  print('  GOT      : ' + safe.emoji + '  ' + safe.state);
  print('  line     : ' + safe.line);
  if (d.reason) {
    print('  working  : ' + d.reason);
  } else {
    print('  working  : index score ' + round(d.indexScore) +
          ' (avg move ' + round(d.indexAverage) + ')' +
          ' | headline score ' + round(d.headlineScore) +
          ' (ratio ' + round(d.headlineRatio) + ')' +
          ' | weights ' + d.weights.index + '/' + d.weights.headline +
          ' | mood ' + round(d.moodScore));
  }
  if (safe.headlines.length) {
    safe.headlines.forEach(function (t) { print('  shown    : ' + t); });
  } else {
    print('  shown    : (no headlines passed the no-digits filter)');
  }

  if (s.expect.indexOf(safe.state) === -1) {
    problems.push(s.name + ' -> expected ' + s.expect + ', got ' + safe.state);
  }

  var blob = [safe.state, safe.line, safe.updated].concat(safe.headlines).join(' ');
  if (/[0-9]/.test(blob)) problems.push(s.name + ' -> A DIGIT REACHED THE OUTPUT: ' + blob);
});

print('');
print('------------------------------------------------------------------');
print(' Headroom check: what it takes to reach each extreme');
['Very bad', 'Great'].forEach(function (label) {
  // walk the grid of possible scores and report the combinations
  var combos = [];
  for (var i = -2; i <= 2; i++) {
    for (var j = -2; j <= 2; j++) {
      var m = 0.6 * i + 0.4 * j;
      var band = L.bandScore(m, L.CONFIG.bands.mood);
      if (L.CONFIG.states[String(band)].state === label) {
        combos.push('index ' + i + ' + headlines ' + j);
      }
    }
  }
  print(' ' + label + ' (open market) needs: ' + combos.join('  /  '));
});

print('');
if (problems.length) {
  print(' MISMATCHES TO TELL ADAM ABOUT:');
  problems.forEach(function (p) { print('  - ' + p); });
} else {
  print(' All scenarios matched the logic doc. No digits reached the output.');
}
print('==================================================================');
