import { useMutation } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import type { Palette } from "../../../convex/lib/garments";
import { colorDistance } from "../../../convex/lib/garments";
import { errorMessage, inkOn } from "~/lib/imagePrep";
import { cn } from "~/lib/utils";

// The palette color a background is (or is closest to), so the picked swatch shows as picked.
export function pickedKey(palette: Palette, hex: string) {
  let best: string | null = null;
  let bestDistance = 6;
  for (const color of palette) {
    const distance = colorDistance(color.hex, hex);
    if (distance < bestDistance) {
      best = color.key;
      bestDistance = distance;
    }
  }
  return best;
}

// How long a picked color waits before it's saved, so stepping through colors with G saves only
// the one the member stops on.
const SAVE_AFTER_MS = 450;

// Repaints a finished batch's background with one of the shirt colors (convex/studio.ts
// setBatchBackground): its designs are transparent, so this is only how they're shown and the
// colors Publish suggests first. The picked color shows at once and is saved once the member
// stops; after that the batch's saved color (current) shows again, wherever it was changed.
export function useBatchBackground(batchId: Id<"batches"> | undefined, current: string) {
  const setBackground = useMutation(api.studio.setBatchBackground);
  const [shown, setShown] = useState<{ batchId: string; hex: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The pick waiting to be saved: leaving (closing the viewer) saves it at once.
  const pending = useRef<{ batchId: Id<"batches">; hex: string } | null>(null);
  const save = useRef<(next: { batchId: Id<"batches">; hex: string }) => void>(() => {});
  save.current = (next) => {
    pending.current = null;
    setBackground({ batchId: next.batchId, backgroundColor: next.hex })
      .then(() => setShown((was) => (was && was.batchId === next.batchId && was.hex === next.hex ? null : was)))
      .catch((err: unknown) => {
        setShown(null);
        toast(errorMessage(err));
      });
  };
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      if (pending.current) save.current(pending.current);
    },
    [],
  );
  // Once the saved color catches up with the pick, show the saved one again.
  useEffect(() => {
    if (shown && shown.batchId === batchId && shown.hex.toLowerCase() === current.toLowerCase()) setShown(null);
  }, [shown, batchId, current]);
  const pick = (hex: string) => {
    if (!batchId) return;
    // A pick still waiting for another batch (the viewer moved on) is saved now, not dropped.
    if (pending.current && pending.current.batchId !== batchId) save.current(pending.current);
    setShown({ batchId, hex });
    if (timer.current) clearTimeout(timer.current);
    pending.current = { batchId, hex };
    timer.current = setTimeout(() => {
      timer.current = null;
      if (pending.current) save.current(pending.current);
    }, SAVE_AFTER_MS);
  };
  const color = shown && shown.batchId === batchId ? shown.hex : current;
  return { pick, color };
}

// A row of the shirt colors as round swatches. The picked one carries a check in a contrasting
// ink, so it reads on dark and light colors alike. Plain toggle buttons, one tab stop each.
export function BackgroundSwatches({
  palette,
  value,
  onPick,
  disabled = false,
  size = "md",
  className,
}: {
  palette: Palette;
  value: string;
  onPick: (hex: string) => void;
  disabled?: boolean;
  size?: "sm" | "md";
  className?: string;
}) {
  const picked = pickedKey(palette, value);
  return (
    <div role="group" aria-label="Background color" className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {palette.map((color) => {
        const on = color.key === picked;
        return (
          <button
            key={color.key}
            type="button"
            aria-pressed={on}
            aria-label={color.name}
            title={color.name}
            disabled={disabled}
            onClick={() => onPick(color.hex)}
            className={cn(
              "flex shrink-0 items-center justify-center rounded-full border-2 font-black leading-none transition-transform focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-black active:scale-90 disabled:opacity-60",
              size === "sm" ? "h-7 w-7 text-xs" : "h-9 w-9 text-sm",
              on ? "scale-110 border-current shadow-[0_0_0_2px_white,0_0_0_4px_black]" : "border-black/15 hover:scale-105",
            )}
            style={{ background: color.hex, color: inkOn(color.hex) }}
          >
            {on ? "✓" : ""}
          </button>
        );
      })}
    </div>
  );
}

// The next or previous shirt color after a background, for cycling through them.
export function stepColor(palette: Palette, hex: string, step: 1 | -1) {
  if (palette.length === 0) return hex;
  const key = pickedKey(palette, hex);
  const at = key ? palette.findIndex((color) => color.key === key) : -1;
  const next = at < 0 ? (step === 1 ? 0 : palette.length - 1) : (at + step + palette.length) % palette.length;
  return palette[next].hex;
}

// A batch line's color square: tap it to repaint the batch on another shirt color.
export function BatchBackground({ batchId, color, palette }: { batchId: Id<"batches">; color: string; palette: Palette }) {
  const [open, setOpen] = useState(false);
  const backdrop = useBatchBackground(batchId, color);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label="Change the background color"
        title="Change the background color"
        className="h-6 w-6 shrink-0 rounded-full border-2 border-black transition-transform hover:scale-110 active:scale-95"
        style={{ background: backdrop.color }}
      />
      {open && (
        <div className="order-last flex basis-full flex-wrap items-center gap-2 pb-1">
          <span className="text-xs font-bold uppercase tracking-wider">Background</span>
          <BackgroundSwatches palette={palette} value={backdrop.color} onPick={(hex) => backdrop.pick(hex)} size="sm" />
          <button type="button" onClick={() => setOpen(false)} className="text-sm font-semibold underline underline-offset-4">
            Done
          </button>
        </div>
      )}
    </>
  );
}
