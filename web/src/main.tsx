import "@fontsource-variable/saira/wdth.css";
import { createRoot } from "react-dom/client";
import "./theme.css";
import { App } from "./ui/App";
import "./ui/style.css";

createRoot(document.getElementById("root")!).render(<App />);
