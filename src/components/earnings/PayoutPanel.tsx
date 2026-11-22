import { convexQuery } from "@convex-dev/react-query";
import { useQuery } from "@tanstack/react-query";
import { useMutation } from "convex/react";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import { errorMessage } from "~/lib/imagePrep";
import { formatCents } from "~/lib/money";

function dateTime(ms: number) {
  return new Date(ms).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

const STATUS = { requested: "Waiting to be sent", sending: "Being sent", sent: "Sent, confirming on Monad", paid: "Paid", canceled: "Canceled" } as const;

// /me/earnings, How you get paid (convex/payouts.ts): a USDC address on Monad the creator owns,
// and Withdraw once their available balance reaches the minimum.
export function PayoutPanel() {
  const data = useQuery(convexQuery(api.payouts.myPayouts, {})).data;
  const setAddress = useMutation(api.payouts.setAddress);
  const withdraw = useMutation(api.payouts.withdraw);
  const cancel = useMutation(api.payouts.cancelMine);
  const [editing, setEditing] = useState(false);
  const [address, setAddressText] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  if (!data) return null;

  const run = async (action: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      if (done) setMessage(done);
      setEditing(false);
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const why = {
    no_address: "Add the address you want to be paid at.",
    hold: data.holdUntil ? `Your address is new, so payouts can go to it from ${dateTime(data.holdUntil)}.` : "",
    tax_form: "Before the first payout we need your tax form (a W-9, or a W-8BEN outside the US). Write to hey@cultremix.com and we'll send it.",
    minimum: `Withdrawals start at ${formatCents(data.minimumCents)}. Smaller balances carry over.`,
    open: "",
  } as const;

  return (
    <section className="mt-10 rounded-2xl border-2 border-foreground p-5">
      <p className="text-sm font-bold uppercase tracking-wider">How you get paid</p>
      {data.address && !editing ? (
        <div className="mt-3">
          <p className="text-sm text-muted-foreground">USDC on {data.network}, to</p>
          <p className="mt-1 break-all font-mono text-base font-bold">{data.address}</p>
          <button type="button" onClick={() => { setAddressText(data.address ?? ""); setEditing(true); }} className="mt-2 text-sm font-semibold underline underline-offset-4">
            Change
          </button>
        </div>
      ) : (
        <form
          className="mt-3"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => setAddress({ address }), "Saved. For your safety, payouts can go to a new address after 48 hours.");
          }}
        >
          <label htmlFor="payout-address" className="text-sm">
            Paste the address of a wallet you own that can hold USDC on Monad: Coinbase, Coinbase Wallet, or any Monad wallet.
          </label>
          <input
            id="payout-address"
            value={address}
            onChange={(e) => setAddressText(e.target.value)}
            placeholder="0x…"
            autoComplete="off"
            spellCheck={false}
            className="mt-2 h-12 w-full rounded-xl border-2 border-border bg-background px-3 font-mono"
          />
          <p className="mt-2 text-sm font-semibold">
            USDC on the Monad network only. Sending to an address on another network loses the money.
          </p>
          <div className="mt-3 flex gap-3">
            <button type="submit" disabled={busy || !address.trim()} className="h-11 rounded-xl bg-foreground px-5 font-black text-background disabled:opacity-40">
              Save address
            </button>
            {data.address && (
              <button type="button" onClick={() => setEditing(false)} className="text-sm font-semibold underline underline-offset-4">
                Keep the current one
              </button>
            )}
          </div>
        </form>
      )}

      <div className="mt-5 border-t-2 border-border pt-4">
        <p className="text-sm text-muted-foreground">Ready to withdraw</p>
        <p className="font-mono text-3xl font-black tabular-nums">{formatCents(data.payableCents)}</p>
        {data.open ? (
          <div className="mt-3">
            <p className="font-bold">
              {formatCents(data.open.amountCents)} · {STATUS[data.open.status]}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">Asked for {dateTime(data.open.requestedAt)}. We send withdrawals within a few days.</p>
            {data.open.status === "requested" && (
              <button type="button" disabled={busy} onClick={() => void run(() => cancel({ requestId: data.open!.id }))} className="mt-2 text-sm font-semibold underline underline-offset-4">
                Cancel this withdrawal
              </button>
            )}
          </div>
        ) : data.blocked ? (
          <p className="mt-2 text-sm">{why[data.blocked]}</p>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => withdraw({}), "Asked. We'll send it and let you know when it's on Monad.")}
            className="mt-3 h-12 rounded-xl bg-foreground px-6 font-black text-background disabled:opacity-40"
          >
            Withdraw {formatCents(data.payableCents)}
          </button>
        )}
        {data.address && !data.taxForm && data.blocked !== "tax_form" && (
          <p className="mt-2 text-xs text-muted-foreground">We'll also need your tax form before the first payout.</p>
        )}
      </div>

      {message && <p className="mt-3 text-sm font-semibold">{message}</p>}

      {data.past.length > 0 && (
        <ul className="mt-5 divide-y divide-border border-t-2 border-border">
          {data.past.map((request) => (
            <li key={request.id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-3 text-sm">
              <span className="font-mono font-bold tabular-nums">{formatCents(request.amountCents)}</span>
              <span className="text-muted-foreground">
                {STATUS[request.status]} · {dateTime(request.requestedAt)}
                {request.cancelReason ? ` · ${request.cancelReason}` : ""}
              </span>
              {request.txUrl && (
                <a href={request.txUrl} target="_blank" rel="noreferrer" className="w-full font-semibold underline underline-offset-4">
                  View on Monad
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
