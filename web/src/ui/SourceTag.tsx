import type { Source } from "../lib/form";
import { useLang } from "../state/lang";

/** "from message" in sodium tint, "you entered" in fog tint. */
export function SourceTag({ source }: { source: Source }) {
  const { s } = useLang();
  return <span className={`tag tag--${source}`}>{s.confirm.tags[source]}</span>;
}
