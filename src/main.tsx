import React from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import App from "./App";
import MenubarApp from "./MenubarApp";
import "./index.css";

// The tray popover and the full window share one bundle; pick by window label.
const Root = getCurrentWindow().label === "tray" ? MenubarApp : App;

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
