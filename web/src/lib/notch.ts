// The notched edge of a pass stub, as an SVG path in unit coordinates for a clipPath with
// clipPathUnits="objectBoundingBox", so it fits a stub of any size.

/**
 * The notched edge of the stub, as SVG clip paths in unit coordinates: a row of small triangular bites along the
 * edge the stub is torn from. `top` is for the stub under the pass (a narrow screen), `left` for the stub beside it.
 */
export function notchPath(edge: "top" | "left", teeth: number, depth: number): string {
  const pts: string[] = [];
  for (let i = 0; i < teeth; i++) {
    const a = i / teeth;
    const m = (i + 0.5) / teeth;
    const b = (i + 1) / teeth;
    if (edge === "top") pts.push(i === 0 ? `M0,0` : `L${a},0`, `L${m},${depth}`, `L${b},0`);
    else pts.push(i === 0 ? `M0,0` : `L0,${a}`, `L${depth},${m}`, `L0,${b}`);
  }
  return edge === "top" ? `${pts.join(" ")} L1,0 L1,1 L0,1 Z` : `${pts.join(" ")} L0,1 L1,1 L1,0 Z`;
}
