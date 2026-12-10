"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import * as ToastPrimitive from "@radix-ui/react-toast";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { Icon } from "@pluck/icons";
import { APP_NAME } from "@pluck/shared";
import {
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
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

export const ToastProvider = ToastPrimitive.Provider;

export function ToastViewport() {
  return (
    <ToastPrimitive.Viewport
      className="pl-toast-viewport"
      label="Notifications"
    />
  );
}

export function Toast({
  title,
  description,
  open,
  onOpenChange,
  tone = "neutral",
}: {
  title: string;
  description?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tone?: "neutral" | "success" | "warning" | "danger";
}) {
  return (
    <ToastPrimitive.Root
      className="pl-toast"
      data-tone={tone}
      open={open}
      onOpenChange={onOpenChange}
      duration={4000}
    >
      <div>
        <ToastPrimitive.Title>{title}</ToastPrimitive.Title>
        {description && (
          <ToastPrimitive.Description>{description}</ToastPrimitive.Description>
        )}
      </div>
      <ToastPrimitive.Close asChild>
        <Button variant="ghost" size="sm" aria-label="Dismiss notification">
          <Icon name="close" />
        </Button>
      </ToastPrimitive.Close>
    </ToastPrimitive.Root>
  );
}

export function Tooltip({
  children,
  label,
}: {
  children: ReactNode;
  label: string;
}) {
  return (
    <TooltipPrimitive.Provider delayDuration={500}>
      <TooltipPrimitive.Root>
        <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content sideOffset={4} className="pl-tooltip">
            {label}
            <TooltipPrimitive.Arrow className="pl-tooltip-arrow" />
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  );
}

export function AssetTile({
  name,
  meta,
  selected = false,
  favourite = false,
  onSelect,
  onFavourite,
  children,
  loading = false,
  format = "PNG 2x",
}: {
  name: string;
  meta: string;
  selected?: boolean;
  favourite?: boolean;
  onSelect?: () => void;
  onFavourite?: () => void;
  children?: ReactNode;
  loading?: boolean;
  format?: string;
}) {
  return (
    <article
      className="pl-tile"
      data-selected={selected}
      aria-busy={loading || undefined}
    >
      <button
        type="button"
        className="pl-tile-select"
        aria-label={name}
        aria-pressed={selected}
        disabled={loading || !onSelect}
        onClick={onSelect}
      >
        <span className="pl-tile-preview">
          {loading ? (
            <span className="pl-spinner" aria-label="Loading preview" />
          ) : (
            children
          )}
          <span className="pl-format">{format}</span>
        </span>
        <span className="pl-tile-name" title={name}>
          {name}
        </span>
        <span className="pl-tile-meta">{meta}</span>
      </button>
      {onFavourite && (
        <Button
          className="pl-tile-star"
          variant="ghost"
          size="sm"
          aria-label={`Favourite ${name}`}
          aria-pressed={favourite}
          onClick={onFavourite}
        >
          <Icon name="star" />
        </Button>
      )}
    </article>
  );
}

export function FoundationShell({
  surface,
}: {
  surface: "Desktop" | "Web" | "Figma plugin";
}) {
  const [theme, setTheme] = useState<"light" | "dark" | undefined>();
  function changeTheme() {
    const current =
      theme ??
      (window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light");
    const next = current === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    setTheme(next);
  }

  return (
    <div className="pl-shell">
      <header className="pl-shell-header">
        <span className="pl-brand">
          <span className="pl-brand-mark">
            <Icon name="layers" size={20} />
          </span>
          {APP_NAME}
        </span>
        <Button
          variant="ghost"
          onClick={changeTheme}
          aria-label="Toggle colour theme"
        >
          Theme
        </Button>
      </header>
      <main className="pl-shell-main">
        <div className="pl-shell-card">
          <span className="pl-brand-mark">
            <Icon name="folder" size={20} />
          </span>
          <h1>
            {surface === "Desktop"
              ? "Asset library"
              : surface === "Web"
                ? "Your workspace"
                : "Figma library"}
          </h1>
          <p>
            {surface === "Desktop"
              ? "Figma connection will appear here."
              : surface === "Web"
                ? "Account setup will appear here."
                : "The in-Figma library will appear here."}
          </p>
        </div>
      </main>
    </div>
  );
}
