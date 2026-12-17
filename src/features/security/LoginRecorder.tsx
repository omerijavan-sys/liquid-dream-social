import { useEffect } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { recordLoginIfDue } from "./mfa";

/** Quietly records this device in the account's sign-in history (and sends a "new sign-in" alert for unfamiliar devices). */
const LoginRecorder = () => {
  const { user } = useAuth();
  const id = user?.id;
  useEffect(() => { if (id) void recordLoginIfDue().catch(() => undefined); }, [id]);
  return null;
};

export default LoginRecorder;
