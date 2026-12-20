/**
 * Netlify twin of api/assetlinks.ts: /.well-known/assetlinks.json lets Android open primegramx.co.ke links straight
 * in the app. Fingerprints come from ANDROID_CERT_SHA256 (comma separated). With none set this returns an empty list,
 * so links keep opening in the browser.
 */
export default function handler(): Response {
  const prints = (Netlify.env.get("ANDROID_CERT_SHA256") || "").split(",").map(s => s.trim().toUpperCase()).filter(s => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(s));
  const body = prints.length
    ? [{ relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: "com.primegram.app", sha256_cert_fingerprints: prints } }]
    : [];
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" } });
}
