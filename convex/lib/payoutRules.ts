import { getAddress, isAddress } from "viem";
import type { Address, Hex, Log } from "viem";

// Creator payouts in USDC on Monad (docs/plans/2026-10-13-feat-creator-payouts.md). Pure, so the
// rules are tested without a chain: which USDC contract each network uses, what a payout address
// may be, and whether a transaction actually sent a request's USDC to its address.

// Circle's native USDC on Monad (6 decimals): https://developers.circle.com/stablecoins/usdc-contract-addresses
export const USDC_BY_CHAIN: Readonly<Record<number, Address>> = {
  143: "0x754704Bc059F8C67012fEd69BC8A327a5aafb603",
  10143: "0x534b2f3A21130d7a60830c2Df862319e593943A3",
};
export const USDC_DECIMALS = 6;

// No payout goes to a new or changed address until this has passed, so someone who takes over an
// account can't quickly send its earnings elsewhere.
export const ADDRESS_HOLD_MS = 48 * 60 * 60 * 1000;

// keccak256("Transfer(address,address,uint256)").
const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

export type AddressCheck = { ok: true; address: Address } | { ok: false; message: string };

// A payout address as pasted: a 0x address (checksum optional), not the zero address, and not an
// address that belongs to CultRemix (the relayer, the registry, the member's own managed wallet,
// the USDC contract itself), where money would be lost.
export function checkPayoutAddress(text: string, forbidden: ReadonlyArray<string | null | undefined>): AddressCheck {
  const trimmed = text.trim();
  if (!isAddress(trimmed, { strict: false })) {
    return { ok: false, message: "That isn't a wallet address. It starts with 0x and has 40 more letters and numbers." };
  }
  const address = getAddress(trimmed);
  if (/^0x0{40}$/iu.test(address)) return { ok: false, message: "That's the empty address. Paste your own wallet's address." };
  const taken = [...forbidden, ...Object.values(USDC_BY_CHAIN)].some((other) => other && other.toLowerCase() === address.toLowerCase());
  if (taken) {
    return { ok: false, message: "That address belongs to CultRemix, not to you. Paste the address of a wallet you own, like Coinbase or another Monad wallet." };
  }
  return { ok: true, address };
}

// Cents as USDC's smallest units: one cent is 10,000 of them.
export function usdcUnits(cents: number): bigint {
  if (!Number.isInteger(cents) || cents < 0) throw new Error("Cents must be a non-negative integer.");
  return BigInt(cents) * 10n ** BigInt(USDC_DECIMALS - 2);
}

// "$12.34" as USDC: "12.34".
export function usdcText(cents: number): string {
  return (cents / 100).toFixed(2);
}

export type TransferMatch = { ok: true; logIndex: number } | { ok: false; message: string };

// Whether a mined transaction sent exactly this many cents of USDC to this address: a successful
// receipt with a Transfer log from the network's USDC contract to the address for the amount.
// One transaction can pay several creators (a batch); a log another request already claimed
// doesn't count twice.
export function matchTransfer(args: {
  receipt: { status: "success" | "reverted"; logs: ReadonlyArray<Pick<Log, "address" | "topics" | "data" | "logIndex">> } | null;
  usdc: Address;
  to: Address;
  // When given, the transfer must come from this address (the treasury).
  from?: Address;
  cents: number;
  claimed?: ReadonlyArray<number>;
}): TransferMatch {
  if (!args.receipt) return { ok: false, message: "That transaction isn't on Monad (yet). Check the hash, or wait a moment and check again." };
  if (args.receipt.status !== "success") return { ok: false, message: "That transaction failed on Monad, so nothing was sent." };
  const want = usdcUnits(args.cents);
  const recipient = args.to.toLowerCase();
  let sawUsdc = false;
  for (const log of args.receipt.logs) {
    if (log.address.toLowerCase() !== args.usdc.toLowerCase()) continue;
    const topics = log.topics as ReadonlyArray<Hex>;
    if (topics[0]?.toLowerCase() !== TRANSFER_TOPIC || topics.length < 3) continue;
    sawUsdc = true;
    const to = ("0x" + topics[2].slice(-40)).toLowerCase();
    if (to !== recipient) continue;
    if (args.from && ("0x" + topics[1].slice(-40)).toLowerCase() !== args.from.toLowerCase()) continue;
    if (BigInt(log.data) !== want) continue;
    const index = log.logIndex ?? -1;
    if (args.claimed?.includes(index)) continue;
    return { ok: true, logIndex: index };
  }
  return {
    ok: false,
    message: sawUsdc
      ? `That transaction moved USDC, but not ${usdcText(args.cents)} USDC to ${args.to}.`
      : "That transaction didn't send USDC on this network.",
  };
}
