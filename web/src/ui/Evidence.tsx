import { useEffect, useState } from "react";
import { fill } from "../lib/format";
import { fetchWeather, fmtIstUtc, WEATHER_SOURCE, type WeatherResult } from "../lib/weather";
import { useLang } from "../state/lang";

interface Props {
  /** The departure airport's ICAO code, when the data has one. */
  icao: string | undefined;
  /** Scheduled departure, local time "YYYY-MM-DDTHH:mm". */
  dep: string;
}

/**
 * The airport weather report as labelled facts. Nothing here is read by the rules engine or the letters:
 * this section takes an airport and a time, and no outcome, so it cannot change an amount.
 */
export function WeatherEvidence({ icao, dep }: Props) {
  const { s, lang } = useLang();
  const w = s.evidence.weather;
  const [result, setResult] = useState<WeatherResult | "loading">("loading");

  useEffect(() => {
    let live = true;
    setResult("loading");
    void fetchWeather({ icao, dep }).then((r) => live && setResult(r));
    return () => {
      live = false;
    };
  }, [icao, dep]);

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
    </dl>
  );
}
