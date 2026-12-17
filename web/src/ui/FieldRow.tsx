import type { ReactNode } from "react";
import type { Source } from "../lib/form";
import { SourceTag } from "./SourceTag";

interface Props {
  label: string;
  /** id of the input, for a plain label. Choice rows pass labelId instead. */
  htmlFor?: string;
  labelId?: string;
  tag?: Source;
  /** A hint shown when the field must be filled in. */
  needs?: string;
  /** A hint that is always shown. */
  note?: string;
  /** Something is wrong with the value. */
  error?: string;
  stack?: boolean;
  children: ReactNode;
}

/** Label left in Haze, value right in 600 weight, a hairline between rows, source tag after the value. */
export function FieldRow({ label, htmlFor, labelId, tag, needs, note, error, stack, children }: Props) {
  return (
    <div className={`row${stack ? " row--stack" : ""}`}>
      <div className="row__line">
        {htmlFor ? (
          <label className="row__label" htmlFor={htmlFor}>
            {label}
          </label>
        ) : (
          <span className="row__label" id={labelId}>
            {label}
          </span>
        )}
        <div className="row__value">
          {children}
          {tag && <SourceTag source={tag} />}
        </div>
      </div>
      {error ? <p className="row__error">{error}</p> : needs ? <p className="row__needs">{needs}</p> : note ? <p className="row__note">{note}</p> : null}
    </div>
  );
}
