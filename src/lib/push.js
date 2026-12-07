import { getAppVariant } from "./variant";
import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { supabase } from "./supabase";

let listenersReady = false;

export async function registerPush(userId) {
  try {
    if (!userId || !Capacitor.isNativePlatform()) return;
    const variant = getAppVariant();
    const role = variant === "captain" ? "captain" : variant === "admin" ? "admin" : "rider";

    if (!listenersReady) {
      listenersReady = true;
      await PushNotifications.addListener("registration", async (t) => {
        await supabase.rpc("claim_device_token", { p_token: t.value, p_platform: "android", p_role: role });
      });
      await PushNotifications.addListener("registrationError", () => {});
      await PushNotifications.addListener("pushNotificationActionPerformed", () => {
        // Opening the app from a notification lands on the live ride state automatically.
      });
    }

    try {
      await PushNotifications.createChannel({
        id: "rides",
        name: "الرحلات",
        description: "طلبات الرحلات وتحديثات الحالة",
        importance: 5,
        sound: "default",
        vibration: true,
      });
    } catch (_e) {}

    let perm = await PushNotifications.checkPermissions();
    if (perm.receive === "prompt" || perm.receive === "prompt-with-rationale") {
      perm = await PushNotifications.requestPermissions();
    }
    if (perm.receive !== "granted") return;
    await PushNotifications.register();
  } catch (_err) {
    // push is best-effort; never break the app
  }
}
