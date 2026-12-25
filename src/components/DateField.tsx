import { useEffect, useId, useRef, useState, type MouseEvent } from "react";
import { CalendarDays, Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import { isoToTyped, maskTypedDate, maskTypedTime, parseTypedDate, parseTypedTime, typedDateError } from "@/lib/typedDate";

type PickerInput = HTMLInputElement & { showPicker?: () => void };

/** Opens the browser's own picker with a mouse; on touch screens the tap on the hidden input opens it by itself. */
const openPickerWithMouse = (e: MouseEvent<HTMLInputElement>) => {
  if (typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches) return;
  try { (e.currentTarget as PickerInput).showPicker?.(); } catch { /* the browser opens it its own way */ }
};

const inRange = (iso: string | null, min?: string, max?: string) => !!iso && (!min || iso >= min) && (!max || iso <= max);

type DateFieldProps = {
  /** "YYYY-MM-DD", or "" when nothing usable is typed. */
  value: string;
  onChange: (iso: string) => void;
  min?: string;
  max?: string;
  required?: boolean;
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
  /** Classes for the text box, so it matches the form around it. */
  className?: string;
};

/**
 * A date box people can type into (DD/MM/YYYY) or fill from the calendar button beside it.
 * Impossible or out-of-range dates show a plain message under the box and are not passed on.
 */
export const DateField = ({ value, onChange, min, max, required, disabled, id, className, ...rest }: DateFieldProps) => {
  const [text, setText] = useState(() => isoToTyped(value));
  const [touched, setTouched] = useState(false);
  const boxRef = useRef<HTMLInputElement>(null);
  const errId = useId();

  // Follow changes made from outside (a reset, or the calendar) without wiping what is being typed.
  useEffect(() => {
    const { iso } = parseTypedDate(text);
    const current = inRange(iso, min, max) ? iso! : "";
    if (value !== current) { setText(isoToTyped(value)); setTouched(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const error = typedDateError(text, { min, max, final: touched });
  useEffect(() => { boxRef.current?.setCustomValidity(error ?? ""); }, [error]);

  const typed = (raw: string) => {
    const next = maskTypedDate(raw, text);
    setText(next);
    const { iso } = parseTypedDate(next);
    const ok = inRange(iso, min, max) ? iso! : "";
    if (ok !== value) onChange(ok);
  };

  return (
    <div>
      <div className="relative">
        <input
          ref={boxRef}
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder="DD/MM/YYYY"
          maxLength={10}
          value={text}
          disabled={disabled}
          required={required}
          aria-label={rest["aria-label"]}
          aria-invalid={!!error}
          aria-describedby={error ? errId : undefined}
          onChange={(e) => typed(e.target.value)}
          onBlur={() => setTouched(true)}
          className={cn("w-full", className, "pr-12")}
        />
        <span className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-xl text-muted-foreground hover:bg-secondary/60 hover:text-foreground">
          <CalendarDays className="h-4 w-4" aria-hidden />
          <input
            type="date"
            tabIndex={-1}
            disabled={disabled}
            value={value}
            min={min}
            max={max}
            aria-label="Pick from calendar"
            title="Pick from calendar"
            onClick={openPickerWithMouse}
            onChange={(e) => { setText(isoToTyped(e.target.value)); setTouched(false); onChange(e.target.value); }}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0 [color-scheme:light_dark]"
          />
        </span>
      </div>
      {error && <p id={errId} role="alert" className="mt-1 text-[11px] text-destructive">{error}</p>}
    </div>
  );
};

type TimeFieldProps = { value: string; onChange: (hhmm: string) => void; disabled?: boolean; "aria-label"?: string; className?: string };

/** A time box people can type into ("14:30" or "2:30 pm") or fill from the clock button beside it. */
export const TimeField = ({ value, onChange, disabled, className, ...rest }: TimeFieldProps) => {
  const [text, setText] = useState(value);
  const [touched, setTouched] = useState(false);
  const errId = useId();

  useEffect(() => {
    if (value !== (parseTypedTime(text) ?? "")) { setText(value); setTouched(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const error = touched && text.trim() && !parseTypedTime(text) ? "Type the time as HH:MM, for example 14:30 or 2:30 pm" : null;

  const typed = (raw: string) => {
    const next = maskTypedTime(raw, text);
    setText(next);
    const t = parseTypedTime(next) ?? "";
    if (t !== value) onChange(t);
  };

  return (
    <div>
      <div className="relative">
        <input
          type="text"
          autoComplete="off"
          placeholder="HH:MM"
          maxLength={8}
          value={text}
          disabled={disabled}
          aria-label={rest["aria-label"]}
          aria-invalid={!!error}
          aria-describedby={error ? errId : undefined}
          onChange={(e) => typed(e.target.value)}
          onBlur={() => { setTouched(true); const t = parseTypedTime(text); if (t) setText(t); }}
          className={cn("w-full", className, "pr-12")}
        />
        <span className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-xl text-muted-foreground hover:bg-secondary/60 hover:text-foreground">
          <Clock className="h-4 w-4" aria-hidden />
          <input
            type="time"
            tabIndex={-1}
            disabled={disabled}
            value={value}
            aria-label="Pick a time"
            title="Pick a time"
            onClick={openPickerWithMouse}
            onChange={(e) => { setText(e.target.value); setTouched(false); onChange(e.target.value); }}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0 [color-scheme:light_dark]"
          />
        </span>
      </div>
      {error && <p id={errId} role="alert" className="mt-1 text-[11px] text-destructive">{error}</p>}
    </div>
  );
};

type DateTimeFieldProps = {
  /** "YYYY-MM-DDTHH:MM" in local time (the datetime-local format), or "" until both parts are filled in. */
  value: string;
  onChange: (v: string) => void;
  /** Earliest and latest allowed, in the same format. */
  min?: string;
  max?: string;
  "aria-label"?: string;
  className?: string;
};

const fmt = (v: string) => new Date(v).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

/** A date box and a time box side by side, each typeable or pickable. */
export const DateTimeField = ({ value, onChange, min, max, className, ...rest }: DateTimeFieldProps) => {
  const [date, setDate] = useState(value.slice(0, 10));
  const [time, setTime] = useState(value.slice(11, 16));
  const label = rest["aria-label"] ?? "Date and time";

  useEffect(() => {
    const joined = date && time ? `${date}T${time}` : "";
    if (value !== joined) { setDate(value.slice(0, 10)); setTime(value.slice(11, 16)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const push = (d: string, t: string) => {
    const joined = d && t ? `${d}T${t}` : "";
    if (joined !== value) onChange(joined);
  };

  const joined = date && time ? `${date}T${time}` : "";
  const outside = joined && ((min && joined < min) || (max && joined > max));

  return (
    <div>
      <div className="flex gap-2">
        <div className="min-w-0 flex-[3]">
          <DateField value={date} min={min?.slice(0, 10)} max={max?.slice(0, 10)} onChange={(d) => { setDate(d); push(d, time); }} aria-label={`${label}, date`} className={className} />
        </div>
        <div className="min-w-0 flex-[2]">
          <TimeField value={time} onChange={(t) => { setTime(t); push(date, t); }} aria-label={`${label}, time`} className={className} />
        </div>
      </div>
      {outside && <p role="alert" className="mt-1 text-[11px] text-destructive">Pick a time between {min ? fmt(min) : "now"} and {max ? fmt(max) : "later"}</p>}
    </div>
  );
};

export default DateField;
