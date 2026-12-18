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
 * cells never move. A screen reader gets the row as one sentence, and the tiles are hidden from it.
 */
export function FlightRow({ row, status, note, picked, carry }: RowProps) {
  const { s } = useLang();
  const word = s.board.status[status].toLocaleUpperCase("en");
  return (
    <div className={`frow${picked ? " frow--picked" : ""}`} style={carry ? { viewTransitionName: "flight-row" } : undefined}>
      <span className="visually-hidden">{[rowText(row, status, s), note].filter(Boolean).join(", ")}</span>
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

interface BoardProps {
  rows: BoardRow[];
  /** The status each row shows now, by row id. */
  statuses: Record<string, StatusKey>;
  notes?: Record<string, string>;
  pickedId?: string | null;
  carryId?: string | null;
}

/** The hero's departures board: Night, Sodium text, one row per flight. */
export function DepartureBoard({ rows, statuses, notes = {}, pickedId, carryId }: BoardProps) {
  const { s } = useLang();
  return (
    <div className="dboard">
      <p className="dboard__head" aria-hidden="true">
        <span>{s.start.boardHeading}</span>
        <span>{s.start.sampleTag}</span>
      </p>
      <ul className="dboard__rows" aria-label={s.start.boardHeading}>
        {rows.map((r) => (
          <li key={r.id}>
            <FlightRow row={r} status={statuses[r.id] ?? r.status} note={notes[r.id]} picked={pickedId === r.id} carry={carryId === r.id} />
          </li>
        ))}
      </ul>
    </div>
  );
}
