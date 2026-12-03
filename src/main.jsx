import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import App from "./App.jsx";
import "./index.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>
);

// offline caching; new versions install themselves in the background
registerSW({ immediate: true });

// ask the browser not to clear this app's saved data when the phone is low on space
navigator.storage?.persist?.().catch(() => {});
