// Lantern Tide — the fish of the bay, the three fishing spots, and the tackle shop.
// Every name, colour and price here is original to this game.

export const RARITY = [
  { name: 'Common',    color: '#b8c7d9', stars: 1 },
  { name: 'Uncommon',  color: '#7fd08c', stars: 2 },
  { name: 'Rare',      color: '#5fb6e8', stars: 3 },
  { name: 'Epic',      color: '#c792ea', stars: 4 },
  { name: 'Legendary', color: '#ffc857', stars: 5 },
];

// depth: 0 = just under the surface, 1 = down by the weeds. spots: indices into SPOTS.
// fight: how hard it pulls (0..1). weight in kg, value in coins per kg.
export const SPECIES = [
  { id:'sardine',  name:'Silver Sardine',    rarity:0, depth:.18, spots:[0,1,2], fight:.12, minKg:.08, maxKg:.4,  coinsPerKg:26,  body:'#c9d6e2', belly:'#eef4f9', fin:'#8fa9bd', pattern:'plain',  blurb:'A flash of tin in the shallows.' },
  { id:'perch',    name:'Ember Perch',       rarity:0, depth:.38, spots:[0,1],   fight:.25, minKg:.2,  maxKg:1.1, coinsPerKg:34,  body:'#e08a4c', belly:'#f7d9ae', fin:'#b85f2e', pattern:'bars',   blurb:'Warm as a coal, twice as feisty.' },
  { id:'mullet',   name:'Mudskip Mullet',    rarity:0, depth:.55, spots:[1,2],   fight:.3,  minKg:.3,  maxKg:1.6, coinsPerKg:30,  body:'#9aa77e', belly:'#dde3c8', fin:'#6f7d55', pattern:'plain',  blurb:'It kisses the mud and calls it home.' },
  { id:'bream',    name:'Honey Bream',       rarity:1, depth:.45, spots:[0,2],   fight:.38, minKg:.4,  maxKg:2.2, coinsPerKg:48,  body:'#e3b959', belly:'#f9ecc4', fin:'#c08f2e', pattern:'spots',  blurb:'Sweet-tempered, until the hook.' },
  { id:'catfish',  name:'Whisker Catfish',   rarity:1, depth:.85, spots:[1],     fight:.55, minKg:.8,  maxKg:4.5, coinsPerKg:44,  body:'#5d6b7a', belly:'#c3ccd4', fin:'#3e4954', pattern:'whiskers',blurb:'An old soul with a moustache.' },
  { id:'koi',      name:'Paper Koi',         rarity:2, depth:.3,  spots:[0],     fight:.45, minKg:.5,  maxKg:2.8, coinsPerKg:95,  body:'#f4f0e6', belly:'#ffffff', fin:'#e2703a', pattern:'patches',blurb:'Painted by a careful hand.' },
  { id:'pike',     name:'Reed Pike',         rarity:2, depth:.6,  spots:[1,2],   fight:.68, minKg:1.0, maxKg:5.5, coinsPerKg:78,  body:'#5f8f5a', belly:'#d9e8c9', fin:'#3d6339', pattern:'spots',  blurb:'A green arrow among the reeds.' },
  { id:'lantern',  name:'Lanternfish',       rarity:2, depth:.92, spots:[2],     fight:.5,  minKg:.3,  maxKg:1.4, coinsPerKg:130, body:'#3a4a7a', belly:'#8fa3d9', fin:'#2a3560', pattern:'glow',   blurb:'It carries its own small moon.' },
  { id:'sturgeon', name:'Stone Sturgeon',    rarity:3, depth:.95, spots:[1,2],   fight:.85, minKg:3.0, maxKg:11,  coinsPerKg:110, body:'#7a7f8c', belly:'#d5d8de', fin:'#565b66', pattern:'armor',  blurb:'Older than the dock, heavier than pride.' },
  { id:'opah',     name:'Sunset Opah',       rarity:3, depth:.5,  spots:[2],     fight:.72, minKg:1.6, maxKg:6.5, coinsPerKg:150, body:'#e2703a', belly:'#f7c873', fin:'#b84a24', pattern:'spots',  blurb:'The whole evening, in one fish.' },
  { id:'serpent',  name:'Glass Eel',         rarity:3, depth:.75, spots:[0,1],   fight:.62, minKg:.6,  maxKg:3.2, coinsPerKg:165, body:'#bfe3dd', belly:'#eefaf6', fin:'#7fb8ad', pattern:'eel',    blurb:'You see the bay through it.' },
  { id:'king',     name:'The Lantern King',  rarity:4, depth:.65, spots:[2],     fight:.95, minKg:5.0, maxKg:14,  coinsPerKg:260, body:'#f2b134', belly:'#ffe9b0', fin:'#c97b1e', pattern:'crown',  blurb:'One per bay. One per lifetime.' },
];

export const SPOTS = [
  { name:'Dawn Dock',     tag:'Calm water, friendly fish',   unlock:0,   skyShift:0,
    hill:'#2e5d6e', hillFar:'#4a7d8c', waterTop:'#2f8fae', waterDeep:'#0d3d5c', dock:'#7a5230' },
  { name:'Mangrove Bend', tag:'Deep roots, heavy shadows',   unlock:250, skyShift:-.12,
    hill:'#274d3d', hillFar:'#3f6b52', waterTop:'#2a7d7a', waterDeep:'#0a3542', dock:'#5f4126' },
  { name:'Lantern Pier',  tag:'Where the King is rumoured',  unlock:600, skyShift:.18,
    hill:'#3d3560', hillFar:'#5a4f7d', waterTop:'#3a6ea8', waterDeep:'#101f4a', dock:'#6b4630' },
];

// Shop stock. Each item can be bought once per tier; effects stack into the tackle stats.
export const SHOP = [
  { id:'rod2',  name:'Bamboo Rod',      price:120, desc:'+30% reel speed, steadier tension' },
  { id:'rod3',  name:'Carbon Lantern Rod', price:420, desc:'+70% reel speed, wide safe tension' },
  { id:'bait2', name:'Honeyed Bait',    price:90,  desc:'Fish bite sooner, fewer fake nibbles' },
  { id:'bait3', name:'Moonmoth Lure',   price:340, desc:'Rare fish notice you far more often' },
  { id:'line2', name:'Braided Line',    price:160, desc:'Line survives much longer at max tension' },
  { id:'net',   name:'Lucky Landing Net', price:260, desc:'+25% coins from every catch' },
];

export function speciesById(id) { return SPECIES.find(s => s.id === id); }

/** Roll a fish for a spot. luck (0..1) from bait; depthBias from where the bobber landed. */
export function rollFish(spotIndex, luck, rand) {
  const pool = SPECIES.filter(s => s.spots.includes(spotIndex));
  const weighted = pool.map(s => {
    const base = [100, 55, 26, 10, 2.2][s.rarity];
    const luckBoost = 1 + luck * s.rarity * 0.9;
    return { s, w: base * luckBoost };
  });
  let total = weighted.reduce((a, b) => a + b.w, 0);
  let r = rand() * total;
  for (const { s, w } of weighted) { r -= w; if (r <= 0) return s; }
  return weighted[weighted.length - 1].s;
}

/** A caught fish's weight: skewed small, with the occasional whopper. */
export function rollWeight(species, rand) {
  const t = Math.pow(rand(), 1.6);
  return species.minKg + t * (species.maxKg - species.minKg);
}

export function fishValue(species, kg, netBonus) {
  const rarityBonus = 1 + species.rarity * 0.35;
  return Math.max(2, Math.round(kg * species.coinsPerKg * rarityBonus * netBonus));
}
