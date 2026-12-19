import { rowText, type BoardRow, type StatusKey } from "../lib/departures";
import { useLang } from "../state/lang";
import { Flap } from "./Flap";

interface RowProps {
  row: Pick<BoardRow, "flight" | "from" | "to" | "time">;
  status: StatusKey;
  /** A short line under the row, in plain text, e.g. "Nothing owed". */
  note?: string;
  picked?: boolean;
  /** Names this row for the view transition that carries it to the next screen. */
  carry?: boolean;
}

/**
 * One line of a departures board: flight, route, time, status. The status flips when it changes; the other
 * cells never move. The row is one image with an aria-label that reads it as a sentence, and the tiles are hidden from it.
 */
export function FlightRow({ row, status, note, picked, carry }: RowProps) {
  const { s } = useLang();
  const word = s.board.status[status].toLocaleUpperCase("en");
  return (
    <div role="img" aria-label={[rowText(row, status, s), note].filter(Boolean).join(", ")} className={`frow${picked ? " frow--picked" : ""}`} style={carry ? { viewTransitionName: "flight-row" } : undefined}>
      <span className="frow__cells" aria-hidden="true">
        <Flap className="frow__flight" text={row.flight} />
        {row.from && row.to && <Flap className="frow__route" text={`${row.from} ${row.to}`} />}
        <Flap className="frow__time" text={row.time} />
        <Flap className="frow__status" text={word} />
      </span>
      {note && (
        <span className="frow__note" aria-hidden="true">
          {note}
        </span>
      )}
    </div>
  );
}
