'use strict';
/* Read & Listen kids mode: a separate home and reader for books a grown-up marked as kids' books
   (books/kids.json: id + age band). Loaded before app.js; uses its globals ($, store, chain, au, ...)
   only when called. Age bands decide the page size and the effects:
     baby  — one sentence per page, the picture fills the screen, gentle pops
     4-8   — one or two sentences, big type, action words animate, sound words styled
     8-12  — longer pages, subtler animation, chapter progress, and a sheet of reading options
   The two younger bands show one word at a time, as the voice says it, a little slower than recorded. */

const kids = (() => {
  const K = { list: null, book: null, band: '4-8', pages: [], page: -1, words: [], wt: [], ptr: 0, now: null,
              raf: 0, sayT: 0, inited: false, rate: 1 };
  const BANDS = { baby: { name: 'Picture books', label: 'Little ones' }, '4-8': { name: 'Stories', label: 'Ages 4–8' },
                  '8-12': { name: 'Chapter books', label: 'Ages 8–12' } };

  /* ---------- words that move (English) ---------- */
  // effect -> words (base forms; -s/-es/-ed/-ing/-ly and doubled consonants are matched too)
  const MOVES = {
    bounce: 'bounce jump hop leap leapt skip sprang sprung springing bounded bounding pounce trot prance frisk caper lippity',
    shake: 'shake shook shaken shiver tremble quiver quake rattle shudder jerk jiggle frighten fright scare terrify twitch',
    spin: 'spin spun turn twirl twirly whirl whirly roll twist swirl dizzy giddy somersault',
    grow: 'grow grew grown swell swelled puff expand',
    stretch: 'stretch',
    shrink: 'shrink shrank shrunk squeeze squash',
    fly: 'fly flew flown float soar drift flutter glide swoop flap sail hover toss throw threw thrown fling flung blew blown',
    zoom: 'run ran rush dash race hurry hurried scamper scurry zoom chase scuttle scutter dart hasten hastily fled flee bolt ' +
          'quick quickly quicker fast faster fastest swift swiftly rapidly gallop speed',
    fall: 'fall fell fallen drop tumble topple sink sank slip stumble trip dive dived flop sprawl plunge',
    wobble: 'wobble wiggle wriggle waddle sway rocked rocking dance writhe wave swing swung totter stagger',
    loud: 'bang crash boom pop splash thump bump roar shout scream yell knock clap squeak hiss bark growl howl ' +
          'shriek thunder rumble clang clatter hurrah hooray thud slam bellow screech loud loudly louder loudest bawl grunt ' +
          'groan snarl snort whistle cheer slap smack spank whack',
    crack: 'crack cracked snap smash split shatter break broke broken burst',
    sharp: 'sharp sharply sharpen needle pointy pointed claw jagged',
    spiky: 'spike spiky prickly prickle prick thorn thorny bristle bristly thistle holly cactus spine spiny',
    leafy: 'leaf leaves leafy flower flowery blossom bloom petal bud sprout garden ivy vine fern moss mossy ' +
           'daisy tulip clover lettuce cabbage parsley',
    snow: 'snow snowy snowflake snowball frost frosty ice icy icicle freeze froze frozen chilly',
    quiet: 'whisper softly quiet quietly quieter hush murmur mutter rustle sigh silent silently silence gently',
    creep: 'creep crept sneak sneaked tiptoe crawl prowl slink slunk',
    drowsy: 'sleep slept asleep sleepy yawn snore doze dream dreamt drowsy slumber nap snooze tired weary',
    laugh: 'laugh giggle chuckle titter chortle tickle',
    smile: 'smile grin',
    cry: 'sob weep wept wail whimper tears tearful sniff sniffle cries crying sad sadly',
    sneeze: 'sneeze achoo atishoo kertyschoo cough hiccup hiccough startle',
    stamp: 'stamp stomp march kick trample tramp',
    climb: 'climb clamber scramble',
    swim: 'swim swam swum paddle',
    pull: 'pull tug drag lift heave haul push shove',
    scratch: 'scratch scritch dig dug scrape scrub nibble gnaw peck',
    hide: 'hide hid hidden',
    peek: 'peep peek',
    twinkle: 'twinkle sparkle sparkly glitter glisten shine shone shiny shimmer gleam glow glint flash bright brightly brilliant dazzle',
    vanish: 'vanish disappear melt fade',
    hug: 'hug cuddle snuggle nestle kiss cling clung clasp',
    flip: 'upside topsy',
  };
  // silhouettes: the word takes the shape of the thing it names (grass stands in blades and blows in the wind)
  const SHAPE = {
    peak: 'hill mountain peak',
    sea: 'sea ocean river brook tide billow lake pond',
    wings: 'bird butterfly moth wing sparrow robin owl eagle dove lark gull',
    fire: 'fire fiery flame blaze bonfire candle burn burnt',
    rain: 'rain rainy raindrop drizzle shower',
    wind: 'wind windy breeze gale gust',
    smoke: 'smoke smoky steam mist misty fog foggy',
    arch: 'rainbow arch bridge',
    stairs: 'stair staircase ladder',
  };
  /* Animals and things are drawn as calligrams: the word is the body, its letters bent to fill the body's outline
     (kids-glyphs.js holds the letter shapes), and the head, legs and tail grow out of it as solid shapes.
     Everything is measured in hundredths of the body's height, x from the body's left end (the head end), y down.
       top / bot: the body's upper and lower edge, [across 0..1, down 0..1];
       head: outline drawn left of the body;  tail: outline drawn from the body's right end;
       legs: [across, length, thickness];  dots: solid circles on the head (ears);  eye: [x, y] on the head;
       spikes: how many prickles stand on its back;  words: who gets the shape.
     Things use the same pieces, and a few more:  over / under: [across, outline] standing on the upper edge or
       hanging from the lower one (a mast, a trunk);  wheels: [across, size];  blades: grass growing from the top;
       rays: points all round;  roof: a line along the upper edge;  line: 0 for no line under the letters;
       straight: edges with corners;  sq: a narrower body (the sun, an egg). */
  const BACK = [[0, .12], [.5, .05], [1, .14]], BELLY = [[0, .88], [.5, .94], [1, .86]];
  const CAL = {
    rabbit: { words: 'rabbit bunny hare', eye: [-46, 36], legs: [[.1, 20, 15], [.24, 20, 15], [.7, 24, 24], [.9, 24, 24]],
      head: 'M-4 40 C-4 56 -18 64 -34 64 C-52 64 -64 54 -62 38 C-61 28 -54 20 -46 17 L-56 -48 C-57 -58 -45 -60 -42 -50 L-33 14 L-30 14 L-27 -50 C-26 -60 -14 -59 -14 -49 L-14 18 C-8 24 -4 32 -4 40 Z',
      tail: 'M-2 30 C-2 14 22 14 22 30 C22 46 -2 46 -2 30 Z' },
    cat: { words: 'cat kitten pussy pussycat', eye: [-48, 44], legs: [[.1, 34, 12], [.24, 34, 12], [.76, 34, 12], [.9, 34, 12]],
      head: 'M-4 44 C-4 64 -20 74 -38 74 C-56 74 -70 62 -70 44 L-72 6 L-53 23 C-46 20 -32 20 -25 23 L-6 6 Z',
      tail: 'M-3 66 C22 70 36 48 32 16 C31 2 44 0 45 14 C50 56 28 92 -3 84 Z' },
    mouse: { words: 'mouse mice rat', eye: [-50, 46], legs: [[.15, 12, 12], [.85, 12, 12]], dots: [[-22, 12, 18]],
      head: 'M-3 50 C-3 68 -20 76 -36 72 L-80 57 C-85 55 -85 49 -80 48 L-50 30 C-44 22 -30 20 -20 24 C-10 28 -3 38 -3 50 Z',
      tail: 'M-3 60 C30 70 52 38 84 52 C89 54 88 61 83 60 C54 50 34 82 -3 72 Z' },
    pig: { words: 'pig piggy', eye: [-42, 42], legs: [[.14, 20, 16], [.28, 20, 16], [.72, 20, 16], [.86, 20, 16]],
      top: [[0, .1], [.5, .02], [1, .12]], bot: [[0, .88], [.5, .98], [1, .86]],
      head: 'M-3 50 C-3 72 -22 80 -40 76 C-52 74 -58 66 -60 61 L-74 61 C-82 61 -82 39 -74 39 L-62 39 C-60 28 -52 20 -44 18 L-36 -6 L-20 20 C-10 26 -3 36 -3 50 Z',
      tail: 'M-3 36 C8 34 20 30 18 20 C17 14 9 15 10 20 C11 24 16 23 15 20 C18 14 26 20 23 28 C20 36 8 42 -3 44 Z' },
    dog: { words: 'dog puppy wolf wolves fox', eye: [-38, 42], legs: [[.1, 36, 12], [.24, 36, 12], [.76, 36, 12], [.9, 36, 12]],
      head: 'M-3 50 C-3 66 -16 73 -30 71 L-72 63 C-80 61 -80 50 -73 48 L-50 36 L-46 2 L-28 25 C-14 26 -3 36 -3 50 Z',
      tail: 'M-3 38 C20 38 42 20 46 -8 C54 20 42 62 -3 66 Z' },
    bear: { words: 'bear', eye: [-48, 44], legs: [[.14, 26, 22], [.32, 26, 22], [.68, 26, 22], [.86, 26, 22]], dots: [[-58, 22, 11], [-20, 20, 11]],
      top: [[0, .1], [.5, .02], [1, .12]],
      head: 'M-3 50 C-3 70 -20 79 -38 77 C-58 75 -74 64 -74 50 C-74 34 -58 22 -38 22 C-20 22 -3 32 -3 50 Z',
      tail: 'M-3 30 C-3 20 12 20 12 30 C12 40 -3 40 -3 30 Z' },
    horse: { words: 'horse pony donkey', eye: [-46, -12], legs: [[.08, 48, 11], [.2, 48, 11], [.8, 48, 11], [.92, 48, 11]],
      head: 'M-2 16 L-28 -32 L-34 -52 L-42 -34 L-76 6 C-82 14 -78 26 -68 24 L-42 14 L-12 72 L-2 72 Z',
      tail: 'M-3 18 C20 18 28 50 24 100 C12 84 8 52 -3 40 Z' },
    elephant: { words: 'elephant', eye: [-38, 34], legs: [[.1, 36, 24], [.32, 36, 24], [.68, 36, 24], [.9, 36, 24]],
      top: [[0, .08], [.5, .02], [1, .12]],
      head: 'M-2 12 C-22 2 -52 8 -60 34 C-64 50 -62 72 -64 104 C-64 118 -50 118 -50 104 C-50 84 -46 68 -36 64 C-20 72 -8 70 -2 64 Z',
      tail: 'M-3 22 C10 24 14 50 10 70 L4 70 C6 52 4 36 -3 34 Z' },
    giraffe: { words: 'giraffe', eye: [-50, -90], legs: [[.08, 70, 9], [.2, 70, 9], [.8, 70, 9], [.92, 70, 9]],
      head: 'M-2 18 L-36 -96 L-38 -118 L-46 -100 L-72 -90 C-80 -88 -80 -76 -72 -75 L-46 -72 L-16 62 L-2 62 Z',
      tail: 'M-3 20 C8 22 10 44 8 60 L3 60 C4 46 3 34 -3 32 Z' },
    duck: { words: 'duck duckling swan goose geese', eye: [-32, -22], legs: [[.42, 16, 8], [.58, 16, 8]],
      top: [[0, .18], [.4, .1], [1, .08]], bot: [[0, .9], [.5, .96], [1, .84]],
      head: 'M-2 34 C-8 14 -10 -4 -12 -18 C-14 -42 -46 -44 -50 -24 L-74 -17 C-79 -15 -79 -9 -74 -9 L-48 -8 C-42 6 -32 34 -22 70 L-2 78 Z',
      tail: 'M-3 12 L30 -8 L20 30 L-3 64 Z' },
    flamingo: { words: 'flamingo', eye: [-56, -72], legs: [[.42, 120, 6], [.56, 120, 6]],
      top: [[0, .28], [.4, .08], [1, .3]], bot: [[0, .78], [.5, .96], [1, .66]],
      head: 'M-2 32 C-12 22 -22 2 -18 -28 C-14 -58 -30 -92 -52 -86 C-70 -82 -76 -64 -72 -54 L-84 -36 L-64 -50 C-62 -66 -50 -72 -42 -64 C-30 -50 -40 -22 -36 4 C-34 32 -20 58 -2 74 Z',
      tail: 'M-3 32 L30 40 L12 48 L28 60 L-3 64 Z' },
    frog: { words: 'frog toad', eye: [-36, 6], legs: [[.18, 16, 14], [.8, 16, 26]],
      top: [[0, .16], [.4, .06], [1, .4]], bot: [[0, .88], [.5, .94], [1, .9]],
      head: 'M-2 18 C-10 8 -22 -10 -36 -8 C-50 -6 -52 10 -47 18 C-64 26 -74 46 -70 60 C-64 76 -30 80 -2 78 Z',
      tail: 'M-3 44 L16 56 L26 80 L10 104 L-30 104 L-30 94 L0 92 L8 78 L-3 70 Z' },
    tortoise: { words: 'tortoise turtle', eye: [-40, 58], legs: [[.16, 20, 18], [.84, 20, 18]],
      top: [[0, .26], [.5, .0], [1, .26]], bot: [[0, .9], [.5, .9], [1, .9]],
      head: 'M-2 60 C-12 52 -30 42 -46 48 C-58 53 -58 72 -46 76 C-30 80 -12 80 -2 84 Z',
      tail: 'M-3 70 L22 82 L-3 86 Z' },
    hedgehog: { words: 'hedgehog porcupine', eye: [-22, 62], legs: [[.2, 12, 12], [.8, 12, 12]], spikes: 9,
      top: [[0, .28], [.5, .06], [1, .28]], bot: [[0, .92], [.5, .94], [1, .92]],
      head: 'M-2 44 C-12 42 -32 54 -54 70 C-60 74 -57 82 -50 81 L-2 88 Z' },
    fish: { words: 'fish minnow trout carp salmon', line: 0, eye: [-22, 42],
      head: 'M-2 22 C-24 24 -44 40 -46 50 C-44 60 -24 76 -2 78 Z',
      top: [[0, .2], [.3, .04], [.75, .14], [1, .26]], bot: [[0, .8], [.3, .96], [.75, .86], [1, .74]],
      tail: 'M-4 50 L38 6 C30 36 30 64 38 94 Z' },
    whale: { words: 'whale', line: 0, eye: [-26, 46],
      head: 'M-2 10 C-34 10 -56 30 -56 52 C-56 72 -34 88 -2 88 Z',
      top: [[0, .1], [.3, .02], [.7, .12], [1, .3]], bot: [[0, .9], [.3, .98], [.7, .92], [1, .78]],
      tail: 'M-6 54 C10 50 20 30 14 4 C26 16 36 14 44 0 C48 30 30 68 -6 66 Z' },
    snake: { words: 'snake serpent worm eel caterpillar', eye: [-14, 22],
      top: [[0, .04], [.25, .18], [.5, .04], [.75, .18], [1, .12]], bot: [[0, .82], [.25, .96], [.5, .82], [.75, .96], [1, .9]],
      head: 'M-2 4 C-16 0 -32 12 -32 30 C-32 46 -16 62 -2 66 Z M-31 28 L-52 20 L-42 30 L-52 40 L-31 33 Z',
      tail: 'M-3 28 C20 34 40 52 58 58 C40 66 18 76 -3 76 Z' },
    crocodile: { words: 'crocodile alligator lizard', eye: [-28, 30], legs: [[.12, 18, 12], [.26, 18, 12], [.74, 18, 12], [.88, 18, 12]],
      top: [[0, .2], [.5, .12], [1, .22]], bot: [[0, .82], [.5, .86], [1, .8]],
      head: 'M-2 22 C-12 16 -24 14 -36 20 L-100 40 C-106 42 -106 50 -100 51 L-62 54 L-100 60 C-106 62 -104 69 -98 69 L-2 78 Z',
      tail: 'M-3 24 C30 28 62 50 96 72 C62 80 30 80 -3 80 Z' },
    squirrel: { words: 'squirrel', eye: [-36, 34], legs: [[.2, 16, 14], [.8, 16, 20]],
      head: 'M-2 26 C-12 18 -22 16 -26 18 L-22 -6 L-36 16 C-40 18 -44 22 -46 26 L-62 42 C-65 48 -58 54 -52 52 L-30 58 C-18 64 -8 64 -2 62 Z',
      tail: 'M-3 84 C30 92 62 60 56 18 C52 -14 20 -24 8 -2 C22 -2 32 12 28 32 C24 50 10 56 -3 54 Z' },
  };
  Object.assign(CAL, {
    grass: { words: 'grass grassy meadow lawn reed hay straw', blades: 1, top: [[0, .34], [.5, .28], [1, .34]], bot: [[0, 1], [1, 1]] },
    tree: { words: 'tree forest oak pine fir willow elm beech', line: 0,
      top: [[0, .42], [.2, .1], [.5, 0], [.8, .1], [1, .42]], bot: [[0, .6], [.2, .9], [.5, .96], [.8, .9], [1, .6]],
      under: [[.5, 'M-9 -8 L-11 54 L-26 64 L26 64 L11 54 L9 -8 Z']] },
    house: { words: 'house cottage hut', straight: 1, roof: 1, top: [[0, .46], [.5, 0], [1, .46]], bot: [[0, 1], [1, 1]],
      over: [[.8, 'M-8 8 L-8 -34 L8 -34 L8 8 Z']] },
    boat: { words: 'boat ship', line: 0, top: [[0, .3], [1, .3]], bot: [[0, .72], [.14, .96], [.86, .96], [1, .72]],
      over: [[.5, 'M-3 4 L-3 -96 L3 -96 L3 4 Z M9 -92 L62 -12 L9 -12 Z M-9 -80 L-48 -12 L-9 -12 Z']] },
    sun: { words: 'sun sunshine sunny', sq: .8, rays: 12, line: 0,
      top: [[0, .3], [.22, .05], [.5, 0], [.78, .05], [1, .3]], bot: [[0, .7], [.22, .95], [.5, 1], [.78, .95], [1, .7]] },
    cloud: { words: 'cloud cloudy', line: 0,
      top: [[0, .3], [.14, .14], [.28, .2], [.42, .03], [.6, .1], [.74, 0], [.88, .14], [1, .3]], bot: [[0, .9], [.1, .98], [.9, .98], [1, .9]] },
    umbrella: { words: 'umbrella parasol', line: 0,
      top: [[0, .26], [.2, .08], [.5, 0], [.8, .08], [1, .26]], bot: [[0, .96], [.125, .88], [.25, .96], [.375, .88], [.5, .96], [.625, .88], [.75, .96], [.875, .88], [1, .96]],
      under: [[.5, 'M-3 -8 L3 -8 L3 60 C3 86 -30 86 -30 60 L-23 60 C-23 77 -3 77 -3 60 Z']] },
    key: { words: 'key', line: 0, eye: [-34, 50, 13], top: [[0, .24], [1, .24]], bot: [[0, .76], [1, .76]],
      head: 'M-3 50 C-3 92 -65 92 -65 50 C-65 8 -3 8 -3 50 Z', under: [[.72, 'M-7 -3 L-7 30 L7 30 L7 -3 Z'], [.93, 'M-7 -3 L-7 22 L7 22 L7 -3 Z']] },
    egg: { words: 'egg', sq: .8, line: 0, top: [[0, .3], [.25, .05], [.6, 0], [1, .26]], bot: [[0, .7], [.25, .95], [.6, 1], [1, .74]] },
    apple: { words: 'apple', line: 0, top: [[0, .28], [.25, .04], [.5, .1], [.75, .04], [1, .28]], bot: [[0, .7], [.25, .96], [.5, 1], [.75, .96], [1, .7]],
      over: [[.5, 'M-3 8 L-1 -24 L5 -24 L3 8 Z M5 -15 C15 -33 36 -33 43 -20 C30 -6 13 -6 5 -15 Z']] },
    basket: { words: 'basket bucket pail', line: 0, top: [[0, .22], [1, .22]], bot: [[0, .82], [.1, 1], [.9, 1], [1, .82]],
      over: [[.5, 'M-56 8 C-56 -70 56 -70 56 8 L47 8 C47 -56 -47 -56 -47 8 Z']] },
    cart: { words: 'cart wagon carriage coach', line: 0, wheels: [[.2, 24], [.8, 24]], top: [[0, .06], [1, .06]], bot: [[0, .74], [1, .74]],
      head: 'M-2 52 L-64 70 L-62 78 L-2 64 Z' },
    crown: { words: 'crown', straight: 1, bot: [[0, .92], [1, .92]],
      top: [[0, 0], [.125, .2], [.25, .02], [.375, .2], [.5, 0], [.625, .2], [.75, .02], [.875, .2], [1, 0]] },
    balloon: { words: 'balloon', line: 0, top: [[0, .3], [.25, .04], [.6, 0], [1, .28]], bot: [[0, .7], [.25, .96], [.6, 1], [1, .72]],
      under: [[.5, 'M-7 -3 L0 9 L7 -3 Z M-2 7 C10 32 -12 54 0 82 L4 81 C-8 54 14 32 2 7 Z']] },
    teapot: { words: 'teapot kettle', top: [[0, .3], [.25, .06], [.5, .02], [.75, .06], [1, .3]], bot: [[0, .8], [.2, .96], [.8, .96], [1, .8]],
      head: 'M-2 62 C-20 60 -32 42 -46 20 L-58 27 C-44 52 -32 80 -2 82 Z', tail: 'M-3 22 C44 12 44 88 -3 78 L-3 66 C24 72 24 28 -3 34 Z',
      over: [[.5, 'M-12 6 C-12 -16 12 -16 12 6 Z']] },
    bed: { words: 'bed', top: [[0, .32], [1, .32]], bot: [[0, .8], [1, .8]],
      head: 'M-2 86 L-2 -12 C-2 -26 -18 -26 -18 -12 L-18 122 L-7 122 L-7 86 Z', tail: 'M-3 86 L-3 12 C-3 0 12 0 12 12 L12 122 L2 122 L2 86 Z',
      over: [[.13, 'M-16 4 C-16 -18 20 -18 20 4 Z']] },
    table: { words: 'table', legs: [[.07, 72, 10], [.93, 72, 10]], roof: 1, top: [[0, .2], [1, .2]], bot: [[0, .7], [1, .7]] },
  });
  // how far down an edge is at a point across the body, with rounded joins between its points (or corners)
  function edge(pts, u) {
    let k = 1; while (k < pts.length - 1 && pts[k][0] < u) k++;
    const [a, ya] = pts[k - 1], [b, yb] = pts[k], t = Math.min(1, Math.max(0, (u - a) / (b - a || 1)));
    return ya + (yb - ya) * (pts.straight ? t : t * t * (3 - 2 * t));
  }
  // the word drawn as the animal: an SVG picture whose body is the word, in full ink, with the rest of the
  // drawing in a lighter tone so that the letters are what the eye reads first
  function calligram(word, kind) {
    const A = CAL[kind], G = typeof KGLYPHS !== 'undefined' ? KGLYPHS : null, chars = [...word];
    if (!A || !G || !chars.length || chars.some(c => !G[c])) return null;
    const top = A.top || BACK, bot = A.bot || BELLY;
    if (A.straight) top.straight = bot.straight = true;
    /* Reading comes first. The letters keep the proportions of ordinary (narrow) type: the body is as wide as the
       word, tall letters stay taller than small ones, and the body never gets thinner than THIN of its height,
       however the outline pinches. */
    const ASC = -G.l[2], DESC = G.g[4], LINE = .86, THIN = .64, natural = chars.reduce((n, c) => n + G[c][0], 0) / ASC * 100;
    const W = natural * (A.sq || 1) * Math.min(.7, Math.max(.44, .5 + (5 - chars.length) * .04)), gap = 7 / W;
    const box = [0, 0, W, 100];                                   // grows to hold the head, legs and tail
    const see = (x, y) => { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); };
    const f = n => (Math.round(n * 10) / 10).toString();
    const span = u => { let t = edge(top, u), b = edge(bot, u); if (b - t < THIN) { const m = Math.min(1 - THIN / 2, Math.max(THIN / 2, (t + b) / 2)); t = m - THIN / 2; b = m + THIN / 2; } return [t, b]; };
    const upper = u => span(u)[0] * 100, lower = u => span(u)[1] * 100;
    const pt = (u, v) => { const [t, b] = span(u); return f(u * W) + ' ' + f((t + v * (b - t)) * 100); };
    // an outline written for the left end, moved along the body; its points widen the picture
    const place = (d, dx, dy = 0) => d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (m, x, y) => { see(+x + dx, +y + dy); return f(+x + dx) + ' ' + f(+y + dy); });
    const dot = (x, y, r) => { see(x - r, y - r); see(x + r, y + r); return `M${f(x - r)} ${f(y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`; };
    const total = chars.reduce((n, c) => n + G[c][0], 0);
    let d = '', x0 = 0;
    for (const c of chars) {
      const [adv, l, tp, r, bt, path] = G[c], x1 = x0 + adv / total;
      // each letter fills its own slice of the body, from the upper edge to the lower edge
      // every letter stands on the same line, as in ordinary type: small letters reach most of the way up, and
      // the tails of g, p and y hang in the strip kept for them underneath
      const up = Math.max(0, (tp + ASC) / ASC) * .6;
      const at = (x, y) => [x0 + gap / 2 + (x - l) / (r - l) * (x1 - x0 - gap), y <= 0 ? up + (y - tp) / -tp * (LINE - up) : LINE + Math.min(1, y / DESC) * (1 - LINE)];
      let cur = [0, 0], start = [0, 0];
      for (const m of path.matchAll(/([MLQCZ])([^MLQCZ]*)/g)) {
        const n = m[2].trim() ? m[2].trim().split(' ').map(Number) : [];
        if (m[1] === 'Z') { d += 'Z'; cur = start; continue; }
        const end = at(n[n.length - 2], n[n.length - 1]);
        if (m[1] === 'M') { d += 'M' + pt(...end); start = end; cur = end; continue; }
        // straight and curved strokes alike are cut into short pieces, so they follow the body's edges
        const c1 = m[1] === 'L' ? null : at(n[0], n[1]), c2 = m[1] === 'C' ? at(n[2], n[3]) : null, N = 5;
        for (let k = 1; k <= N; k++) {
          const t = k / N, q = 1 - t;
          const p = !c1 ? [cur[0] + (end[0] - cur[0]) * t, cur[1] + (end[1] - cur[1]) * t]
            : !c2 ? [q * q * cur[0] + 2 * q * t * c1[0] + t * t * end[0], q * q * cur[1] + 2 * q * t * c1[1] + t * t * end[1]]
            : [q * q * q * cur[0] + 3 * q * q * t * c1[0] + 3 * q * t * t * c2[0] + t * t * t * end[0], q * q * q * cur[1] + 3 * q * q * t * c1[1] + 3 * q * t * t * c2[1] + t * t * t * end[1]];
          d += 'L' + pt(...p);
        }
        cur = end;
      }
      x0 = x1;
    }
    const parts = [];
    // the belly: a thin line under the letters that ties head, legs and tail together
    if (A.line !== 0 && (A.legs || A.head || A.line === undefined)) {
      let b = ''; const N = 16;
      for (let k = 0; k <= N; k++) b += (k ? 'L' : 'M') + f(k / N * W) + ' ' + f(lower(k / N) + 4);
      for (let k = N; k >= 0; k--) b += 'L' + f(k / N * W) + ' ' + f(lower(k / N) + 9);
      parts.push(b + 'Z');
    }
    for (const [u, len, wd] of A.legs || []) {
      const x = u * W, y = lower(u) + 5, r = wd / 2; see(x - r, y + len); see(x + r, y + len);
      parts.push(`M${f(x - r)} ${f(y)}V${f(y + len - r)}a${r} ${r} 0 0 0 ${wd} 0V${f(y)}Z`);
    }
    for (let k = 0; k < (A.spikes || 0); k++) {                    // prickles standing on the back
      const u = (k + .5) / A.spikes, x = u * W, y = upper(u) - 4, lean = (u - .5) * 26; see(x + lean, y - 24);
      parts.push(`M${f(x - 7)} ${f(y)}L${f(x + lean)} ${f(y - 24)}L${f(x + 7)} ${f(y)}Z`);
    }
    if (A.roof) {                                                  // a line along the upper edge, a little wider than the body
      let b = ''; const N = 16, o = 9, at = k => f(-o + k / N * (W + 2 * o)) + ' ';
      for (let k = 0; k <= N; k++) b += (k ? 'L' : 'M') + at(k) + f(upper(k / N) - 10);
      for (let k = N; k >= 0; k--) b += 'L' + at(k) + f(upper(k / N) - 4);
      see(-o, 0); see(W + o, -10); parts.push(b + 'Z');
    }
    for (let k = 0, n = A.blades ? chars.length * 2 + 3 : 0; k < n; k++) {   // blades of grass, each its own height and lean
      const u = (k + .5) / n, x = u * W, y = upper(u) - 3, h = 46 + (k * 37) % 7 * 10, lean = 10 + ((k * 53) % 9 - 4) * 5;
      see(x + lean, y - h); see(x - 5, y);
      parts.push(`M${f(x - 4.5)} ${f(y)}Q${f(x - 3)} ${f(y - h * .6)} ${f(x + lean)} ${f(y - h)}Q${f(x + 4)} ${f(y - h * .5)} ${f(x + 4.5)} ${f(y)}Z`);
    }
    for (let k = 0; k < (A.rays || 0); k++) {                      // points all round, like the sun's rays
      const a = k / A.rays * 2 * Math.PI, cx = W / 2, c = Math.cos(a), sn = Math.sin(a), p = (r, t) => [cx + (W / 2 + r) * c - t * sn, 50 + (50 + r) * sn + t * c];
      const q = [p(10, -7), p(38, 0), p(10, 7)]; q.forEach(z => see(...z));
      parts.push('M' + q.map(z => f(z[0]) + ' ' + f(z[1])).join('L') + 'Z');
    }
    for (const [u, r] of A.wheels || []) parts.push(dot(u * W, lower(u) + r + 6, r) + dot(u * W, lower(u) + r + 6, r * .36));
    for (const [u, q] of A.over || []) parts.push(place(q, u * W, upper(u) - 4));
    for (const [u, q] of A.under || []) parts.push(place(q, u * W, lower(u) + 5));
    if (A.head) parts.push(place(A.head, -5) + (A.eye ? dot(A.eye[0] - 5, A.eye[1], A.eye[2] || 4) : ''));
    for (const [x, y, r] of A.dots || []) parts.push(dot(x - 5, y, r));
    if (A.tail) parts.push(place(A.tail, W + 5));
    const [bx, by, bx2, by2] = [box[0] - 2, box[1] - 2, box[2] + 2, box[3] + 2], h = by2 - by;
    // --h: how tall the whole animal is in body heights;  --b: how far it reaches below the body
    return `<svg class="kcal k-${kind}" viewBox="${f(bx)} ${f(by)} ${f(bx2 - bx)} ${f(h)}" style="--w:${((bx2 - bx) / h).toFixed(3)};--h:${(h / 100).toFixed(3)};--b:${((by2 - 100) / 100).toFixed(3)}" aria-hidden="true">`
      + `<path fill-rule="evenodd" d="${d}"/>` + '<g class="kpart">' + parts.map(q => `<path fill-rule="evenodd" d="${q}"/>`).join('') + '</g>' + '</svg>';
  }
  // size words describe things rather than act, so they only move for the younger bands
  const SIZE = { grow: 'big bigger biggest large larger largest huge enormous giant gigantic immense tremendous',
                 tall: 'tall taller tallest high higher highest',
                 shrink: 'small smaller smallest tiny tinier tiniest little littlest wee short shorter shortest',
                 stretch: 'long longer longest wide wider widest', round: 'round', slow: 'slow slowly slower slowest' };
  // words an ending would wrongly turn into a moving word: hoped is not hop + ed, weed is not wee + d
  const NOT = new Set('hope hoped hopes hoping weed weeds shed sheds longed longing longs winding winded pined pining'.split(' '));
  const LEX = new Map(), SIZES = new Set();
  for (const [k, ws] of Object.entries(MOVES)) for (const w of ws.split(' ')) LEX.set(w, k);
  for (const [k, ws] of Object.entries(SHAPE)) for (const w of ws.split(' ')) LEX.set(w, k);
  for (const [k, a] of Object.entries(CAL)) for (const w of a.words.split(' ')) LEX.set(w, k);
  for (const [k, ws] of Object.entries(SIZE)) for (const w of ws.split(' ')) { LEX.set(w, k); SIZES.add(w); }
  const PRONOUN = new Set('he she they it i we you the a his her their out aloud'.split(' '));
  const ROMAN = /^[IVXLC]+$/;
  const set = s => new Set(s.split(' '));
  /* ---------- context: the words around a moving word that show it means something else here ---------- */
  // word (base form) -> neighbours that switch its effect off:
  //   prev / next: the word just before / just after;  near: any of the three words after it, in the same clause
  const OFF = {
    fall: { prev: 'face faces eye eyes glance', next: 'upon silent ill sick short', near: 'love' },   // her eye fell upon, fell in love
    burst: { next: 'into of out' },                                    // burst into laughter, a burst of tears
    break: { prev: 'day', next: 'into out up', near: 'upon silence stillness spell news promise word heart fast' },
    tired: { next: 'of' },
    long: { prev: 'as so how before day night year life ere', next: 'ago as time while before after since enough' },
    longer: { prev: 'no any' },
    short: { prev: 'for in', next: 'time while' },
    high: { next: 'time' },
    fast: { prev: 'hold held stuck caught shut tied stood made', next: 'hold shut' },   // caught fast hold
    blow: { next: 'upon on out', near: 'whistle trumpet horn bugle bubbles nose blast blasts candle' },
    throw: { next: 'up open himself herself itself themselves myself' },
    run: { prev: 'shiver shivers tears river road path stream there blood', next: 'thus short' },
    race: { next: 'of' }, dash: { next: 'of' }, roll: { next: 'of' },  // a race of men, a dash of humour
    drop: { prev: 'a one every last', next: 'of' },                    // a drop of water
    wave: { prev: 'heat' },
    bear: { exact: 1, prev: 'to not cannot never could couldnt can cant would will' }, duck: { exact: 1, prev: 'to' },   // could not bear it
    hide: { exact: 1, prev: 'plaited the a his her its their our' }, hides: { prev: 'up hairy two the their our of' },   // an animal's hide
    little: { next: 'while more less bit of use longer deeper further farther better' },   // a little while
    leaves: { prev: 'he she it who that never then' },                 // she leaves the room
    bark: { exact: 1, prev: 'of birch tree the like', next: 'bucket canoe' },    // a piece of bark, but a barking dog
    pointed: { next: 'to at out with towards toward up upward down' }, // pointed to the door
    round: { prev: 'turn turned turning turns looked look came go went all miles' },
    rushes: { prev: 'the' },                                           // amongst the rushes
  };
  for (const o of Object.values(OFF)) for (const k in o) if (k !== 'exact') o[k] = set(o[k]);
  // some words only move with the right word after them: turned round, but not "it was her turn"
  const ONLY = { turn: set('round around about over somersault somersaults cartwheels') };
  const NEG = set('not never cannot neither nor without'), GOES = set('help only stopped stop ceased'), THING = set('leafy snow spiky sharp ' + Object.keys(SHAPE).join(' ') + ' ' + Object.keys(CAL).join(' '));   // things stay what they are when denied
  const DET = set('the a an his her its their my your our this that these those him them it me us you');
  // size words that are stressed, or said of the thing itself: so big, how small, it was tiny
  const STRESS = set('so very too such how quite most more as was were is are am be been grew grow grows grown became become looked seemed got');
  // "grew" + a describing word is becoming, not growing: grew dark, grew very old. These words keep it growing.
  const AMP = set('so very quite too all more most rather no any much even sometimes just'),
        GROWS = set('in on up out from beneath under round around there here at and into over by among along between upon beside near ' +
                    'through till until again a an the to like when where while but or that which together apace fat fatter thick ' +
                    'great pretty wild many some quicker faster');
  const plain = t => (t || '').toLowerCase().replace(/[^a-z]/g, '');
  const ends = t => /[,;:.!?—–"”)]$/.test(t || '');                  // the clause stops after this word
  // "did not even bark", "we cannot fly": it did not happen, so nothing moves
  function denied(ws, j) {
    for (let k = j - 1; k >= 0 && k >= j - 3 && !ends(ws[k]); k--) {
      const t = (ws[k] || '').toLowerCase().replace(/[^a-z’']/g, '');
      if (GOES.has(t)) return false;                                   // could not help laughing; never stopped running
      if (NEG.has(t) || /n[’']t$/.test(t)) return true;
    }
    return false;
  }
  const letters = w => w.toLowerCase().replace(/[’']s$/, '').replace(/[^a-z]/g, '').replace(/([a-z])\1\1+/g, '$1');   // scr-r-ritch -> scritch
  function lemma(w) {
    if (!w || NOT.has(w)) return null;
    if (LEX.has(w)) return w;
    for (const [suf, add] of [['ing', ''], ['ing', 'e'], ['ies', 'y'], ['ied', 'y'], ['ed', ''], ['ed', 'e'], ['es', ''], ['s', ''], ['d', ''], ['ly', '']]) {
      if (!w.endsWith(suf)) continue;
      let b = w.slice(0, -suf.length) + add;
      if (b.length < 3) continue;          // "shed" is not "sh" + ed
      if (LEX.has(b)) return b;
      if (/(.)\1$/.test(b)) { b = b.slice(0, -1); if (LEX.has(b)) return b; }   // hopped -> hop
      if (suf === 'ly' && /i$/.test(b) && LEX.has(b.slice(0, -1) + 'y')) return b.slice(0, -1) + 'y';
    }
    return null;
  }
  // irregular forms -> the base form the context table is keyed by
  const BASE = { grew: 'grow', grown: 'grow', fell: 'fall', fallen: 'fall', broke: 'break', broken: 'break', blew: 'blow', blown: 'blow',
                 threw: 'throw', thrown: 'throw', ran: 'run' };
  const base = (w, l) => BASE[w] || BASE[l] || l;
  // the effect for word j of a sentence, looking at the words around it. Size words come back as "size:…" when
  // they are stressed and "plain:…" when they just describe (the little door), and silhouettes as "shape:…" (letters that
  // stand like the thing) or "cal:…" (an animal drawn with the word):
  // the reader plays those more sparingly.
  function effectAt(ws, j) {
    const raw = ws[j] || '';
    // "sneezed—'Kertyschoo!'" is one token: use the first piece that has an effect
    if (/[—–]/.test(raw)) {
      const ps = raw.split(/[—–]+/).filter(Boolean).map((p, i, a) => i < a.length - 1 ? p + '—' : p);   // each piece a word of its own
      for (let i = 0; i < ps.length; i++) { const m = effectAt([...ws.slice(0, j), ...ps, ...ws.slice(j + 1)], j + i); if (m) return m; }
      return null;
    }
    const core = raw.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
    // DRINK ME; but not a chapter's opening word in capitals ("ALICE was beginning")
    if (j > 0 && core.length > 1 && core === core.toUpperCase() && /[A-Z]/.test(core) && !ROMAN.test(core)) return 'sign';
    let w = letters(raw), lead = '';
    if (raw.includes('-') && !lemma(w)) {         // lippity-lippity, twirly-whirly: the first part that moves
      if (/^grown-up/i.test(core)) return null;
      const ps = raw.split('-').map(letters), k = ps.findIndex(lemma);
      if (k >= 0) { w = ps[k]; lead = ps[k - 1] || ''; }             // birch-bark: "birch" is the word before
    }
    if (w === 'cried' || w === 'cry') {           // "cried Dorothy" / '"No!" she cried' = shouted; otherwise wept
      const next = (ws[j + 1] || '').replace(/^[^\p{L}]+/u, ''), quoted = t => /["”’]$/.test(t || '');
      // just after a quotation ("…!" cried, "…!" she cried) or followed by who said it: shouted
      return /^\p{Lu}/u.test(next) || PRONOUN.has(next.toLowerCase().replace(/[^a-z]/g, '')) || quoted(ws[j - 1]) || quoted(ws[j - 2]) ? 'loud' : 'cry';
    }
    const l = lemma(w); if (!l) return null;
    const kind = LEX.get(l);
    if (CAL[kind] && w !== l && !/s$/.test(w)) return null;   // a beard is not a bear, and ducked is not a duck: drawn things are nouns
    const mid = j > 0 && !/[.!?:"“”]$/.test(ws[j - 1] || '');
    if (mid && /^\p{Lu}\p{Ll}/u.test(core) && !['loud', 'sneeze'].includes(kind) && !CAL[kind]) return null;   // a name: Jack Sharp; but the Rabbit is a rabbit
    // neighbours in the same clause: nothing before the word if a clause just ended, nothing after if this word ends one
    const prev = lead || (j > 0 && !ends(ws[j - 1]) ? plain(ws[j - 1]) : ''), stop = ends(raw);
    const next = stop ? '' : plain(ws[j + 1]);
    const after = []; for (let k = j + 1; !stop && k <= j + 3 && k < ws.length; k++) { after.push(plain(ws[k])); if (ends(ws[k])) break; }
    if ((w === 'fast' || base(w, l) === 'fall' || l === 'drop') && next === 'asleep') return 'drowsy';
    if (l === 'round' && (next === 'and' && after[1] === 'round' || prev === 'and' && plain(ws[j - 2]) === 'round')) return 'spin';   // round and round
    if (base(w, l) === 'grow') {
      if (next === 'to' && !DET.has(after[1])) return null;            // grew to like it; but grew to her full size
      const a = after.find(x => !AMP.has(x));
      if (a && !GROWS.has(a) && !SIZES.has(lemma(a)) && !/ly$/.test(a)) return null;
    }
    for (const o of [OFF[w], OFF[l], OFF[base(w, l)]]) {
      if (o && (!o.exact || o === OFF[w]) && (o.prev?.has(prev) || o.next?.has(next) || o.near && after.some(a => o.near.has(a)))) return null;
    }
    if (ONLY[l] && !ONLY[l].has(next)) return null;
    if (!THING.has(kind) && !SIZES.has(l) && denied(ws, j)) return null;
    if (SIZES.has(l)) {
      if (l === 'round' && DET.has(next)) return null;                 // round the corner, round her neck
      if (l === 'little' && prev === 'a' && /[.!?;:"”’]$/.test(raw)) return null;   // it hurt a little.
      const named = !stop && /^\p{Lu}/u.test((ws[j + 1] || '').replace(/^[^\p{L}]+/u, ''));
      if (named && /^\p{Lu}/u.test(core)) return null;                // a name: Little Benjamin, Little Red Riding Hood
      const twice = after.includes(w) || [plain(ws[j - 1]), plain(ws[j - 2])].includes(w);       // longer and longer
      const stressed = !named && STRESS.has(prev) || twice || stop || /(er|est)$/.test(l) || !next;
      return (stressed ? 'size:' : 'plain:') + kind;
    }
    return CAL[kind] ? 'cal:' + kind : SHAPE[kind] ? 'shape:' + kind : kind;
  }
  const moveOf = w => { const m = effectAt([w], 0); return m && m.replace(/^(size|plain|shape|cal):/, ''); };

  // "THE TALE OF PETER RABBIT" -> "The Tale of Peter Rabbit"; "BY" -> "by"
  const SMALL = new Set('a an and as at by for in of on or the to with'.split(' '));
  const titleCase = t => t.toLowerCase().split(' ').map((w, k) => k && SMALL.has(w.replace(/\W/g, '')) ? w
    : w.replace(/\p{L}/u, c => c.toUpperCase())).join(' ').replace(/^by$/i, 'by');

  /* ---------- data ---------- */
  async function loadList() {
    if (K.list) return K.list;
    try { K.list = await (await fetch('books/kids.json', { cache: 'no-cache' })).json(); } catch (e) { K.list = []; }
    return K.list;
  }
  const bandOf = id => (K.list || []).find(k => k.id === id)?.age || null;
  const starred = id => !!store.get('kstar:' + id);

  /* ---------- the view ---------- */
  function el() { return $('kidsView'); }
  function init() {
    if (K.inited) return; K.inited = true;
    el().addEventListener('click', onClick);
    el().addEventListener('pointerdown', onHoldStart);
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => el().addEventListener(ev, onHoldEnd));
    au.addEventListener('play', () => { if (K.book) { setPlay(true); if (!K.raf) K.raf = requestAnimationFrame(loop); } });
    au.addEventListener('pause', () => { if (K.book && !(au.ended && chain.i + 1 < chain.parts.length)) { setPlay(false); save(); } });
    au.addEventListener('timeupdate', () => { if (K.book) { save(); if (au.paused) tick(); } });
    let rz = 0;
    addEventListener('resize', () => { if (K.book) { clearTimeout(rz); rz = setTimeout(fit, 120); } });
  }
  // The younger bands have one fixed look. Older readers choose theirs, as in the grown-ups' reader.
  const OPT = { rate: '0.9', view: 'glow', font: 'andika', lh: '1.55', width: '30', fs: '1' };
  const YOUNG = { rate: '0.85', view: 'live' };
  const KFS = [0.8, 0.9, 1, 1.15, 1.3, 1.5, 1.75], KRATES = [0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5];
  const opt = k => K.band === '8-12' ? store.get('kopt:' + k) || OPT[k] : YOUNG[k] || OPT[k];
  const isDark = () => store.get('kdark') === '1';
  function applyK() {
    const v = el(), reading = !!K.book;
    v.className = 'kids' + (reading ? ` reading band-${K.band.replace('-', '_')} v-${opt('view')}` + (au.paused ? ' paused' : '') : '') + (isDark() ? ' dark' : '');
    document.querySelector('meta[name=theme-color]').content = isDark() ? '#10162a' : '#fff6e6';
    v.querySelectorAll('[data-k="dark"]').forEach(b => { b.textContent = isDark() ? '☀' : '☾'; });
    if (!reading) return;
    v.dataset.font = opt('font');
    v.style.setProperty('--kscale', opt('fs')); v.style.setProperty('--klh', opt('lh')); v.style.setProperty('--kcol', opt('width') + 'em');
    K.rate = +opt('rate') || 1; chain.setRate(K.rate);
    v.querySelectorAll('.kseg[data-o]').forEach(g => g.querySelectorAll('button').forEach(b =>
      b.classList.toggle('on', b.dataset.v === (g.dataset.o === 'dark' ? (isDark() ? '1' : '0') : opt(g.dataset.o)))));
    const out = v.querySelector('.kfsout'); if (out) out.textContent = `${KFS.indexOf(+opt('fs')) + 1} / ${KFS.length}`;
  }
  const seg = (o, items) => `<div class="kseg" data-o="${o}">` + items.map(([v, t, c]) => `<button data-k="opt" data-v="${v}"${c ? ` class="${c}"` : ''}>${t}</button>`).join('') + '</div>';
  const sheetHtml = () => `<div class="kscrim" data-k="optclose" hidden></div>
    <div class="ksheet" role="dialog" aria-label="Reading options" hidden><h2>Reading</h2>
      <div class="kopt"><span>Speed</span>${seg('rate', KRATES.map(r => [r, r + '×']))}</div>
      <div class="kopt"><span>Text size</span><div class="kseg"><button data-k="fs" data-v="-1" aria-label="Smaller text">A−</button><output class="kfsout"></output><button data-k="fs" data-v="1" aria-label="Bigger text">A+</button></div></div>
      <div class="kopt"><span>Words</span>${seg('view', [['live', 'One at a time'], ['glow', 'Highlight'], ['page', 'Page']])}</div>
      <div class="kopt"><span>Light</span>${seg('dark', [['0', 'Paper'], ['1', 'Dark room']])}</div>
      <div class="kopt"><span>Typeface</span>${seg('font', [['andika', 'Andika', 'kf-a'], ['literata', 'Literata', 'kf-l'], ['atkinson', 'Atkinson', 'kf-h']])}</div>
      <div class="kopt"><span>Spacing</span>${seg('lh', [['1.4', 'Snug'], ['1.55', 'Normal'], ['1.85', 'Airy']])}</div>
      <div class="kopt"><span>Width</span>${seg('width', [['24', 'Narrow'], ['30', 'Medium'], ['38', 'Wide']])}</div>
      <p class="knote">One at a time shows each word as it is read. Highlight marks the sentence being read. Page shows plain text.
        Tap any word to hear it.</p>
      <button class="kplay wide" data-k="optclose">Done</button></div>`;
  function sheet(open) {
    el().querySelectorAll('.kscrim,.ksheet').forEach(x => { x.hidden = !open; });
  }

  // typefaces for the word effects: free Google Fonts, fetched the first time kids mode opens
  const FAMILIES = ['Germania One', 'Lilita One', 'Titan One', 'Fredoka:wght@600', 'Big Shoulders Display:wght@700', 'Racing Sans One',
    'Shantell Sans:wght@600', 'Poiret One', 'Black Ops One', 'IM Fell English SC', 'Rubik Glitch', 'Rubik Wet Paint', 'Rubik Gemstones',
    'Rubik 80s Fade', 'Rubik Bubbles', 'Rubik Distressed', 'Rubik Vinyl', 'Rubik Spray Paint', 'Comfortaa:wght@400', 'Akronim',
    'Krona One', 'Sniglet:wght@800', 'Mystery Quest', 'Rubik Beastly', 'Henny Penny', 'Snowburst One'];
  const FONTS = 'https://fonts.googleapis.com/css2?' + FAMILIES.map(f => 'family=' + f.replace(/ /g, '+')).join('&') + '&display=swap';
  function loadFonts() {
    if (document.getElementById('kidsFonts')) return;
    const l = document.createElement('link'); l.id = 'kidsFonts'; l.rel = 'stylesheet'; l.href = FONTS; document.head.appendChild(l);
  }
  // the letter outlines for the animal shapes, fetched the first time kids mode opens; without them animals stay plain words
  let glyphs = null;
  const loadGlyphs = () => glyphs || (glyphs = new Promise(done => {
    if (typeof KGLYPHS !== 'undefined') return done();
    const sc = document.createElement('script'); sc.src = 'kids-glyphs.js'; sc.onload = sc.onerror = () => done(); document.head.appendChild(sc);
  }));

  async function show(id) {
    init(); loadFonts();
    store.set('kids', '1');
    document.body.classList.add('kidsmode');
    el().hidden = false; applyK();
    await Promise.all([loadList(), library.length ? 0 : loadLibrary(), loadGlyphs()]);
    if (id) openBook(id); else home();
  }
  function hide() {
    if (K.book) closeBookK();
    document.body.classList.remove('kidsmode');
    if (el()) el().hidden = true;
    if (typeof applyLook === 'function') applyLook();     // the grown-ups' colours again
  }

  /* ---------- home ---------- */
  function home() {
    if (K.book) closeBookK();
    document.title = 'Read & Listen for kids';
    const byId = Object.fromEntries(library.map(b => [b.id, b]));
    // kids.json may pick a cover: a better picture than the first one in the book (a plain binding, an endpaper)
    const books = (K.list || []).filter(k => byId[k.id]).map(k => ({ ...byId[k.id], age: k.age, coverAt: k.coverAt, ...(k.cover ? { cover: k.cover } : {}) }));
    const stars = books.filter(b => starred(b.id)).length;
    let html = `<header class="khead"><h1>Story time</h1>
      <span class="kstars" aria-label="${stars} stars">★ ${stars}</span>
      <button class="kbtn" data-k="dark" aria-label="Dark room">${isDark() ? '☀' : '☾'}</button>
      <button class="khold" data-hold="exit" aria-label="Grown-ups: press and hold to leave kids mode"><span>Hold to leave</span></button></header>`;
    for (const band of ['baby', '4-8', '8-12']) {
      const bs = books.filter(b => b.age === band);
      if (!bs.length) continue;
      html += `<h2 class="kband">${BANDS[band].name}</h2><div class="kshelf">` + bs.map(b => `
        <a class="kbook" href="#/kids/${encodeURIComponent(b.id)}">
          <span class="kcov"><img src="${coverFor(b)}" alt="" loading="lazy"${b.coverAt && /^[\d% a-z]+$/.test(b.coverAt) ? ` style="object-position:${b.coverAt}"` : ''}>${starred(b.id) ? '<i class="kstar" aria-label="Finished">★</i>' : ''}</span>
          <span class="kt">${esc(b.title)}</span></a>`).join('') + '</div>';
    }
    if (!books.length) html += '<p class="kempty">No kids’ books yet. A grown-up can add some to books/kids.json.</p>';
    el().innerHTML = html;
    scrollTo(0, 0);
  }

  /* ---------- reader ---------- */
  async function openBook(id) {
    const band = bandOf(id);
    if (!band) { location.replace('#/kids'); return; }
    let data;
    try { data = await (await fetch(`books/${encodeURIComponent(id)}/book.json`)).json(); }
    catch (e) { el().innerHTML = '<p class="kempty">This book didn’t load. <a href="#/kids">Back</a></p>'; return; }
    K.book = data; K.band = band; K.page = -1;
    document.title = data.title;
    paginate();
    el().innerHTML = `<div class="kreader">
      <header class="ktop"><a class="kbtn" href="#/kids" aria-label="All books">⌂</a>
        <div class="kprog" aria-hidden="true"><i></i></div>
        <span class="ktitle">${esc(data.title)}</span>${band === '8-12' ? '<button class="kbtn" data-k="options" aria-label="Reading options">Aa</button>' : ''}</header>
      <main class="kpage" aria-live="off"></main>
      <footer class="kctl">
        <button class="kbtn big" data-k="prev" aria-label="Previous page">‹</button>
        <button class="kbtn" data-k="again" aria-label="Read this page again">↺</button>
        <button class="kplay" data-k="play" aria-label="Play">▶</button>
        <button class="kbtn" data-k="dark" aria-label="Dark room">${isDark() ? '☀' : '☾'}</button>
        <button class="kbtn big" data-k="next" aria-label="Next page">›</button>
      </footer>${band === '8-12' ? sheetHtml() : ''}</div>`;
    applyK();
    // the story runs from its first line to its last: the LibriVox announcements, and the other stories of a
    // collection recording, are skipped
    const cs = data.cues, last = cs[cs.length - 1];
    K.storyStart = Math.max(0, cs[0][0] / 100 - 0.6);
    K.storyEnd = (last[0] + (last[4][last[4].length - 1] || 0)) / 100 + 1.5;
    K.finished = false;
    const saved = +store.get('kpos:' + id) || 0;
    const pos = saved > K.storyStart && saved < K.storyEnd ? saved : K.storyStart;
    chain.load(data.parts, pos);
    chain.findSkips(cs);
    tick(true);
    if ('mediaSession' in navigator) try {
      navigator.mediaSession.metadata = new MediaMetadata({ title: data.title, artist: data.author, artwork: [{ src: new URL(coverFor(data), location.href).href }] });
    } catch (e) {}
  }
  function closeBookK() {
    save(); au.pause(); au.removeAttribute('src'); au.load();
    K.book = null; chain.i = -1; cancelAnimationFrame(K.raf); K.raf = 0; clearTimeout(K.sayT);
    applyK();
  }
  function save() {
    if (!K.book || chain.i < 0) return;
    if (K.finished) store.del('kpos:' + K.book.id);   // a finished book starts again next time
    else store.set('kpos:' + K.book.id, chain.time.toFixed(1));
  }

  // pages: pieces of sentences sized for the age band. Younger bands split a long sentence at a comma,
  // semicolon or dash near the limit; a chapter start, a heading or a new picture starts a page.
  function paginate() {
    const cues = K.book.cues, imgs = K.book.images || [], chStart = new Set((K.book.chapters || []).map(c => c.c));
    const imgAt = new Map(imgs.map(m => [m.c, m.src]));
    const phone = Math.min(innerWidth, innerHeight) < 600;      // a phone holds fewer words than a tablet
    const L = { baby: { n: 1, w: phone ? 14 : 18 }, '4-8': { n: 2, w: phone ? 22 : 30 }, '8-12': { n: 8, w: phone ? 60 : 100 } }[K.band];
    const units = [];
    cues.forEach((c, i) => {
      const ws = c[3].split(' ');
      if (K.band === '8-12' || ws.length <= L.w * 1.2) { units.push({ i, a: 0, b: ws.length }); return; }
      let a = 0;
      while (a < ws.length) {
        let b = Math.min(ws.length, a + L.w);
        if (b < ws.length) {
          let cut = -1;
          for (let k = b; k > a + L.w * 0.45; k--) if (/[,;:—–]$/.test(ws[k - 1])) { cut = k; break; }
          if (cut > 0) b = cut;
          if (ws.length - b < 4) b = ws.length;          // don't leave two words on their own
        }
        units.push({ i, a, b }); a = b;
      }
    });
    // the younger bands open on the book's cover picture until the story's own first picture comes along
    const cover = (K.list || []).find(k => k.id === K.book.id)?.cover || K.book.cover || null;
    const pages = []; let cur = null, pic = K.band === '8-12' ? null : cover;
    units.forEach((u, k) => {
      const c = cues[u.i], words = u.b - u.a, head = c[2] === 1, first = u.a === 0;
      if (first && imgAt.has(u.i)) pic = imgAt.get(u.i);
      const fresh = !cur || first && (chStart.has(u.i) || imgAt.has(u.i)) || head && cur.n > 0
        || cur.n >= L.n || cur.w + words > L.w && cur.n > 0
        || K.band === '8-12' && cur.w > L.w * 0.6 && c[1] !== cues[units[k - 1].i][1];   // older readers: prefer paragraph ends
      if (fresh) { cur = { units: [], n: 0, w: 0, pic: K.band === '8-12' ? (first && imgAt.get(u.i)) || null : pic }; pages.push(cur); }
      cur.units.push(u); if (!head) cur.n++; cur.w += words;
    });
    const tOf = (i, j) => (cues[i][0] + (cues[i][4][j] ?? 0)) / 100;
    // every page gets its own start time, so the page finder and next/previous never skip one
    pages.forEach((p, k) => { const u = p.units[0]; p.start = Math.max(tOf(u.i, u.a), k ? pages[k - 1].start + 0.03 : 0); });
    // an animal is drawn the first time it comes up, then rests for two pages: a page of "Pig… Pig… Pig" keeps its words
    let recent = [new Set(), new Set()];
    for (const p of pages) {
      const here = new Set();
      if (K.band !== 'baby') for (const u of p.units) {
        if (cues[u.i][2] === 1) continue;
        const ws = cues[u.i][3].split(' ');
        for (let j = u.a; j < u.b; j++) { const m = effectAt(ws, j); if (m && m.startsWith('cal:') && !recent.some(r => r.has(m.slice(4)))) here.add(m.slice(4)); }
      }
      p.cal = here; recent = [here, recent[0]];
    }
    K.pages = pages;
  }
  function pageAt(t) {
    let lo = 0, hi = K.pages.length - 1, r = 0;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (K.pages[m].start <= t + 0.012) { r = m; lo = m + 1; } else hi = m - 1; }
    return r;
  }
  function renderPage(k, dir) {
    const P = K.pages[k], cues = K.book.cues, main = el().querySelector('.kpage');
    if (!P || !main) return;
    K.page = k; K.words = []; K.wt = []; K.ptr = 0; K.now = null;
    // the picture stays put while the text turns; it only changes (with a soft fade) when the picture does
    let fig = main.querySelector('.kpic');
    if ((fig?.dataset.src || null) !== (P.pic || null)) {
      fig?.remove(); fig = null;
      if (P.pic) {
        fig = document.createElement('figure'); fig.className = 'kpic new'; fig.dataset.src = P.pic;
        fig.innerHTML = `<img src="books/${encodeURIComponent(K.book.id)}/${P.pic}" alt="">`;
        main.prepend(fig);
      }
    }
    const text = document.createElement('div'); text.className = 'ktext';
    let block = null, para = null;
    const sized = new Set();
    for (const u of P.units) {
      const [st, pa, kind, t, wo] = cues[u.i];
      if (!block || pa !== para || (kind === 1) !== (block.tagName === 'H2')) {
        block = document.createElement(kind === 1 ? 'h2' : 'p'); para = pa; text.appendChild(block);
      } else block.append(' ');
      const s = document.createElement('span'); s.className = 'ks'; s.dataset.i = u.i;
      const ws = (kind === 1 || t === t.toUpperCase() && /[A-Z]{2}/.test(t) && t.split(' ').length < 9 ? titleCase(t) : t).split(' ');
      for (let j = u.a; j < u.b; j++) {
        if (j > u.a) s.append(' ');
        const e = document.createElement('span'); e.className = 'kw'; e.textContent = ws[j] ?? '';
        let mv = kind === 1 ? null : effectAt(ws, j);
        let art = null;
        if (mv && mv.startsWith('cal:')) {     // an animal drawn with its own word, once on the pages that show it
          const kind = mv.slice(4), word = ws[j] ?? '', m = word.match(/^([^\p{L}]*)(\p{L}+)(.*)$/u);
          mv = null;
          // only a word on its own is drawn (the Rabbit's, but not Bi-Coloured-Python-Rock-Snake)
          if (m && /^(?:[’']s)?[^\p{L}]*$/u.test(m[3]) && P.cal?.has(kind) && !sized.has(kind) && (art = calligram(m[2], kind))) { sized.add(kind); art = [m[1], art, m[3], m[2]]; }
        }
        if (art) {
          e.dataset.m = 'cal'; e.dataset.t = art[3]; e.textContent = '';
          const pic = document.createElement('span'); pic.className = 'kcalw'; pic.setAttribute('role', 'img'); pic.setAttribute('aria-label', art[3]); pic.innerHTML = art[1];
          e.append(art[0], pic, art[2]);
        } else if (mv && mv.startsWith('shape:')) {   // a silhouette is a strong picture: each kind once a page
          mv = mv.slice(6); if (sized.has(mv)) mv = null; else sized.add(mv);
        } else if (mv && /^(size|plain):/.test(mv)) {
          // size words move for the younger bands only; one that just describes (the little door) moves once a page
          const said = mv.startsWith('plain:'); mv = K.band !== '8-12' ? mv.slice(mv.indexOf(':') + 1) : null;
          if (mv && said) { if (sized.has(mv)) mv = null; else sized.add(mv); }
        }
        const wt = (st + (wo[j] ?? wo[wo.length - 1] ?? 0)) / 100;
        if (mv) {   // letters in their own boxes, so each letter can move
          const word = ws[j] ?? '', chars = [...word], n = chars.length;
          // how long the voice takes over this word paces the effect, like a lyric video
          const next = j + 1 < wo.length ? (st + wo[j + 1]) / 100 : wt + 0.6;
          const dur = Math.min(1.6, Math.max(0.5, (next - wt) * 1.6 / K.rate));
          e.dataset.m = mv; e.dataset.t = word; e.textContent = '';
          e.style.setProperty('--dur', dur.toFixed(2) + 's');
          e.style.setProperty('--step', Math.min(0.07, dur * 0.5 / Math.max(1, n)).toFixed(3) + 's');
          e.style.setProperty('--n', n);
          chars.forEach((ch, k) => {
            const l = document.createElement('span'); l.className = 'kl'; l.textContent = ch;
            const u = n > 1 ? k / (n - 1) : 0.5;                 // 0 at the first letter, 1 at the last
            l.style.setProperty('--i', k); l.style.setProperty('--u', u.toFixed(3));
            l.style.setProperty('--arc', (4 * (u - 0.5) * (u - 0.5)).toFixed(3));   // 1 at the ends, 0 in the middle
            l.style.setProperty('--z', ((k * 37) % 7 - 3).toString());              // a fixed little irregularity per letter
            e.appendChild(l);
          });
        }
        s.appendChild(e); K.words.push(e); K.wt.push(wt);
      }
      if (u.b < t.split(' ').length) { const m = document.createElement('span'); m.className = 'kmore'; m.textContent = ' …'; s.appendChild(m); }
      block.appendChild(s);
    }
    main.querySelector('.ktext')?.remove();
    main.appendChild(text);
    if (dir) text.classList.add(dir > 0 ? 'in-r' : 'in-l');
    el().querySelector('[data-k="prev"]').disabled = k === 0;
    el().querySelector('[data-k="next"]').disabled = k === K.pages.length - 1;
    fit();
  }
  // The page never scrolls for the younger bands: the type shrinks until picture and words fit the screen.
  // Older readers' longer pages scroll inside the page area and follow the voice.
  function fit() {
    const main = el().querySelector('.kpage'), text = main?.querySelector('.ktext');
    if (!text) return;
    if (K.band === '8-12') return;
    let s = 1; text.style.setProperty('--fit', s);
    const over = () => main.scrollHeight > main.clientHeight + 1 || text.scrollWidth > text.clientWidth + 1;
    while (s > 0.45 && over()) { s -= 0.05; text.style.setProperty('--fit', s.toFixed(2)); }
  }
  // run a word's effect from the start
  function fire(e) { if (e?.dataset.m) { e.classList.remove('go'); void e.offsetWidth; e.classList.add('go'); } }

  function loop() { tick(); K.raf = au.paused || !K.book ? 0 : requestAnimationFrame(loop); }
  function tick(force) {
    if (!K.book) return;
    const t = chain.time;
    if (chain.hop(t)) return;
    const k = pageAt(t);
    if (!au.paused && t >= K.storyEnd && !K.finished) { chain.pause(); ended(); return; }
    if (k !== K.page || force) { const turn = k !== K.page; renderPage(k, K.page < 0 || force ? 0 : k - K.page); if (turn) el().querySelector('.kpage').scrollTop = 0; }
    let p = K.ptr;
    while (p < K.words.length && K.wt[p] <= t + 0.05) p++;
    while (p > 0 && K.wt[p - 1] > t + 0.05) p--;
    // every word the voice has just reached plays its effect, also when two fall in the same frame
    if (!au.paused && p - K.ptr <= 4) for (let x = K.ptr; x < p; x++) fire(K.words[x]);
    for (let x = K.ptr; x < p; x++) K.words[x].classList.add('r');
    for (let x = p; x < K.ptr; x++) K.words[x].classList.remove('r');
    K.ptr = p;
    const n = t >= K.pages[K.page].start ? K.words[p - 1] || null : null;
    if (n !== K.now) {
      K.now?.classList.remove('now');
      if (n) n.classList.add('now');
      K.now = n;
      el().querySelectorAll('.ks.cur').forEach(s => s.classList.remove('cur'));
      n?.parentElement.classList.add('cur');
      if (n && K.band === '8-12') {   // keep the word being read in view
        const m = el().querySelector('.kpage'), r = n.getBoundingClientRect(), R = m.getBoundingClientRect();
        if (r.bottom > R.bottom - 24 || r.top < R.top + 8) m.scrollTo({ top: m.scrollTop + r.top - R.top - R.height * 0.3, behavior: 'smooth' });
      }
    }
    if (K.band === '8-12') {   // chapter progress
      const chs = (K.book.chapters || []).map(c => K.book.cues[c.c][0] / 100);
      let a = 0, b = chain.total; for (const s of chs) { if (s <= t) a = s; else { b = s; break; } }
      el().querySelector('.kprog i').style.width = Math.min(100, (t - a) / Math.max(1, b - a) * 100).toFixed(1) + '%';
    } else el().querySelector('.kprog i').style.width = (t / Math.max(1, chain.total) * 100).toFixed(1) + '%';
  }
  function setPlay(on) { el().classList.toggle('paused', !on); const b = el().querySelector('.kplay'); if (b) { b.textContent = on ? '❚❚' : '▶'; b.setAttribute('aria-label', on ? 'Pause' : 'Play'); } }
  function goPage(k, play) {
    k = Math.max(0, Math.min(K.pages.length - 1, k)); clearTimeout(K.sayT);
    chain.seek(K.pages[k].start + 0.01, play ?? !au.paused);
    if (play) chain.play();
    tick(true);
  }
  // say one word: play from its start to the next word's start, then stop
  function sayWord(e) {
    const i = K.words.indexOf(e); if (i < 0) return;
    const t0 = K.wt[i], t1 = i + 1 < K.wt.length ? K.wt[i + 1] : t0 + 0.8;
    clearTimeout(K.sayT);
    chain.seek(t0, true); chain.play();
    e.classList.remove('said'); void e.offsetWidth; e.classList.add('said'); fire(e);
    K.sayT = setTimeout(() => chain.pause(), Math.max(350, Math.min(3000, (t1 - t0) * 1000 / K.rate + 120)));
  }
  function ended() {
    if (!K.book || K.finished) return;
    K.finished = true;
    store.set('kstar:' + K.book.id, 1); store.del('kpos:' + K.book.id);
    const c = document.createElement('div'); c.className = 'kdone';
    c.innerHTML = `<div class="kburst" aria-hidden="true">${'★'.repeat(12).split('').map((s, n) => `<i style="--a:${n * 30}deg">${s}</i>`).join('')}</div>
      <p class="kbig">★</p><p>You finished<br><b>${esc(K.book.title)}</b></p><a class="kplay wide" href="#/kids">More stories</a>`;
    el().appendChild(c);
  }

  /* ---------- taps and holds ---------- */
  function onClick(e) {
    const a = e.target.closest('[data-k]');
    if (a) {
      const k = a.dataset.k;
      if (k === 'play') au.paused ? chain.play() : chain.pause();
      else if (k === 'prev') goPage(K.page - 1);
      else if (k === 'next') goPage(K.page + 1);
      else if (k === 'again') goPage(K.page, true);
      else if (k === 'dark') { store.set('kdark', isDark() ? '0' : '1'); applyK(); }
      else if (k === 'options') sheet(true);
      else if (k === 'optclose') sheet(false);
      else if (k === 'fs') { const i = Math.max(0, Math.min(KFS.length - 1, KFS.indexOf(+opt('fs')) + +a.dataset.v)); store.set('kopt:fs', KFS[i]); applyK(); }
      else if (k === 'opt') {
        const o = a.parentElement.dataset.o;
        store.set(o === 'dark' ? 'kdark' : 'kopt:' + o, a.dataset.v); applyK();
      }
      return;
    }
    if (!K.book) return;
    const w = e.target.closest('.kw');
    if (w) { sayWord(w); return; }
    if (e.target.closest('.kpic')) goPage(K.page, true);     // tap the picture: hear the page
  }
  let holdT = 0, holdEl = null;
  function onHoldStart(e) {
    const h = e.target.closest('[data-hold]'); if (!h) return;
    e.preventDefault(); holdEl = h; h.classList.add('holding');
    holdT = setTimeout(() => { h.classList.remove('holding'); store.del('kids'); location.hash = '#/'; }, 3000);
  }
  function onHoldEnd() { clearTimeout(holdT); holdEl?.classList.remove('holding'); holdEl = null; }

  // tick is exposed for the video recorder (video/make.js), which drives the reader frame by frame
  return { show, hide, ended, bandOf, loadList, moveOf, effectAt, calligram, drawn: Object.keys(CAL), loadFonts, fonts: FAMILIES.map(f => f.split(':')[0]), tick, get active() { return !!K.book; }, _K: K };
})();
