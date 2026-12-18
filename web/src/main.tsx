import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/martel/400.css";
import "@fontsource/martel/800.css";
import "@fontsource/martel/900.css";
import "@fontsource/mukta/400.css";
import "@fontsource/mukta/600.css";
import "@fontsource/mukta/700.css";
import "./tokens.css";
import "./base.css";
import "./ui/ui.css";
import "./ui/board.css";
import "./ui/departures.css";
import "./ui/rows.css";
import "./ui/pass.css";
import "./ui/result.css";
import "./screens/start.css";
import "./screens/confirm.css";
import "./screens/reply.css";
import "./screens/card.css";
import "./screens/claim.css";
import "./screens/days.css";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
