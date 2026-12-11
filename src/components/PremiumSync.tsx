import { useEffect } from "react";
import { usePremium } from "@/lib/premium";
import { setPremiumHdAllowed } from "@/lib/mediaCompress";

/** Keeps app-wide premium switches (HD uploads) in step with the signed-in member's plan. */
const PremiumSync = () => {
  const { level } = usePremium();
  useEffect(() => { setPremiumHdAllowed(level >= 2); }, [level]);
  return null;
};
export default PremiumSync;
