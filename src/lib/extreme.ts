export const BOOSTS = [
  { id: "starter", name: "Starter Boost", price: 30, views: 300, perk: "pushed into feeds" },
  { id: "explore", name: "Explore Top", price: 100, views: 1500, perk: "top of Explore" },
  { id: "trending", name: "Trending Boost", price: 300, views: 5000, perk: "Trending banner" },
] as const;

/** Tips are paid by M-Pesa or card and settle straight to the creator. Minimum 50 KES: creator 45, Primegram 5. */
export const TIP_MIN = 50;
export const TIP_AMOUNTS = [50, 100, 200, 500, 1000, 5000] as const;
export const TIP_FEE = 0.1;
export const tipFee = (amount: number) => Math.round(amount * TIP_FEE * 100) / 100;
export const tipNet = (amount: number) => Math.round((amount - tipFee(amount)) * 100) / 100;
/** Creator subscriptions: Primegram keeps 15%. */
export const SUBSCRIPTION_FEE = 0.15;

export const BOUNTY_PER_FOLLOW = 10;
export const BOUNTY_FEE = 0.1;
export const CRUSH_REVEAL_PRICE = 30;

export const SOUNDS = [
  { title: "Kisumu Nights", artist: "Gengetone Riddim", uses: 12840 },
  { title: "Lakeside Bounce", artist: "Ochungulo Beats", uses: 9310 },
  { title: "Matatu Vibe", artist: "Sheng Wave", uses: 7650 },
  { title: "Dala Drill", artist: "Kondele Kings", uses: 5420 },
  { title: "Campus Shake", artist: "Maseno Mixers", uses: 3980 },
];
