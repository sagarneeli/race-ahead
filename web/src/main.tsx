import "@fontsource-variable/saira/wdth.css";
import { createRoot } from "react-dom/client";
import { followLinks } from "./app";
import "./theme.css";
import { App } from "./ui/App";
import "./ui/style.css";

followLinks();
createRoot(document.getElementById("root")!).render(<App />);
