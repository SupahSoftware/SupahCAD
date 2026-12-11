// Shared Material style widgets.
import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { formatAngle, formatLength, parseAngle, parseLength, type Angle, type Length } from "../core/units";
import { settings, type MenuEntry } from "../app/store";
import { Icon, type IconName } from "./icons";

export function Button(props: {
  variant?: "filled" | "tonal" | "outlined" | "text";
  icon?: IconName;
  danger?: boolean;
  small?: boolean;
  disabled?: boolean;
  title?: string;
  onClick?: () => void;
  children?: ComponentChildren;
}) {
  const cls = ["btn", props.variant ?? "text", props.danger ? "danger" : "", props.small ? "small" : ""].join(" ");
  return (
    <button class={cls} disabled={props.disabled} title={props.title} onClick={props.onClick}>
      {props.icon && <Icon name={props.icon} />}
      {props.children}
    </button>
  );
}

export function IconButton(props: {
  icon: IconName;
  title: string;
  selected?: boolean;
  filled?: boolean;
  small?: boolean;
  disabled?: boolean;
  onClick?: (e: MouseEvent) => void;
}) {
  const cls = ["icon-btn", props.selected ? "selected" : "", props.filled ? "filled" : "", props.small ? "small" : ""].join(" ");
  return (
    <button class={cls} title={props.title} aria-label={props.title} disabled={props.disabled} onClick={props.onClick}>
      <Icon name={props.icon} />
    </button>
  );
}

/** A text field that understands units ("1", "2.5 mm", "1 1/2 in", "3 ft 2 in"). */
export function LengthField(props: { label: string; value: Length; onChange: (v: Length) => void; autoFocus?: boolean; positive?: boolean }) {
  const decimals = settings.value.precision;
  const shown = formatLength(props.value, decimals);
  return (
    <ParsedField
      label={props.label}
      shown={shown}
      autoFocus={props.autoFocus}
      parse={(t) => {
        const r = parseLength(t, settings.value.defaultUnit);
        if (r.ok && props.positive !== false && !(r.value.value > 0)) return { ok: false, error: "Must be more than zero" };
        return r;
      }}
      onChange={props.onChange}
    />
  );
}

export function AngleField(props: { label: string; value: Angle; onChange: (v: Angle) => void }) {
  return (
    <ParsedField
      label={props.label}
      shown={formatAngle(props.value, Math.min(2, settings.value.precision))}
      parse={(t) => parseAngle(t)}
      onChange={props.onChange}
    />
  );
}

function ParsedField<T>(props: {
  label: string;
  shown: string;
  autoFocus?: boolean;
  parse: (t: string) => { ok: true; value: T } | { ok: false; error: string };
  onChange: (v: T) => void;
}) {
  const [text, setText] = useState(props.shown);
  const [error, setError] = useState<string | null>(null);
  const focused = useRef(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focused.current) setText(props.shown);
  }, [props.shown]);
  useEffect(() => {
    if (props.autoFocus) ref.current?.select();
  }, []);
  const commit = (t: string) => {
    const r = props.parse(t);
    if (r.ok) {
      setError(null);
      props.onChange(r.value);
    } else {
      setError(r.error);
    }
  };
  return (
    <div class={`field ${error ? "error" : ""}`}>
      <label>{props.label}</label>
      <input
        ref={ref}
        value={text}
        spellcheck={false}
        onFocus={() => (focused.current = true)}
        onInput={(e) => {
          const t = (e.target as HTMLInputElement).value;
          setText(t);
          // Live preview as soon as the text makes sense.
          const r = props.parse(t);
          if (r.ok) {
            setError(null);
            props.onChange(r.value);
          }
        }}
        onBlur={() => {
          focused.current = false;
          commit(text);
          setText(props.shown);
        }}
        onKeyDown={(e) => {
          // Enter applies the value and then bubbles so a dialog can confirm.
          if (e.key === "Enter") commit(text);
          else e.stopPropagation();
        }}
      />
      <div class="support">{error ?? ""}</div>
    </div>
  );
}

export function NumberField(props: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div class="field">
      <label>{props.label}</label>
      <input
        type="number"
        min={props.min}
        max={props.max}
        value={props.value}
        onInput={(e) => {
          const n = Math.round(Number((e.target as HTMLInputElement).value));
          if (Number.isFinite(n) && n >= props.min && n <= props.max) props.onChange(n);
        }}
        onKeyDown={(e) => e.stopPropagation()}
      />
    </div>
  );
}

export function Segmented<T extends string>(props: { value: T; options: { value: T; label: string; icon?: IconName }[]; onChange: (v: T) => void }) {
  return (
    <div class="segmented" role="radiogroup">
      {props.options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={o.value === props.value}
          class={o.value === props.value ? "on" : ""}
          onClick={() => props.onChange(o.value)}
        >
          {o.value === props.value && <Icon name="check" width={16} height={16} />}
          {o.icon && o.value !== props.value && <Icon name={o.icon} width={16} height={16} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch(props: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div class="switch-row">
      <span>{props.label}</span>
      <button class={`switch ${props.on ? "on" : ""}`} role="switch" aria-checked={props.on} aria-label={props.label} onClick={() => props.onChange(!props.on)} />
    </div>
  );
}

export function Dialog(props: { title: string; onClose: () => void; children: ComponentChildren; actions?: ComponentChildren; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        props.onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [props.onClose]);
  return (
    <div class="scrim" onPointerDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div class="dialog" role="dialog" aria-label={props.title} style={props.wide ? { width: 720 } : undefined}>
        <div class="dialog-title">{props.title}</div>
        <div class="dialog-body">{props.children}</div>
        {props.actions && <div class="dialog-actions">{props.actions}</div>}
      </div>
    </div>
  );
}

/** A floating menu that stays on screen and closes on outside click. */
export function Menu(props: { x: number; y: number; items: MenuEntry[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: props.x, y: props.y });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({
      x: Math.min(props.x, window.innerWidth - r.width - 8),
      y: Math.min(props.y, window.innerHeight - r.height - 8),
    });
  }, [props.x, props.y]);
  useEffect(() => {
    const close = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) props.onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    const t = setTimeout(() => window.addEventListener("pointerdown", close, true));
    window.addEventListener("keydown", key);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("keydown", key);
    };
  }, []);
  return (
    <div class="menu" ref={ref} style={{ left: pos.x, top: pos.y }} role="menu" onContextMenu={(e) => e.preventDefault()}>
      {props.items.map((it, i) =>
        it.divider ? (
          <div key={i} class="menu-divider" />
        ) : (
          <div
            key={i}
            role="menuitem"
            class={`menu-item ${it.disabled ? "disabled" : ""} ${it.danger ? "danger" : ""}`}
            onClick={() => {
              props.onClose();
              it.run?.();
            }}
          >
            {it.icon ? <Icon name={it.icon as IconName} /> : <span class="spacer-icon" />}
            <span class="label">{it.label}</span>
            {it.shortcut && <span class="shortcut">{it.shortcut}</span>}
          </div>
        ),
      )}
    </div>
  );
}
