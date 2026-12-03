import type { GarmentColor, Palette, Visibility } from "../../../convex/lib/garments";
import { Art } from "~/components/cr/Art";
import { cn } from "~/lib/utils";

// The swatch board for picking a design's shirt colors (publishing, and changing them later): the
// design on each color. A picked color gets a check in a white disc and a thick ring, so it reads
// as picked on black as well as on white. Suggested colors carry a small star under the swatch.
export function ColorBoard({
  palette,
  selected,
  lead,
  visibility,
  suggested,
  artUrl,
  onToggle,
  onFocus,
}: {
  palette: Palette;
  selected: ReadonlyArray<string>;
  lead: string | undefined;
  visibility: ReadonlyMap<string, Visibility>;
  // The colors that suit the design best (convex/lib/garments.ts suggestShirtColors).
  suggested?: ReadonlyArray<string>;
  artUrl?: string;
  onToggle: (key: string) => void;
  onFocus: (key: string) => void;
}) {
  return (
    <div className="mt-3 grid grid-cols-4 gap-3 sm:grid-cols-6">
      {palette.map((color) => (
        <Swatch
          key={color.key}
          color={color}
          on={selected.includes(color.key)}
          lead={lead === color.key}
          seen={visibility.get(color.key)}
          suggested={suggested?.includes(color.key) ?? false}
          artUrl={artUrl}
          onToggle={onToggle}
          onFocus={onFocus}
        />
      ))}
    </div>
  );
}

function Swatch({
  color,
  on,
  lead,
  seen,
  suggested,
  artUrl,
  onToggle,
  onFocus,
}: {
  color: GarmentColor;
  on: boolean;
  lead: boolean;
  seen: Visibility | undefined;
  suggested: boolean;
  artUrl?: string;
  onToggle: (key: string) => void;
  onFocus: (key: string) => void;
}) {
  return (
    <div className="flex flex-col items-center gap-1">
      <button
        type="button"
        onClick={() => onToggle(color.key)}
        onMouseEnter={() => onFocus(color.key)}
        onFocus={() => onFocus(color.key)}
        aria-pressed={on}
        aria-label={`${color.name}${on ? ", picked" : ""}${lead ? ", the lead color" : ""}${suggested ? ", suggested" : ""}${seen === "disappears" ? ", the design gets lost" : seen === "faint" ? ", the design looks faint" : ""}`}
        className={cn(
          "relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl p-[14%] transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[8px] focus-visible:outline-black active:scale-95",
          on ? "shadow-[0_0_0_3px_white,0_0_0_6px_black]" : "shadow-[0_0_0_1px_rgba(0,0,0,0.15)]",
        )}
        style={{ background: color.hex }}
      >
        <Art url={artUrl} alt="" className="h-full w-auto max-w-full object-contain" />
        {lead && <span className="absolute left-1 top-1 rounded bg-black px-1 text-[10px] font-black leading-4 text-white">Lead</span>}
        {seen && seen !== "clear" && (
          <span
            className={cn(
              "absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-black text-white",
              seen === "disappears" ? "bg-red-600" : "bg-amber-500",
            )}
            aria-hidden
          >
            !
          </span>
        )}
        {on && (
          <span
            className="absolute bottom-1 right-1 flex h-6 w-6 items-center justify-center rounded-full border-2 border-black bg-white text-sm font-black text-black"
            aria-hidden
          >
            ✓
          </span>
        )}
      </button>
      <span className={cn("w-full truncate text-center text-[11px] leading-tight", on ? "font-bold" : "text-neutral-500")}>
        {suggested && <span aria-hidden>★ </span>}
        {color.name}
      </span>
    </div>
  );
}
