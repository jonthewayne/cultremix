import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Art } from "~/components/cr/Art";
import { useReturnFocus } from "~/hooks/use-return-focus";
import { cn } from "~/lib/utils";

export type LightboxImage = { url?: string; thumbUrl?: string; label: string };

// Attached images, big: the studio's image tray and each batch's attached images open here. Arrows,
// the arrow keys, and a sideways swipe move between them; Escape, Close, or a swipe down closes.
export function ImageLightbox({ images, start, onClose }: { images: Array<LightboxImage>; start: number; onClose: () => void }) {
  const [index, setIndex] = useState(() => Math.min(Math.max(start, 0), Math.max(images.length - 1, 0)));
  const [direction, setDirection] = useState(0);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const dialog = useRef<HTMLDivElement>(null);
  const count = images.length;
  // The list can shrink while it's open (an image removed): stay on the last one, and close when
  // none is left, so a hidden overlay never keeps the page locked.
  const at = Math.min(index, count - 1);
  const image = images[at];
  useEffect(() => {
    if (count === 0) closeRef.current();
  }, [count]);
  const go = (step: 1 | -1) => {
    if (count < 2) return;
    setDirection(step);
    setIndex((current) => (Math.min(current, count - 1) + step + count) % count);
  };
  const goRef = useRef(go);
  goRef.current = go;
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    strip.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [at]);

  useReturnFocus();
  useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "Escape") closeRef.current();
      else if (event.key === "ArrowRight") goRef.current(1);
      else if (event.key === "ArrowLeft") goRef.current(-1);
      else {
        // Other overlays' shortcuts (the design viewer's F, X, P...) stay off while this is open.
        if (event.key !== "Tab" && event.key !== "Enter" && event.key !== " ") event.stopPropagation();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.body.style.overflow = before;
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);

  if (!image || typeof document === "undefined") return null;
  const arrow = "absolute top-1/2 hidden -translate-y-1/2 p-3 text-5xl font-black text-white md:block";
  // Drawn on the page's body: an animated parent (a transform) would otherwise clip a fixed overlay.
  return createPortal(
    <m.div
      ref={dialog}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Attached images"
      // Files dropped on it go nowhere: not into the tray behind it, and not opened by the browser.
      onDragOver={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      className="fixed inset-0 z-[60] flex flex-col bg-neutral-950 text-white outline-none"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.15 }}
    >
      <div className="flex items-center gap-3 px-4 pb-2 pt-[max(env(safe-area-inset-top),12px)] md:px-8 md:pt-4">
        <span className="font-cr text-2xl tabular-nums md:text-3xl" aria-live="polite">
          {at + 1} / {count}
        </span>
        <span className="truncate text-base font-bold">{image.label}</span>
        {image.url && !image.url.startsWith("fake:") && !image.url.startsWith("blob:") && (
          <a href={image.url} target="_blank" rel="noreferrer" className="ml-auto text-sm font-semibold underline underline-offset-4">
            Full size
          </a>
        )}
        <button
          type="button"
          onClick={onClose}
          className={cn("h-11 px-3 text-sm font-bold underline underline-offset-4", (!image.url || image.url.startsWith("fake:") || image.url.startsWith("blob:")) && "ml-auto")}
        >
          Close
        </button>
      </div>

      <div
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden px-2 md:px-20"
      >
        <AnimatePresence initial={false} mode="popLayout">
          <m.div
            key={at}
            className="flex h-full w-full touch-none items-center justify-center"
            initial={{ x: direction * 48, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: [0.2, 0.8, 0.2, 1] }}
            drag
            dragDirectionLock
            dragConstraints={{ left: 0, right: 0, top: 0, bottom: 0 }}
            dragElastic={0.5}
            onDragEnd={(_, info) => {
              const { offset, velocity } = info;
              if (Math.abs(offset.y) > Math.abs(offset.x)) {
                if (offset.y > 110 || velocity.y > 600) onClose();
                return;
              }
              if (offset.x < -60 || velocity.x < -500) go(1);
              else if (offset.x > 60 || velocity.x > 500) go(-1);
            }}
          >
            <Art
              instant
              url={image.thumbUrl ?? image.url}
              fullUrl={image.url}
              alt={image.label}
              className="pointer-events-none h-full max-h-full w-auto max-w-full select-none object-contain"
            />
          </m.div>
        </AnimatePresence>
        {count > 1 && (
          <>
            <button type="button" onClick={() => go(-1)} className={cn(arrow, "left-1 md:left-6")} aria-label="Previous image">
              ←
            </button>
            <button type="button" onClick={() => go(1)} className={cn(arrow, "right-1 md:right-6")} aria-label="Next image">
              →
            </button>
          </>
        )}
      </div>

      {count > 1 && (
        <div ref={strip} className="flex justify-center-safe gap-2 overflow-x-auto px-3 pb-[max(env(safe-area-inset-bottom),12px)] pt-3">
          {images.map((item, i) => (
            <button
              key={i}
              type="button"
              onClick={() => {
                setDirection(Math.sign(i - at));
                setIndex(i);
              }}
              aria-label={item.label}
              aria-current={i === at}
              className={cn(
                "flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white/10 p-1 transition-opacity",
                i === at ? "ring-2 ring-white" : "opacity-60 hover:opacity-100",
              )}
            >
              <Art url={item.thumbUrl ?? item.url} alt="" className="max-h-full max-w-full object-contain" />
            </button>
          ))}
        </div>
      )}
    </m.div>,
    document.body,
  );
}

