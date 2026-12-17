import { BrowserRouter, Route, Routes } from "react-router-dom";
import { LangProvider } from "./state/lang";
import { Shell } from "./ui/Shell";
import { Start } from "./screens/Start";

export function App() {
  return (
    <LangProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Shell />}>
            <Route path="/" element={<Start />} />
            <Route path="*" element={<Start />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </LangProvider>
  );
}
