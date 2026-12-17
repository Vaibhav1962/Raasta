import { useId } from "react";

interface Option<V extends string> {
  value: V;
  label: string;
}

interface Props<V extends string> {
  labelId: string;
  value: V | "";
  options: Option<V>[];
  onChange: (v: V) => void;
}

/** Native radio buttons dressed as a row of buttons, so the keyboard works as expected. */
export function Choice<V extends string>({ labelId, value, options, onChange }: Props<V>) {
  const name = useId();
  return (
    <div className="choice" role="radiogroup" aria-labelledby={labelId}>
      {options.map((o) => (
        <label className="choice__opt" key={o.value}>
          <input className="choice__input" type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
          <span className="choice__face">{o.label}</span>
        </label>
      ))}
    </div>
  );
}
