import { supabase } from "@/integrations/supabase/client";
import { trackEvent } from "@/utils/telemetry";
import { rpc, table } from "../shared/ui";

export const CATEGORIES: [string, string][] = [
  ["creator", "Creator or influencer"], ["public_figure", "Public figure"], ["business", "Business or brand"], ["journalist", "Journalist or media"], ["other", "Something else"],
];
export const MAX_DOC_BYTES = 5 * 1024 * 1024;
export const DOC_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
export const MAX_LINKS = 5;
export const ID_TYPES: [string, string][] = [
  ["national_id", "National ID"], ["drivers_licence", "Driver's licence"], ["passport", "Passport"], ["other_id", "Other government ID"],
];
/** Cards have a back side worth checking; a passport's photo page is enough. */
export const needsBack = (docType: string) => docType === "national_id" || docType === "drivers_licence";

export type VerificationRequest = {
  id: string; user_id: string; category: string; full_name: string; document_path: string | null;
  doc_type: string | null; back_path: string | null; selfie_path: string | null; links: string[]; note: string | null;
  status: "pending" | "approved" | "rejected"; reason: string | null; created_at: string;
};

/** One link per line (or comma separated). */
export const parseLinks = (text: string): string[] =>
  text.split(/[\n,]+/).map(s => s.trim()).filter(Boolean);

export type FormInput = { category: string; fullName: string; links: string; note: string; docType: string; file: File | null; back: File | null; selfie: File | null };

/** The first problem with the form, or null when it can be sent. */
export const formError = (f: FormInput): string | null => {
  if (!CATEGORIES.some(([v]) => v === f.category)) return "Pick a category";
  const name = f.fullName.trim();
  if (name.length < 2 || name.length > 100) return "Enter your full name";
  if (!ID_TYPES.some(([v]) => v === f.docType)) return "Pick the kind of ID";
  if (!f.file) return "Add a photo or PDF of your ID";
  if (needsBack(f.docType) && !f.back) return "Add the back of your ID";
  if (!f.selfie) return "Add a photo of yourself holding the ID";
  if (!f.selfie.type.startsWith("image/")) return "Your photo must be a picture";
  for (const file of [f.file, needsBack(f.docType) ? f.back : null, f.selfie]) {
    if (!file) continue;
    if (!DOC_TYPES.includes(file.type)) return "Files must be JPG, PNG, WebP or PDF";
    if (file.size > MAX_DOC_BYTES) return "Each file must be under 5 MB";
  }
  const links = parseLinks(f.links);
  if (links.length > MAX_LINKS) return `Add up to ${MAX_LINKS} links`;
  if (links.some(l => !/^https:\/\/\S{4,190}$/.test(l))) return "Links must start with https://";
  if (f.note.length > 500) return "Keep the note under 500 characters";
  return null;
};

export const verificationError = (e: unknown): string => {
  const m = e instanceof Error ? e.message : (e as { message?: string } | null)?.message ?? "";
  return m && m.length < 160 ? m : "Something went wrong. Try again.";
};

export const uploadDocument = async (userId: string, file: File, part = "front"): Promise<string> => {
  const ext = file.type === "application/pdf" ? "pdf" : file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `${userId}/${Date.now()}-${part}.${ext}`;
  const { error } = await supabase.storage.from("verification-docs").upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw error;
  return path;
};

export const myBlock = async (): Promise<string | null> => {
  const { data, error } = await rpc<string | null>("my_verification_block");
  if (error) throw new Error(error.message);
  return data;
};

export const myRequests = async (): Promise<VerificationRequest[]> => {
  const { data, error } = await table("verification_requests").select("*").order("created_at", { ascending: false }).limit(5);
  if (error) throw new Error(error.message);
  return (data ?? []) as VerificationRequest[];
};

export const submitRequest = async (userId: string, f: FormInput): Promise<void> => {
  const bad = formError(f);
  if (bad) throw new Error(bad);
  const paths: string[] = [];
  try {
    const front = await uploadDocument(userId, f.file as File, "front"); paths.push(front);
    let back: string | null = null;
    if (needsBack(f.docType)) { back = await uploadDocument(userId, f.back as File, "back"); paths.push(back); }
    const selfie = await uploadDocument(userId, f.selfie as File, "selfie"); paths.push(selfie);
    const { error } = await rpc("submit_verification_request", {
      _category: f.category, _full_name: f.fullName.trim(), _document_path: front, _links: parseLinks(f.links), _note: f.note.trim() || null,
      _doc_type: f.docType, _back_path: back, _selfie_path: selfie,
    });
    if (error) throw new Error(error.message);
  } catch (e) {
    // The request didn't go through, so don't leave ID documents behind.
    if (paths.length) await supabase.storage.from("verification-docs").remove(paths).catch(() => undefined);
    throw e;
  }
  trackEvent("verify_request_sent");
};

/** Admin: decide a request, then delete the ID document the server handed back. */
export const reviewRequest = async (id: string, approve: boolean, reason: string, others: (string | null)[] = []): Promise<void> => {
  const { data, error } = await rpc<string | null>("review_verification", { _id: id, _approve: approve, _reason: reason || null });
  if (error) throw new Error(error.message);
  const files = [data, ...others].filter((p): p is string => !!p);
  if (files.length) await supabase.storage.from("verification-docs").remove(files).catch(() => undefined);
};
