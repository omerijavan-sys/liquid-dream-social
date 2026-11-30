/** Watches for things shared to Primegram and opens New Post with them. */
import { useEffect, useRef } from "react";
import { Capacitor } from "@capacitor/core";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { hasShare, holdShare } from "./inbox";
import { captionFromQuery, sharedCaption } from "./links";
import { ShareInbox, shareInboxAvailable } from "./native";

const ShareReceiver = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, loading } = useAuth();
  const go = useRef(navigate);
  go.current = navigate;

  // A signed-out visitor is sent to the welcome screen, so keep the words from the link for afterwards.
  useEffect(() => {
    if (loading || user || location.pathname !== "/create") return;
    const text = captionFromQuery(location.search);
    if (text) holdShare({ text, file: null });
  }, [loading, user, location.pathname, location.search]);

  useEffect(() => {
    if (user && location.pathname === "/" && hasShare()) go.current("/create");
  }, [user, location.pathname]);

  useEffect(() => {
    if (!shareInboxAvailable()) return;
    const pull = async () => {
      try {
        const got = await ShareInbox.take();
        if (got.problem) toast.error(got.problem);
        const text = sharedCaption(got);
        let file: File | null = null;
        if (got.path) {
          const blob = await (await fetch(Capacitor.convertFileSrc(got.path))).blob();
          file = new File([blob], got.name || "shared", { type: got.mime || blob.type });
        }
        if (!file && !text) return;
        holdShare({ text, file });
        go.current("/create", { state: { shared: Date.now() } });
      } catch {
        toast.error("Couldn't open what was shared. Try adding it from New Post.");
      }
    };
    window.addEventListener("primegramShare", pull);
    void pull();
    return () => window.removeEventListener("primegramShare", pull);
  }, []);

  return null;
};

export default ShareReceiver;
