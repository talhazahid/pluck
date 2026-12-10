import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Icon } from "./icons";
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
} from "react";

export function Button({
  variant = "secondary",
  size = "md",
  loading = false,
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
}) {
  return (
    <button
      type="button"
      {...props}
      className={["pl-button", className].filter(Boolean).join(" ")}
      data-variant={variant}
      data-size={size}
      disabled={props.disabled || loading}
      aria-busy={loading || undefined}
    >
      {loading && <span className="pl-spinner" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function Input({
  label,
  error,
  id,
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  error?: string;
  id: string;
}) {
  return (
    <div className="pl-field">
      <label htmlFor={id}>{label}</label>
      <input
        {...props}
        className={["pl-input", className].filter(Boolean).join(" ")}
        id={id}
        aria-invalid={error ? true : props["aria-invalid"]}
        aria-describedby={
          [props["aria-describedby"], error && `${id}-error`]
            .filter(Boolean)
            .join(" ") || undefined
        }
      />
      {error && (
        <span id={`${id}-error`} className="pl-error">
          {error}
        </span>
      )}
    </div>
  );
}

export function Dialog({
  trigger,
  title,
  description,
  children,
}: {
  trigger: ReactNode;
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <DialogPrimitive.Root>
      <DialogPrimitive.Trigger asChild>{trigger}</DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="pl-overlay" />
        <DialogPrimitive.Content className="pl-dialog">
          <DialogPrimitive.Title>{title}</DialogPrimitive.Title>
          <DialogPrimitive.Description>
            {description}
          </DialogPrimitive.Description>
          {children}
          <DialogPrimitive.Close asChild>
            <Button
              className="pl-dialog-close"
              variant="ghost"
              size="sm"
              aria-label="Close"
            >
              <Icon name="close" />
            </Button>
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
