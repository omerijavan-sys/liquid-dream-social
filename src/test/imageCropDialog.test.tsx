import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ImageCropDialog from "@/features/profile/ImageCropDialog";

const drawImage = vi.fn();

beforeEach(() => {
  drawImage.mockClear();
  URL.createObjectURL = vi.fn(() => "blob:photo");
  URL.revokeObjectURL = vi.fn();
  Object.defineProperty(window, "innerWidth", { value: 400, configurable: true });
  HTMLCanvasElement.prototype.getContext = vi.fn(() => ({ fillRect: vi.fn(), drawImage })) as never;
  HTMLCanvasElement.prototype.toBlob = vi.fn(function (cb: BlobCallback) { cb(new Blob(["x"], { type: "image/jpeg" })); }) as never;
});

const photo = new File(["x"], "me.png", { type: "image/png" });
const loadPhoto = (w: number, h: number) => {
  const img = document.querySelector("img")!;
  Object.defineProperty(img, "naturalWidth", { value: w, configurable: true });
  Object.defineProperty(img, "naturalHeight", { value: h, configurable: true });
  fireEvent.load(img);
};

describe("ImageCropDialog", () => {
  it("shows nothing until a photo is picked", () => {
    render(<ImageCropDialog file={null} shape="round" title="Choose" onCancel={() => {}} onDone={() => {}} />);
    expect(screen.queryByText("Choose")).toBeNull();
  });

  it("cannot be saved before the photo has loaded, and cancels cleanly", () => {
    const onCancel = vi.fn();
    render(<ImageCropDialog file={photo} shape="round" title="Choose" onCancel={onCancel} onDone={() => {}} />);
    expect((screen.getByText("Use photo") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByText("Cancel"));
    expect(onCancel).toHaveBeenCalled();
  });

  it("hands back a JPEG of the middle of the photo by default (square for a profile picture)", async () => {
    const onDone = vi.fn();
    render(<ImageCropDialog file={photo} shape="round" title="Choose" onCancel={() => {}} onDone={onDone} />);
    loadPhoto(4000, 3000);
    fireEvent.click(screen.getByText("Use photo"));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    const [, sx, sy, sw, sh, , , dw, dh] = drawImage.mock.calls[0];
    expect([sx, sy, sw, sh].map((n: number) => Math.round(n) + 0)).toEqual([500, 0, 3000, 3000]);
    expect([dw, dh]).toEqual([800, 800]);
    expect(onDone.mock.calls[0][0].type).toBe("image/jpeg");
  });

  it("zooming in keeps a smaller part of a wide cover", async () => {
    const onDone = vi.fn();
    render(<ImageCropDialog file={photo} shape="wide" title="Cover" onCancel={() => {}} onDone={onDone} />);
    loadPhoto(3200, 1800);
    fireEvent.change(screen.getByLabelText("Zoom"), { target: { value: "2" } });
    fireEvent.click(screen.getByText("Use photo"));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    const [, , , sw, sh, , , dw, dh] = drawImage.mock.calls[0];
    expect(Math.round(sw)).toBe(1600);
    expect(Math.round(sh)).toBe(900);
    expect([dw, dh]).toEqual([1600, 900]);
  });

  it("tells the person when a photo can't be opened", () => {
    render(<ImageCropDialog file={photo} shape="round" title="Choose" onCancel={() => {}} onDone={() => {}} />);
    fireEvent.error(document.querySelector("img")!);
    expect(screen.getByRole("alert").textContent).toMatch(/couldn't be opened/);
  });
});
