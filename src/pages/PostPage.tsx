import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import MediaViewer, { type ViewerPost } from "@/components/MediaViewer";
import { useAuth } from "@/contexts/AuthContext";

/**
 * /post/:id: the public address of a post. Anyone can open it without an account (the server adds the link-preview
 * tags for WhatsApp, Facebook and X, see api/share.ts). If the post can't be shown to this visitor they get a friendly
 * page with a way into Primegram instead of an error.
 */
const PostPage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [post, setPost] = useState<ViewerPost | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing">("loading");

  useEffect(() => {
    if (!id) { setState("missing"); return; }
    let cancelled = false;
    void (async () => {
      const { data } = await supabase.from("posts").select("id, user_id, media_url, media_type, caption, likes_count, views_count").eq("id", id).maybeSingle();
      if (cancelled) return;
      if (!data) { setState("missing"); return; }
      const { data: prof } = await supabase.from("profiles").select("username").eq("user_id", data.user_id).maybeSingle();
      if (cancelled) return;
      setPost({ ...data, author: (prof as { username?: string | null } | null)?.username ?? null });
      setState("ready");
    })();
    return () => { cancelled = true; };
  }, [id]);

  const close = () => navigate("/", { replace: true });

  if (state === "ready" && post) return <MediaViewer post={post} onClose={close} />;
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background p-6 text-center text-foreground">
      <img src="/primegram-logo.png" alt="Primegram X" className="h-16 w-16 rounded-2xl" />
      <h1 className="text-xl font-semibold">{state === "loading" ? "Loading post…" : "Watch this on Primegram X"}</h1>
      {state === "missing" && (
        <>
          <p className="max-w-xs text-sm text-muted-foreground">{user ? "This post isn't available any more." : "Join Primegram X to watch this post, follow creators and share to your WhatsApp Status."}</p>
          <Link to={user ? "/" : "/welcome"} className="depth-press rounded-xl bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground">{user ? "Go to your feed" : "Join or sign in"}</Link>
        </>
      )}
    </main>
  );
};

export default PostPage;
