import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/utils/telemetry", () => ({ trackEvent: vi.fn() }));
import LanguagePage from "@/features/i18n/LanguagePage";
import { EVENT, getAppLanguage, getVideoLanguage } from "@/features/i18n/appLanguage";

beforeEach(() => { localStorage.clear(); document.documentElement.lang = "en"; });
const open = () => render(<MemoryRouter><LanguagePage /></MemoryRouter>);

describe("Language settings", () => {
  it("searches and switches the app language; videos follow it", () => {
    const heard = vi.fn(); window.addEventListener(EVENT, heard);
    open();
    fireEvent.change(screen.getByLabelText("Search languages"), { target: { value: "swahili" } });
    fireEvent.click(screen.getByRole("option", { name: /Kiswahili/ }));
    expect(getAppLanguage()).toBe("sw");
    expect(getVideoLanguage()).toBe("sw");
    expect(document.documentElement.lang).toBe("sw");
    expect(heard).toHaveBeenCalled();
    window.removeEventListener(EVENT, heard);
  });

  it("lets videos be spoken in a different language from the app", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "Video voice" }));
    fireEvent.change(screen.getByLabelText("Search languages"), { target: { value: "french" } });
    fireEvent.click(screen.getByRole("option", { name: /français/i }));
    expect(getVideoLanguage()).toBe("fr");
    expect(getAppLanguage()).toBe("en");
  });

  it("going back to English stores nothing", () => {
    open();
    fireEvent.change(screen.getByLabelText("Search languages"), { target: { value: "english" } });
    fireEvent.click(screen.getAllByRole("option", { name: /^English/ })[0]);
    expect(localStorage.getItem("pg_app_language")).toBeNull();
  });
});
