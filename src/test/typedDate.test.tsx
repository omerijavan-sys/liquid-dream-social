import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { maskTypedDate, maskTypedTime, parseTypedDate, parseTypedTime, typedDateError, isoToTyped, todayIso } from "@/lib/typedDate";
import { DateField, DateTimeField } from "@/components/DateField";

const typeOneByOne = (s: string) => { let out = ""; for (const ch of s) out = maskTypedDate(out + ch, out); return out; };

describe("typed dates", () => {
  it("adds the slashes as digits are typed", () => {
    expect(typeOneByOne("14052000")).toBe("14/05/2000");
    expect(typeOneByOne("1/5/2000")).toBe("1/5/2000");
    expect(typeOneByOne("14-05-2000")).toBe("14/05/2000");
    expect(maskTypedDate("14052000999")).toBe("14/05/2000");
  });
  it("lets people delete without the slash coming back", () => {
    expect(maskTypedDate("14", "14/")).toBe("14");
    expect(maskTypedDate("14/0", "14/05")).toBe("14/0");
  });
  it("keeps a pasted year-first date", () => {
    expect(maskTypedDate("2000-05-14")).toBe("2000-05-14");
    expect(parseTypedDate("2000-05-14").iso).toBe("2000-05-14");
  });
  it("reads day-first dates and refuses days that don't exist", () => {
    expect(parseTypedDate("14/05/2000")).toEqual({ iso: "2000-05-14", complete: true });
    expect(parseTypedDate("1/5/2000").iso).toBe("2000-05-01");
    expect(parseTypedDate("31/02/2000")).toEqual({ iso: null, complete: true });
    expect(parseTypedDate("29/02/2001").iso).toBeNull();
    expect(parseTypedDate("29/02/2004").iso).toBe("2004-02-29");
    expect(parseTypedDate("14/13/2000").iso).toBeNull();
    expect(parseTypedDate("14/05/20").complete).toBe(false);
  });
  it("explains what's wrong", () => {
    expect(typedDateError("31/02/2000")).toMatch(/doesn't exist/);
    expect(typedDateError("14/05", { final: true })).toMatch(/DD\/MM\/YYYY/);
    expect(typedDateError("14/05")).toBeNull();
    expect(typedDateError("01/01/3000", { max: "2026-12-25" })).toMatch(/on or before 25 Dec 2026/);
    expect(typedDateError("01/01/1850", { min: "1900-01-01" })).toMatch(/on or after/);
    expect(typedDateError("14/05/2000", { min: "1900-01-01", max: "2026-12-25" })).toBeNull();
  });
  it("shows a picked date in the box", () => {
    expect(isoToTyped("2000-05-14")).toBe("14/05/2000");
    expect(todayIso(new Date(2026, 11, 25, 1))).toBe("2026-12-25");
  });
});

describe("typed times", () => {
  it("adds the colon and reads 12- and 24-hour times", () => {
    expect(maskTypedTime("1430")).toBe("14:30");
    expect(maskTypedTime("14")).toBe("14:");
    expect(maskTypedTime("2:30 pm")).toBe("2:30 pm");
    expect(parseTypedTime("14:30")).toBe("14:30");
    expect(parseTypedTime("1430")).toBe("14:30");
    expect(parseTypedTime("2:30 pm")).toBe("14:30");
    expect(parseTypedTime("12 am")).toBe("00:00");
    expect(parseTypedTime("12pm")).toBe("12:00");
    expect(parseTypedTime("25:00")).toBeNull();
    expect(parseTypedTime("10:75")).toBeNull();
    expect(parseTypedTime("14")).toBeNull();
  });
});

const Harness = ({ onValue, max }: { onValue: (v: string) => void; max?: string }) => {
  const [v, setV] = useState("");
  return <DateField value={v} max={max} onChange={(x) => { setV(x); onValue(x); }} aria-label="Date of birth" />;
};

describe("DateField", () => {
  it("takes a typed date and passes on the ISO date", () => {
    const seen = vi.fn();
    render(<Harness onValue={seen} max="2026-12-25" />);
    const box = screen.getByLabelText("Date of birth") as HTMLInputElement;
    fireEvent.change(box, { target: { value: "14052000" } });
    expect(box.value).toBe("14/05/2000");
    expect(seen).toHaveBeenLastCalledWith("2000-05-14");
  });
  it("shows an error for an impossible date and passes nothing on", () => {
    const seen = vi.fn();
    render(<Harness onValue={seen} />);
    fireEvent.change(screen.getByLabelText("Date of birth"), { target: { value: "31022000" } });
    expect(screen.getByRole("alert").textContent).toMatch(/doesn't exist/);
    expect(seen).not.toHaveBeenCalledWith(expect.stringMatching(/\d/));
  });
  it("fills the box from the calendar", () => {
    const seen = vi.fn();
    render(<Harness onValue={seen} />);
    fireEvent.change(screen.getByLabelText("Pick from calendar"), { target: { value: "1999-12-31" } });
    expect((screen.getByLabelText("Date of birth") as HTMLInputElement).value).toBe("31/12/1999");
    expect(seen).toHaveBeenLastCalledWith("1999-12-31");
  });
});

describe("DateTimeField", () => {
  it("joins a typed date and time", () => {
    const seen = vi.fn();
    const H = () => { const [v, setV] = useState(""); return <DateTimeField value={v} onChange={(x) => { setV(x); seen(x); }} aria-label="Publish at" />; };
    render(<H />);
    fireEvent.change(screen.getByLabelText("Publish at, date"), { target: { value: "01/01/2027" } });
    fireEvent.change(screen.getByLabelText("Publish at, time"), { target: { value: "9:05 pm" } });
    expect(seen).toHaveBeenLastCalledWith("2027-01-01T21:05");
  });
});
