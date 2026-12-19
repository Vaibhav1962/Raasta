import { Link } from "react-router-dom";
import { useLang } from "../state/lang";
import { Board } from "../ui/Board";

/** Any address the router does not know. The same board as the rest of the app, saying so, and the way back. */
export function NotFound() {
  const { s } = useLang();
  return (
    <main className="sheet notfound">
      <Board lines={["404", s.pageTitle.notFound]} size="card" label={`404. ${s.pageTitle.notFound}`} />
      <h1>{s.notFound.title}</h1>
      <p>{s.notFound.body}</p>
      <p>
        <Link to="/" className="btn btn--primary">
          {s.notFound.home}
        </Link>
      </p>
    </main>
  );
}
