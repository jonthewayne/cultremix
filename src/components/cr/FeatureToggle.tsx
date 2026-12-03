import { useMutation } from "convex/react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { useCurrentUser } from "~/hooks/use-auth";
import { errorMessage } from "~/lib/imagePrep";
import { cn } from "~/lib/utils";

// Who can put designs on the homepage: the owner and ops (convex/lib/adminAccess.ts "manage").
export function useCanFeature() {
  const role = useCurrentUser()?.platformRole;
  return role === "super_admin_owner" || role === "super_admin_ops";
}

// On a feed row, for admins who manage: feature the design on the homepage, or take it off,
// without opening its page (convex/feed.ts setFeatured).
export function FeatureToggle({ workId, featured, label }: { workId: Id<"works">; featured: boolean; label: string }) {
  const canFeature = useCanFeature();
  const setFeatured = useMutation(api.feed.setFeatured);
  const [on, setOn] = useState(featured);
  const [busy, setBusy] = useState(false);
  useEffect(() => setOn(featured), [featured]);
  if (!canFeature) return null;

  const toggle = async () => {
    const next = !on;
    setBusy(true);
    setOn(next);
    try {
      await setFeatured({ workId, featured: next });
      toast(next ? "Featured on the homepage." : "Taken off the homepage. It's still in Latest.");
    } catch (err) {
      setOn(!next);
      toast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void toggle()}
      disabled={busy}
      aria-pressed={on}
      aria-label={`Feature ${label} on the homepage`}
      title={on ? "On the homepage's Featured feed. Click to take it off." : "Put it on the homepage's Featured feed."}
      className={cn(
        "inline-flex h-9 items-center gap-1.5 rounded-full border-2 border-black px-3 text-sm font-bold transition-transform active:scale-95 disabled:opacity-60",
        on ? "bg-black text-white" : "bg-white text-black",
      )}
    >
      <span aria-hidden>{on ? "★" : "☆"}</span>
      <span aria-hidden>{on ? "Featured" : "Feature"}</span>
    </button>
  );
}
