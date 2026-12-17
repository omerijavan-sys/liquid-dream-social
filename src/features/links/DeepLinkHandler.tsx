import { useEffect } from "react";
import { Capacitor } from "@capacitor/core";
import { App as CapApp } from "@capacitor/app";
import { useNavigate } from "react-router-dom";
import { deepLinkTarget } from "./deepLinks";

/** Android: a tapped primegramx.co.ke link opens inside the app at the right screen. */
const DeepLinkHandler = () => {
  const navigate = useNavigate();
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const handle = CapApp.addListener("appUrlOpen", ({ url }) => {
      const target = deepLinkTarget(url);
      if (target) navigate(target);
    });
    return () => { void handle.then(h => h.remove()); };
  }, [navigate]);
  return null;
};

export default DeepLinkHandler;
