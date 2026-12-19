import { BrowserRouter, Route, Routes } from "react-router-dom";
import { ClaimProvider } from "./state/claim";
import { EvaluationProvider } from "./state/evaluation";
import { LangProvider } from "./state/lang";
import { Confirm } from "./screens/Confirm";
import { ReplyReader } from "./screens/ReplyReader";
import { ReasonRequest } from "./screens/ReasonRequest";
import { Claim } from "./screens/Claim";
import { Counter } from "./screens/Counter";
import { DayReplay, DaysList } from "./screens/Days";
import { Followup } from "./screens/Followup";
import { HowItDecides } from "./screens/HowItDecides";
import { Result } from "./screens/Result";
import { NotFound } from "./screens/NotFound";
import { Privacy } from "./screens/Privacy";
import { Paste } from "./screens/Paste";
import { Start } from "./screens/Start";
import { Shell } from "./ui/Shell";

export function App() {
  return (
    <LangProvider>
      <ClaimProvider>
        <EvaluationProvider>
        <BrowserRouter>
          <Routes>
            <Route element={<Shell />}>
              <Route path="/" element={<Start />} />
              <Route path="/paste" element={<Paste />} />
              <Route path="/check" element={<Confirm />} />
              <Route path="/result" element={<Result />} />
              <Route path="/card" element={<Counter />} />
              <Route path="/claim" element={<Claim />} />
              <Route path="/reason" element={<ReasonRequest />} />
              <Route path="/reply" element={<ReplyReader />} />
              <Route path="/follow-up" element={<Followup />} />
              <Route path="/how" element={<HowItDecides />} />
              <Route path="/privacy" element={<Privacy />} />
              <Route path="/days" element={<DaysList />} />
              <Route path="/days/:id" element={<DayReplay />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
        </BrowserRouter>
        </EvaluationProvider>
      </ClaimProvider>
    </LangProvider>
  );
}
