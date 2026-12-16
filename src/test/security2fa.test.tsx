import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";

const rpc = vi.fn();
const getAal = vi.fn();
const listFactors = vi.fn();
const challengeAndVerify = vi.fn();
const refreshSession = vi.fn();
const signOut = vi.fn();
let authUser: { id: string } | null = { id: "me" };
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: (...a: unknown[]) => rpc(...a), auth: { refreshSession: () => refreshSession(), mfa: { getAuthenticatorAssuranceLevel: () => getAal(), listFactors: () => listFactors(), challengeAndVerify: (...a: unknown[]) => challengeAndVerify(...a) } } },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: authUser, signOut }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), message: vi.fn() } }));

import { cleanCode, describeDevice, getDeviceId, isRecoveryCode, needsSecondStep, normalizeRecoveryCode, recordLoginIfDue, shouldRecord, redeemRecoveryCode } from "@/features/security/mfa";
import MfaGate from "@/features/security/MfaGate";
import RecoveryCodes from "@/features/security/RecoveryCodes";
import SignInHistory from "@/features/security/SignInHistory";

beforeEach(() => { rpc.mockReset(); getAal.mockReset(); listFactors.mockReset(); challengeAndVerify.mockReset(); refreshSession.mockReset(); signOut.mockReset(); authUser = { id: "me" }; localStorage.clear(); });

describe("two-step helpers", () => {
  it("only asks for the code when the account has it and the session hasn't passed it", async () => {
    getAal.mockResolvedValue({ data: { currentLevel: "aal1", nextLevel: "aal2" }, error: null }); expect(await needsSecondStep()).toBe(true);
    getAal.mockResolvedValue({ data: { currentLevel: "aal2", nextLevel: "aal2" }, error: null }); expect(await needsSecondStep()).toBe(false);
    getAal.mockResolvedValue({ data: { currentLevel: "aal1", nextLevel: "aal1" }, error: null }); expect(await needsSecondStep()).toBe(false);
    getAal.mockResolvedValue({ data: null, error: new Error("offline") }); expect(await needsSecondStep()).toBe(false);
  });
  it("cleans typed codes", () => {
    expect(cleanCode("12a 34-56789")).toBe("123456");
    expect(normalizeRecoveryCode("ABCDE 12345")).toBe("abcde-12345");
    expect(normalizeRecoveryCode("abcde")).toBe("abcde");
    expect(isRecoveryCode("abcde-12345")).toBe(true);
    expect(isRecoveryCode("abcde-1234")).toBe(false);
  });
  it("refreshes the session after a recovery code works, and not when it doesn't", async () => {
    rpc.mockResolvedValue({ data: true, error: null }); refreshSession.mockResolvedValue({});
    expect(await redeemRecoveryCode("abcde-12345")).toBe(true); expect(refreshSession).toHaveBeenCalledTimes(1);
    rpc.mockResolvedValue({ data: false, error: null });
    expect(await redeemRecoveryCode("abcde-12345")).toBe(false); expect(refreshSession).toHaveBeenCalledTimes(1);
    rpc.mockResolvedValue({ data: null, error: { message: "Too many tries" } });
    await expect(redeemRecoveryCode("abcde-12345")).rejects.toThrow(/Too many/);
  });
  it("names devices", () => {
    expect(describeDevice("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36")).toBe("Chrome on Android");
    expect(describeDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605 Version/17.0 Mobile Safari/604")).toBe("Safari on iPhone");
    expect(describeDevice("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126 Safari/537 Edg/126")).toBe("Edge on Windows");
    expect(describeDevice("Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537 Chrome/126 Mobile Safari/537")).toBe("the app on Android");
    expect(describeDevice("")).toBe("Browser on a device");
  });
  it("keeps one device id and records a sign-in at most every six hours", async () => {
    expect(getDeviceId()).toBe(getDeviceId());
    expect(shouldRecord(null)).toBe(true);
    expect(shouldRecord(1_000_000, 1_000_000 + 5 * 3600_000)).toBe(false);
    expect(shouldRecord(1_000_000, 1_000_000 + 7 * 3600_000)).toBe(true);
    rpc.mockResolvedValue({ data: true, error: null });
    await recordLoginIfDue(); await recordLoginIfDue();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("record_login", { _device: getDeviceId(), _label: expect.any(String) });
  });
  it("tries again later when recording fails", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "no" } });
    await recordLoginIfDue(); await recordLoginIfDue();
    expect(rpc).toHaveBeenCalledTimes(2);
  });
});

describe("MfaGate", () => {
  it("shows nothing when the session is fine", async () => {
    getAal.mockResolvedValue({ data: { currentLevel: "aal2", nextLevel: "aal2" }, error: null });
    const { container } = render(<MfaGate />);
    await waitFor(() => expect(getAal).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });
  it("blocks the app until the right code is entered", async () => {
    getAal.mockResolvedValue({ data: { currentLevel: "aal1", nextLevel: "aal2" }, error: null });
    listFactors.mockResolvedValue({ data: { totp: [{ id: "f1", status: "verified" }] }, error: null });
    challengeAndVerify.mockResolvedValueOnce({ error: { message: "bad" } }).mockResolvedValueOnce({ error: null });
    render(<MfaGate />);
    const input = await screen.findByLabelText("Authenticator code");
    const go = screen.getByText("Continue") as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.change(input, { target: { value: "123456" } });
    fireEvent.click(go);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("dialog")).toBeTruthy();
    getAal.mockResolvedValue({ data: { currentLevel: "aal2", nextLevel: "aal2" }, error: null });
    fireEvent.click(screen.getByText("Continue"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(challengeAndVerify).toHaveBeenLastCalledWith({ factorId: "f1", code: "123456" });
  });
  it("lets someone who lost their app use a recovery code", async () => {
    getAal.mockResolvedValue({ data: { currentLevel: "aal1", nextLevel: "aal2" }, error: null });
    rpc.mockResolvedValue({ data: true, error: null }); refreshSession.mockResolvedValue({});
    render(<MfaGate />);
    fireEvent.click(await screen.findByText("I lost my authenticator app"));
    fireEvent.change(screen.getByLabelText("Recovery code"), { target: { value: "ABCDE12345" } });
    getAal.mockResolvedValue({ data: { currentLevel: "aal1", nextLevel: "aal1" }, error: null });
    fireEvent.click(screen.getByText("Continue"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(rpc).toHaveBeenCalledWith("use_recovery_code", { _code: "abcde-12345" });
  });
  it("does nothing when nobody is signed in", async () => {
    authUser = null;
    const { container } = render(<MfaGate />);
    expect(container.textContent).toBe(""); expect(getAal).not.toHaveBeenCalled();
  });
});

describe("recovery codes and sign-in history", () => {
  it("shows new codes once", async () => {
    rpc.mockImplementation((fn: string) => Promise.resolve(fn === "generate_recovery_codes" ? { data: ["aaaaa-11111", "bbbbb-22222"], error: null } : { data: 0, error: null }));
    render(<RecoveryCodes />);
    fireEvent.click(await screen.findByText("Make recovery codes"));
    expect((await screen.findByTestId("recovery-codes")).textContent).toContain("aaaaa-11111");
  });
  it("lists devices and marks this one", async () => {
    const me = getDeviceId();
    rpc.mockResolvedValue({ data: [{ device_id: me, label: "Chrome on Android", first_seen: "2026-12-01T00:00:00Z", last_seen: "2026-12-18T00:00:00Z" }, { device_id: "other-device", label: "Safari on iPhone", first_seen: "2026-12-01T00:00:00Z", last_seen: "2026-12-10T00:00:00Z" }], error: null });
    render(<SignInHistory />);
    expect(await screen.findByText("Safari on iPhone")).toBeTruthy();
    expect(screen.getAllByText("This device").length).toBe(1);
  });
});
