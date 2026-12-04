import { Mail, Phone } from "lucide-react";
import { cn } from "@/lib/utils";

/** Small "Email verified" / "Phone verified" trust chips. Shown only for what is actually verified. */
const VerificationBadges = ({ email, phone, className }: { email?: boolean | null; phone?: boolean | null; className?: string }) => {
  if (!email && !phone) return null;
  const chip = "inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 backdrop-blur";
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1 align-middle", className)}>
      {email && <span className={chip} title="Email verified"><Mail className="h-3 w-3" />Email</span>}
      {phone && <span className={chip} title="Phone verified"><Phone className="h-3 w-3" />Phone</span>}
    </span>
  );
};
export default VerificationBadges;
