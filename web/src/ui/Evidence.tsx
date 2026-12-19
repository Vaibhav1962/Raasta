import { useEffect, useState } from "react";
import { fill } from "../lib/format";
import { sectorText, snapshot, type SnapshotCheck } from "../lib/cancelled";
import { fmtDate } from "../lib/format";
import { fetchWeather, fmtIstUtc, WEATHER_SOURCE, weatherLookupAvailable, type WeatherResult } from "../lib/weather";
import { useLang } from "../state/lang";

interface Props {
  /** The departure airport's ICAO code, when the data has one. */
  icao: string | undefined;
  /** Scheduled departure, local time "YYYY-MM-DDTHH:mm". */
  dep: string;
  /** Whether this build can look the weather up. Defaults to the build's own answer (false on the hosted site). */
  available?: boolean;
}

/**
 * The airport weather report as labelled facts. Nothing here is read by the rules engine or the letters:
 * this section takes an airport and a time, and no outcome, so it cannot change an amount.
 */
export function WeatherEvidence({ icao, dep, available = weatherLookupAvailable() }: Props) {
  const { s, lang } = useLang();
  const w = s.evidence.weather;
  const [result, setResult] = useState<WeatherResult | "loading">("loading");

  useEffect(() => {
    // The hosted build has no /api/metar: it does not call it, so no visitor ever sees a failed lookup.
    if (!available) return;
    let live = true;
    setResult("loading");
    void fetchWeather({ icao, dep }).then((r) => live && setResult(r));
    return () => {
      live = false;
    };
  }, [icao, dep, available]);

  if (!available) return <p className="small evidence__hosted">{w.hosted}</p>;
  if (result === "loading") return <p className="small">{w.loading}</p>;
  if (!result.ok) return <p className="small">{w[result.why === "no_airport" ? "noAirport" : result.why === "too_old" ? "tooOld" : result.why === "no_report" ? "noReport" : "unavailable"]}</p>;

  const e = result.evidence;
  const issued = fmtIstUtc(e.observedAt, lang);
  const fetched = fmtIstUtc(e.fetchedAt, lang);
  const vis = e.visibility;
  const visText =
    vis.kind === "cavok" ? w.cavok : vis.kind === "metres" ? fill(vis.metres === 9999 ? w.tenKm : w.metres, { n: vis.metres.toLocaleString("en-IN") }) : w.notRead;

  return (
    <dl className="evidence__facts">
      <div>
        <dt>{w.airport}</dt>
        <dd>{`${e.station} (${e.icao})`}</dd>
      </div>
      <div>
        <dt>{w.report}</dt>
        <dd className="evidence__raw" lang="en">
          {e.raw}
        </dd>
      </div>
      <div>
        <dt>{w.issued}</dt>
        <dd>{`${issued.ist} (${issued.utc})`}</dd>
      </div>
      <div>
        <dt>{w.visibility}</dt>
        <dd>{visText}</dd>
      </div>
      <div>
        <dt>{w.present}</dt>
        <dd lang="en">{e.weather.length ? e.weather.join(", ") : w.presentNone}</dd>
      </div>
      <div>
        <dt>{e.basis === "latest" ? w.basisLatest : w.basisDeparture}</dt>
      </div>
      <div>
        <dt>{w.source}</dt>
        <dd>
          <a href={WEATHER_SOURCE.url(e.icao)} target="_blank" rel="noopener noreferrer">
            {WEATHER_SOURCE.name}
          </a>
        </dd>
      </div>
      <div>
        <dt>{w.fetched}</dt>
        <dd>{`${fetched.ist}`}</dd>
      </div>
      <div>
        <dt>{w.credit}</dt>
      </div>
    </dl>
  );
}

const dayYear = (iso: string, lang: "en" | "hi") => `${fmtDate(`${iso}T00:00`, lang)} ${iso.slice(0, 4)}`;

/**
 * Is the flight in the snapshot of IndiGo's published list? Shown only when the flight is on the list's own date
 * (the screen asks `listCheckApplies` first); on any other date the list says nothing, so nothing is shown. Labelled
 * facts only: the snapshot's date, how many rows it has, when it was copied, and a link to the live list. It takes
 * no outcome, so it cannot change an amount.
 */
export function CancelledEvidence({ check, route }: { check: Extract<SnapshotCheck, { kind: "listed" | "not_in_snapshot" }>; route: string }) {
  const { s, lang } = useLang();
  const c = s.evidence.cancelled;
  const listDate = dayYear(snapshot.list_date, lang);
  const answer =
    check.kind === "listed"
      ? fill(c.listed, { flight: check.row.flight, sector: sectorText(check.row), date: listDate })
      : fill(c.notListed, { n: check.rows, listDate });
  return (
    <dl className="evidence__facts">
      <div>
        <dt>{c.snapshotNote}</dt>
      </div>
      <div>
        <dt>{c.status}</dt>
        <dd>{answer}</dd>
        {check.kind === "listed" && check.routeAgrees === false && <dd>{fill(c.sectorDiffers, { sector: sectorText(check.row), route })}</dd>}
      </div>
      <div>
        <dt>{c.listDate}</dt>
        <dd>{listDate}</dd>
      </div>
      <div>
        <dt>{c.rows}</dt>
        <dd>{snapshot.flights.length}</dd>
      </div>
      <div>
        <dt>{c.copied}</dt>
        <dd>{snapshot.fetched_at ? fmtIstUtc(snapshot.fetched_at, lang).ist : fill(c.copiedNoLater, { time: fmtIstUtc(snapshot.copied_no_later_than, lang).ist })}</dd>
      </div>
      <div>
        <dt>{c.source}</dt>
        <dd>
          <a href={snapshot.source.url} target="_blank" rel="noopener noreferrer">
            {c.live}
          </a>
        </dd>
      </div>
    </dl>
  );
}
