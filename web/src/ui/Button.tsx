import type { ButtonHTMLAttributes } from "react";

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary";
}

/** Night fill, Paper text, 10 px radius, full width. Says exactly what happens. */
export function Button({ variant = "primary", className = "", ...rest }: Props) {
  return <button className={`btn btn--${variant} ${className}`.trim()} {...rest} />;
}
