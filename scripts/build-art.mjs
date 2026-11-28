// Builds src/art.ts: keyword → Twemoji SVG (only the ones we use get bundled).
// Twemoji graphics © Twitter/X and contributors, CC-BY 4.0.
import fs from 'node:fs'
const KEYWORDS = [
  // [regex source, emoji] — first match wins, so specific phrases go first
  ['personal space|bubble', '🫧'], ['rosa parks', '🚌'], ['trick shot|billiard|pool\\b', '🎱'], ['secondhand|thrift', '🛍️'],
  ['without art', '🖼️'],
  ['french toast|toast\\b|bread|loaf', '🍞'], ['pancake', '🥞'], ['waffle', '🧇'], ['cupcake', '🧁'], ['cheesecake|cake', '🎂'],
  ['pie\\b|pies\\b', '🥧'], ['gingerbread|cookie|biscotti|oreo', '🍪'], ['donut|doughnut', '🍩'], ['croissant', '🥐'],
  ['bagel', '🥯'], ['pretzel', '🥨'], ['ice cream|sundae|parfait|frozen yogurt|sherbet', '🍨'], ['pudding|mousse|custard|flan', '🍮'],
  ['chocolate|fudge|cocoa|brownie', '🍫'], ['candy|lollipop|gumdrop|caramel|licorice', '🍬'], ['popcorn', '🍿'], ['honey', '🍯'],
  ['espresso|coffee|latte|cappuccino', '☕'], ['tea\\b', '🍵'], ['milk', '🥛'], ['wine|champagne', '🍷'], ['beer|ale\\b|brew', '🍺'],
  ['martini|cocktail|bloody mary|vodka|gin\\b', '🍸'], ['margarita|tequila|pina colada|daiquiri|mojito|punch', '🍹'], ['whiskey|bourbon|scotch|rum\\b', '🥃'],
  ['pizza', '🍕'], ['taco|burrito|nacho|quesadilla', '🌮'], ['hamburger|burger|cheeseburger', '🍔'], ['french fr|fries', '🍟'], ['hot dog', '🌭'],
  ['sandwich|sub\\b|blt', '🥪'], ['spaghetti|pasta|noodle|lasagna|macaroni|ravioli', '🍝'], ['soup|chili|stew|chowder', '🍲'], ['sushi', '🍣'],
  ['cheese', '🧀'], ['bacon', '🥓'], ['egg', '🥚'], ['steak|jerky|beef|brisket', '🥩'], ['chicken|wing', '🍗'], ['turkey|thanksgiving|stuffing', '🦃'],
  ['sardine|fish|tuna|salmon|cod\\b|trout', '🐟'], ['shrimp|prawn', '🦐'], ['lobster|crab', '🦞'], ['apple', '🍎'], ['banana', '🍌'],
  ['cherry|cherries|cranberr', '🍒'], ['strawberr', '🍓'], ['lemon|lemonade', '🍋'], ['peach', '🍑'], ['pineapple', '🍍'], ['watermelon', '🍉'],
  ['grape|raisin', '🍇'], ['blueberr', '🫐'], ['avocado|guacamole', '🥑'], ['corn|maize', '🌽'], ['carrot', '🥕'], ['potato', '🥔'],
  ['peanut|cashew|almond|pecan|walnut|pistachio|nut\\b|nuts\\b', '🥜'], ['mason jar|jar\\b|relish|pickle|jam\\b|jelly', '🫙'],
  ['greeting|card\\b|letter|mail|postcard|stamp', '💌'], ['secondhand|thrift|shopping|shop\\b|black friday|cyber|small business|buy', '🛍️'],
  ['giving|donat|charity|volunteer', '🎁'], ['book|read|library|author|poetry|novel', '📚'], ['jukebox|music|song|sing|radio', '🎵'],
  ['guitar', '🎸'], ['piano', '🎹'], ['drum', '🥁'], ['dance', '💃'], ['art\\b|paint|draw|crayon|color', '🎨'], ['photo|camera|selfie', '📷'],
  ['movie|film|cinema', '🎬'], ['game|board game|dice', '🎲'], ['puzzle|jigsaw', '🧩'], ['kite', '🪁'], ['balloon', '🎈'],
  ['computer|security|cyber|tech|internet|password|programmer', '💻'], ['phone|telephone|call', '📱'], ['robot', '🤖'], ['science|chemist', '🔬'],
  ['space|astronaut|rocket', '🚀'], ['star\\b|stars\\b', '⭐'], ['moon', '🌙'], ['sun\\b|sunshine|summer', '☀️'], ['snow|winter|mitten|sled', '⛄'],
  ['rain|umbrella', '☂️'], ['flower|rose|tulip|daisy', '🌸'], ['tree|arbor|forest', '🌳'], ['garden|plant|seed', '🌱'], ['beach|ocean|sea\\b|surf', '🏖️'],
  ['dog|puppy|canine', '🐶'], ['cat\\b|cats\\b|kitten|feline', '🐱'], ['horse|pony', '🐴'], ['bird|parrot', '🐦'], ['bear|teddy', '🧸'],
  ['bee\\b|bees\\b', '🐝'], ['pig\\b|pigs\\b', '🐷'], ['cow\\b|cows\\b|dairy', '🐮'], ['rabbit|bunny', '🐰'], ['frog|toad', '🐸'],
  ['penguin', '🐧'], ['owl', '🦉'], ['elephant', '🐘'], ['monkey|ape', '🐵'], ['lion', '🦁'], ['shark', '🦈'], ['butterfl', '🦋'],
  ['sock', '🧦'], ['hat\\b|hats\\b', '🎩'], ['shoe|sneaker|boot', '👟'], ['sweater|scarf|knit', '🧣'], ['glasses|bifocal|eye', '👓'],
  ['floss|tooth|teeth|dental|dentist', '🪥'], ['smile|happy|joy', '😊'], ['hug', '🤗'], ['laugh|joke|humor|comedy|absurd|silly', '😂'],
  ['sleep|nap|pajama|bed\\b', '😴'], ['love|heart|valentine|kiss', '❤️'], ['friend|buddy|neighbor|community|listening|welcome', '🤝'],
  ['mom|mother|dad|father|parent|child|kid|family|grand', '👪'], ['teacher|educat|school|student', '🍎'], ['nurse|doctor|health|wellness|stay home', '🩺'],
  ['car\\b|cars\\b|drive|road trip', '🚗'], ['train|railroad', '🚂'], ['plane|aviation|pilot|fly\\b', '✈️'], ['boat|sail|ship', '⛵'],
  ['bike|bicycle|cycling', '🚲'], ['football', '🏈'], ['baseball', '⚾'], ['basketball', '🏀'], ['soccer', '⚽'], ['golf', '⛳'], ['bowling', '🎳'],
  ['fish(ing)?\\b|angler', '🎣'], ['camp|tent|hike|outdoor', '🏕️'], ['personal space|bubble', '🫧'], ['mississippi|state\\b|states\\b|america|usa', '🗺️'],
  ['flag|veteran|military|soldier|navy|army|marine', '🎖️'], ['christmas', '🎄'], ['new year', '🎆'], ['birthday|celebrat|party', '🎉'],
  ['hangover', '🥴'], ['alan\\b|name\\b', '👋'],
]
const CATEGORY = {
  'Food & Drink': '🍽️', 'Pop Culture & Lifestyle': '🎉', 'Community': '🤝', 'Health & Wellness': '💪', 'History & Military': '🎖️',
  'Business': '💼', 'Animals': '🐾', 'Science & Tech': '💡', 'States & Destinations': '🗺️', 'General': '🎈', 'Fashion': '👗',
  'Writing & Media': '✍️', 'Education': '🍎', 'Sports': '🏅', 'Awareness': '🎗️', 'Arts': '🎨', 'Music & Arts': '🎵',
  'Environment': '🌍', 'Home & Garden': '🏡',
}
const DEFAULT = '🎊'
const DECOR = ['🎉']
const dir = 'node_modules/@twemoji/svg'
const file = (e) => {
  const cps = [...e].map((c) => c.codePointAt(0).toString(16))
  for (const name of [cps.join('-'), cps.filter((c) => c !== 'fe0f').join('-')]) {
    if (fs.existsSync(`${dir}/${name}.svg`)) return fs.readFileSync(`${dir}/${name}.svg`, 'utf8')
  }
  throw new Error(`no twemoji svg for ${e} (${cps})`)
}
const all = new Set([...KEYWORDS.map((k) => k[1]), ...Object.values(CATEGORY), DEFAULT, ...DECOR])
const svgs = {}
for (const e of all) svgs[e] = file(e)
const out = `// Generated by scripts/build-art.mjs. Do not edit by hand.
// Graphics: Twemoji, (c) Twitter/X and contributors, licensed CC-BY 4.0 (https://creativecommons.org/licenses/by/4.0/).
export const KEYWORDS: [RegExp, string][] = ${JSON.stringify(KEYWORDS)}.map(([r, e]) => [new RegExp(r, 'i'), e])
export const CATEGORY: Record<string, string> = ${JSON.stringify(CATEGORY)}
export const DEFAULT_ART = ${JSON.stringify(DEFAULT)}
export const SVGS: Record<string, string> = ${JSON.stringify(svgs)}
`
fs.writeFileSync('src/art.ts', out)
console.log('emoji bundled:', all.size, 'bytes:', out.length)
