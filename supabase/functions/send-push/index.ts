// send-push: receives ride events from the DB trigger and sends FCM v1 pushes.
// Secrets: FCM_SERVICE_ACCOUNT (service account JSON), PUSH_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
import { createClient } from "npm:@supabase/supabase-js@2";

const PUSH_SECRET = Deno.env.get("PUSH_SECRET")!;
const SA = JSON.parse(Deno.env.get("FCM_SERVICE_ACCOUNT")!);
const PROJECT_ID = SA.project_id;

const b64url = (buf: ArrayBuffer | Uint8Array | string) => {
  const bytes = typeof buf === "string" ? new TextEncoder().encode(buf) : new Uint8Array(buf as ArrayBuffer);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

async function getAccessToken(): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(JSON.stringify({
    iss: SA.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }));
  const pem = SA.private_key.replace(/-----[^-]+-----|\s/g, "");
  const key = await crypto.subtle.importKey(
    "pkcs8",
    Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${header}.${claims}`));
  const jwt = `${header}.${claims}.${b64url(sig)}`;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${jwt}`,
  });
  const json = await res.json();
  if (!json.access_token) throw new Error("token exchange failed: " + JSON.stringify(json).slice(0, 200));
  return json.access_token;
}

async function sendFcm(accessToken: string, token: string, title: string, body: string, data: Record<string, string>) {
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${PROJECT_ID}/messages:send`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({
      message: {
        token,
        notification: { title, body },
        data,
        android: { priority: "HIGH", notification: { channel_id: "rides", sound: "default" } },
        webpush: { notification: { icon: "/icons/icon-192.png" } },
      },
    }),
  });
  return res.status;
}

const STATUS_TEXT: Record<string, string> = {
  accepted: "الكابتن قبل رحلتك وهو في الطريق",
  arriving: "الكابتن يقترب من نقطة الالتقاء",
  arrived: "الكابتن وصل لنقطة الالتقاء",
  in_progress: "رحلتك بدأت",
  completed: "تم إنهاء الرحلة",
  cancelled: "تم إلغاء الرحلة",
};

Deno.serve(async (req) => {
  try {
    if (req.headers.get("x-push-secret") !== PUSH_SECRET) {
      return new Response("forbidden", { status: 403 });
    }
    const { type, ride_id, status, driver_id } = await req.json();
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: ride } = await supabase.from("rides").select("id, rider_id, driver_id, ride_type, pickup_address, fare").eq("id", ride_id).single();
    if (!ride) return new Response("no ride", { status: 404 });

    let tokens: string[] = [];
    let title = "Sahil Drive";
    let body = "";
    if (type === "ride_requested") {
      // Nearest-first dispatch: push only the captain whose turn it is.
      if (!driver_id) return new Response("no target captain", { status: 200 });
      const { data: drivers } = await supabase.from("drivers").select("user_id").eq("id", driver_id).eq("is_online", true);
      const ids = (drivers || []).map((d) => d.user_id).filter(Boolean);
      if (ids.length === 0) return new Response("no captains", { status: 200 });
      const { data: rows } = await supabase.from("device_tokens").select("token").in("user_id", ids);
      tokens = (rows || []).map((r) => r.token);
      title = "طلب رحلة جديد";
      body = `${ride.pickup_address || "نقطة انطلاق قريبة"} · ${ride.fare ? Math.round(ride.fare) + " ج.م" : ""}`;
    } else {
      const { data: rows } = await supabase.from("device_tokens").select("token").eq("user_id", ride.rider_id);
      tokens = (rows || []).map((r) => r.token);
      title = "تحديث الرحلة";
      body = STATUS_TEXT[status] || `حالة الرحلة: ${status}`;
    }
    // Trip started: also tell the captain (a rider can start the trip from their side)
    let captainTokens: string[] = [];
    if (type !== "ride_requested" && status === "in_progress" && ride.driver_id) {
      const { data: drv } = await supabase.from("drivers").select("user_id").eq("id", ride.driver_id).maybeSingle();
      const uid = drv?.user_id || ride.driver_id;
      const { data: crows } = await supabase.from("device_tokens").select("token").eq("user_id", uid);
      captainTokens = (crows || []).map((r) => r.token);
    }
    if (tokens.length === 0 && captainTokens.length === 0) return new Response("no tokens", { status: 200 });

    const accessToken = await getAccessToken();
    const results: Record<string, number> = {};
    for (const t of tokens) {
      const code = await sendFcm(accessToken, t, title, body, { ride_id: String(ride_id), status: String(status || "") });
      results[code] = (results[code] || 0) + 1;
    }
    for (const t of captainTokens) {
      const code = await sendFcm(accessToken, t, "بدأت الرحلة", "الراكب بدأ الرحلة، انطلق نحو الوجهة", { ride_id: String(ride_id), status: "in_progress" });
      results[code] = (results[code] || 0) + 1;
    }
    return new Response(JSON.stringify({ sent: tokens.length + captainTokens.length, results }), { status: 200 });
  } catch (err) {
    return new Response("error: " + String(err).slice(0, 300), { status: 500 });
  }
});
