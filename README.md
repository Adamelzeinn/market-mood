# Market Mood

One emoji for how the market feels. No prices, no percentages, no charts.
Idea borrowed from Shaan Puri's emoji portfolio app; the point is to check
the market less, not more.

## The files

| File | What it is |
| --- | --- |
| `public/index.html` | The whole page. Big meme face, mood word, one line, a few headlines. Goes on the internet. |
| `public/images/` | The meme faces. Swap a file here to change a face — see below. |
| `lib/mood-logic.js` | **The brain.** All the word lists, thresholds and weights live in the `CONFIG` object at the top. Edit this file and nothing else to change how the mood is scored. |
| `lib/market-mood.js` | The fetcher. Calls Yahoo and the news feeds, runs the brain, caches the answer. Knows nothing about Vercel or Netlify. |
| `api/mood.js` | **Vercel adapter.** Twenty lines. Becomes `/api/mood`. |
| `netlify/functions/mood.js` | **Netlify adapter.** Same job, Netlify's format. Kept for when your credits come back. |
| `vercel.json`, `.vercelignore` | Vercel settings. No build step. |
| `netlify.toml` | Netlify settings. No build step. |
| `tests.js` | Six made-up days, no internet needed. Proves the scoring behaves. |

**Why two adapters and no duplicated code:** both hosts call the same
`lib/market-mood.js`. Nothing about the fetching or the scoring is copied.
Switching hosts can never make the two versions disagree, because there is
only one version.

## Deploying to Vercel (free Hobby plan)

The Hobby plan covers this: static hosting plus serverless functions, free.
It is **personal, non-commercial use only** — which is exactly what you said
this is.

You have git but **no Node, no npm and no Homebrew**, so the Vercel CLI
(`npm i -g vercel`) is not an option. Use one of these instead.

**Option A — GitHub, then import (the reliable one)**

1. Create an empty repo at github.com/new. Private is fine.
2. On the new repo's page, click **uploading an existing file**, then drag
   the contents of the `market-mood` folder in. The browser upload keeps
   folder structure, so you get `api/`, `lib/` and `public/` intact.
3. Go to vercel.com → **Add New… → Project** → **Import** that repo.
4. Framework Preset: **Other**. Leave the build command empty. Everything
   else is already in `vercel.json`.
5. Deploy. Vercel puts `public/` on the CDN and turns `api/mood.js` into a
   function at `/api/mood`.

Pushes to the repo then redeploy automatically.

**Option B — Vercel Drop (faster, but verify it)**

vercel.com/drop lets you drag a folder straight in with no Git and no CLI.
**Vercel's own Drop documentation does not mention serverless functions at
all**, and it says anonymous drops are static-only. So it may deploy the page
without the function, which would leave you with a permanent 🤷.

It takes two minutes to find out: sign in first, drop the folder, then visit
`your-site.vercel.app/api/mood`. JSON means it worked; a 404 means use
Option A.

**Either way, check the function directly:** visit `/api/mood` on the
deployed site. You should see a small block of JSON with a state, an emoji, a
line and some headlines — and not a single digit in it.

## Deploying to Netlify instead

Unchanged and still works, for when your credits reset.

1. app.netlify.com → **Add new site** → **Deploy manually**, drag the whole
   `market-mood` folder on. Or import the same GitHub repo.
2. `netlify.toml` already sets publish directory `public` and functions
   directory `netlify/functions`. Nothing to configure.

The page asks for `/api/mood` first and falls back to
`/.netlify/functions/mood`, so the **same `index.html` works on both hosts**
with no edit.

## Running the tests

There is no Node on your Mac, so these run on the JavaScript engine macOS
already ships with:

```sh
cd "market-mood"
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc \
  lib/mood-logic.js tests.js
```

It prints each scenario, the mood it produced, and the internal workings
behind it. If you change anything in `CONFIG`, run this again before
deploying.

## The faces

| Mood | Face | File |
| --- | --- | --- |
| Very bad | Crying Jordan | `images/very-bad-crying-jordan.jpg` |
| Bad | Crying Jordan (reused) | `images/very-bad-crying-jordan.jpg` |
| Flat | 😐 emoji, no image yet | — |
| Good | Obama "not bad" | `images/good-obama-not-bad.jpg` |
| Great | Vince McMahon | `images/great-vince-mcmahon.jpg` |
| Unknown | 🤷 emoji | — |

**To swap a face:** drop the new image into `public/images/` and change the
filename on that mood's line in the `MOOD_IMAGES` block at the top of the
script in `public/index.html`. One line per mood, nothing else to touch.
`maxWidth` on the same line stops a small file being blown up and going
blurry. Set `file: null` to fall back to the emoji.

If an image is missing or fails to load, the page quietly shows the emoji
instead rather than a broken-image icon.

**Flat has no image.** You said you'd pick one. Until then it shows 😐.

**Keep this private.** These are widely circulated memes of real people
(Michael Jordan, Barack Obama, Vince McMahon). Fine for a personal tool on a
private URL. Do not put them in anything you publish, sell, or show as your
own work — if this ever goes in a portfolio or an interview demo, swap them
for images you have the rights to.

## Tweaking it

Everything about the *scoring* is in `CONFIG` at the top of `lib/mood-logic.js`
(the faces are the one exception — they live in the page, see above):

| Want to change | Edit |
| --- | --- |
| Which words count as good or bad news | `negativeWords`, `positiveWords` |
| Which companies count double | `techNames`, `techMultiplier` |
| How big a market move counts as bad/good | `bands.index` |
| How loaded the news has to be | `bands.headline` |
| Where the mood boundaries sit | `bands.mood` |
| Markets vs news balance | `weights.open`, `weights.closed` |
| The wording under each emoji | `states`, `drivers` |
| How many headlines show (0 = none) | `showHeadlines` |
| Whether headlines feel too twitchy | `ratioDenominator` — see below |
| Refusing to call it when the evidence is thin | `minMoodWords` (ships off) |

### The one genuinely ambiguous setting

The logic doc says the headline score is `(positive - negative) / total` but
never says what *total* means. Both readings are reasonable, so both are
built in:

- `'matches'` (current) — total is the number of mood words found. Measures
  the **balance** of tone.
- `'headlines'` — total is the number of headlines read. Measures how
  **loaded** the news is overall.

## Known weaknesses

- **Keyword tone is blunt.** "Cuts" can mean job cuts or rate cuts. Sarcasm,
  quotes and double negatives all sail straight past it.
- **The Yahoo endpoint is unofficial.** It is not a documented API. It can
  change shape or rate-limit without warning. When it does, the app leans on
  the headlines; if everything fails it shows 🤷 rather than anything stale.
- **The index weights are a judgement call.** Four indices, equally weighted,
  is a choice, not a fact.
- **The headline signal saturates on very little evidence.** This was
  measured, not guessed. On a real sample of thirty headlines pulled on
  Saturday 28 November, only **six** contained any word from the lists, and
  the word that fired three times was "deal" — in *Black Friday Deals*,
  *Holiday Deals*, and *"UK to pay participation fee to deliver EU deals"*.
  Balance came out at two thirds positive, which maxes the headline score,
  which on a closed-market weekend is enough to show 🤩 on a quiet news day.
  Run through the real Netlify function on that Saturday, it returned 🤩
  McMahon on *"Boom Times for Old TV Shows"* and *"participation fee to
  deliver EU deals"*.

  Two one-line fixes are built in and both ship **off**, because the doc does
  not ask for them. Measured on that same real sample:

  | Setting | Headline score | Mood | Shows |
  | --- | --- | --- | --- |
  | As shipped | +2 | 1.7 | 🤩 McMahon |
  | `ratioDenominator: 'headlines'` | +1 | 1.0 | 🙂 Obama |
  | `minMoodWords: 8` | 0, thin | 0.3 | 😐 |
  | Drop "deal" from `positiveWords` | +2 | 1.7 | 🤩 McMahon |
  | Drop "deal" **and** headlines denominator | 0 | 0.3 | 😐 |

  **The denominator is the lever, not the word list.** Dropping "deal" on its
  own changes nothing, because with the `'matches'` denominator removing three
  positives still leaves two positives against one negative, which is more
  than lopsided enough to max the score. Only widening the denominator, or
  refusing to call a thin sample, actually helps.

  All four settings pass all six test scenarios identically, so the scenarios
  in the brief cannot tell them apart — only live data can.

  **To try a setting without editing `CONFIG`,** put it in a file and load it
  before the tests:

  ```sh
  echo "var MOOD_OVERRIDE = { ratioDenominator: 'headlines' };" > /tmp/opt.js
  /System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc \
    lib/mood-logic.js /tmp/opt.js tests.js
  ```
- **The extremes are hard to reach.** 😱 and 🤩 need the four indices
  averaging a move of two percent or more. Headlines alone can never produce
  them on a trading day. A strong market day with perfect headlines still
  reads 🙂, not 🤩. Widen `bands.index` or `bands.mood` if you want the top
  and bottom faces to show up more often.

## Rules this thing must never break

No prices, percentages, charts, tickers, portfolios, trading, alerts or
notifications. No sign-ups, no API keys, no paid services. If the data fails,
it says so — it never shows a stale number.

Two separate guards keep digits off the screen: any headline containing a
digit is dropped before it is chosen, and `stripNumbers()` checks the finished
payload and bins the headlines if a digit survived.
