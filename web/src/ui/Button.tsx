import type { ButtonHTMLAttributes } from "react";

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "accent";
}

/** Ink fill, cream text, a pill, full width. "accent" is the orange one for the step that moves the claim on. Says exactly what happens. */
export function Button({ variant = "primary", className = "", ...rest }: Props) {
  return <button className={`btn btn--${variant} ${className}`.trim()} {...rest} />;
}
