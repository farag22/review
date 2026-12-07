import { Capacitor } from "@capacitor/core";
import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.jsx";
import AuthBridge from "./screens/auth/AuthBridge.jsx";
import { AuthProvider } from "./context/AuthContext.jsx";
import "./index.css";

// APK: load the live site so updates arrive without reinstalling.
// If the live site can't be reached (offline), the copy bundled inside the APK runs instead.
const REMOTE_URL = "https://review-sandy-tau.vercel.app";
async function bootRemoteOrLocal() {
  const variant = import.meta.env.VITE_APP_VARIANT || "";
  try {
    const bundled = Capacitor.isNativePlatform() && variant && window.location.hostname === "localhost";
    const forceLocal = new URLSearchParams(window.location.search).get("local") === "1";
    if (bundled && !forceLocal) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 4000);
      await fetch(`${REMOTE_URL}/index.html?_=${Date.now()}`, { mode: "no-cors", cache: "no-store", signal: ctl.signal });
      clearTimeout(timer);
      window.location.replace(`${REMOTE_URL}/?app=${variant}`);
      return;
    }
  } catch {
    /* offline or blocked: run the bundled app */
  }
  renderApp();
}

function renderApp() {
if (window.location.pathname.startsWith("/auth-bridge")) {
  // صفحة التسليم لوحدها، من غير AuthProvider، عشان ما يمسحش الجلسة
  ReactDOM.createRoot(document.getElementById("root")).render(<AuthBridge />);
  return;
}
ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
);
}

bootRemoteOrLocal();
