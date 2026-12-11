/** Prime Coins: the wallet currency. 1 coin = 50 KES. Bought coins are spent inside Primegram and can't be withdrawn. */
export const COIN_KES = 50;
/** Coin packs offered when topping up. */
export const COIN_PACKS = [1, 5, 10, 20, 50, 100] as const;

export const toCoins = (kes: number) => Math.round((Number(kes) / COIN_KES) * 100) / 100;
export const coinsToKes = (coins: number) => Math.round(coins) * COIN_KES;
/** "12 coins", "1 coin", "0.2 coins" (old balances that aren't whole coins). */
export const formatCoins = (kes: number) => {
  const c = toCoins(kes);
  return `${c.toLocaleString("en-KE", { maximumFractionDigits: 2 })} coin${c === 1 ? "" : "s"}`;
};
