import { describe, expect, it } from "vitest";
import { encodeAbiParameters, pad } from "viem";
import { USDC_BY_CHAIN, checkPayoutAddress, matchTransfer, usdcText, usdcUnits } from "../../convex/lib/payoutRules";

const USDC = USDC_BY_CHAIN[143];
const TO = "0x1111111111111111111111111111111111111111" as const;
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef" as const;
const log = (to: string, units: bigint, logIndex: number, address: string = USDC) => ({
  address: address as `0x${string}`,
  topics: [TRANSFER, pad("0x2222222222222222222222222222222222222222"), pad(to as `0x${string}`)] as [`0x${string}`, ...Array<`0x${string}`>],
  data: encodeAbiParameters([{ type: "uint256" }], [units]),
  logIndex,
});

describe("creator payout rules", () => {
  it("accepts a wallet address and refuses ones that would lose the money", () => {
    expect(checkPayoutAddress(" 0xabcdefabcdefabcdefabcdefabcdefabcdefabcd ", [])).toMatchObject({ ok: true, address: "0xABcdEFABcdEFabcdEfAbCdefabcdeFABcDEFabCD" });
    expect(checkPayoutAddress("not an address", [])).toMatchObject({ ok: false });
    expect(checkPayoutAddress("0x0000000000000000000000000000000000000000", [])).toMatchObject({ ok: false });
    expect(checkPayoutAddress(TO, [TO.toUpperCase().replace("0X", "0x")])).toMatchObject({ ok: false });
    expect(checkPayoutAddress(USDC, [])).toMatchObject({ ok: false });
  });

  it("converts cents to USDC", () => {
    expect(usdcUnits(5012)).toBe(50_120_000n);
    expect(usdcText(5012)).toBe("50.12");
  });

  it("finds the request's transfer in a transaction, even in a batch, and only once", () => {
    const receipt = { status: "success" as const, logs: [log("0x3333333333333333333333333333333333333333", 10_000_000n, 0), log(TO, 50_120_000n, 1)] };
    expect(matchTransfer({ receipt, usdc: USDC, to: TO, cents: 5012 })).toEqual({ ok: true, logIndex: 1 });
    expect(matchTransfer({ receipt, usdc: USDC, to: TO, cents: 5012, claimed: [1] })).toMatchObject({ ok: false });
    // The wrong amount, a fake token, a failed or missing transaction.
    expect(matchTransfer({ receipt, usdc: USDC, to: TO, cents: 5000 })).toMatchObject({ ok: false });
    expect(matchTransfer({ receipt: { status: "success", logs: [log(TO, 50_120_000n, 0, "0x4444444444444444444444444444444444444444")] }, usdc: USDC, to: TO, cents: 5012 })).toMatchObject({ ok: false, message: expect.stringMatching(/didn't send USDC/u) });
    expect(matchTransfer({ receipt: { status: "reverted", logs: receipt.logs }, usdc: USDC, to: TO, cents: 5012 })).toMatchObject({ ok: false });
    expect(matchTransfer({ receipt: null, usdc: USDC, to: TO, cents: 5012 })).toMatchObject({ ok: false });
    // From the treasury only, when one is named.
    expect(matchTransfer({ receipt, usdc: USDC, to: TO, cents: 5012, from: "0x2222222222222222222222222222222222222222" })).toMatchObject({ ok: true });
    expect(matchTransfer({ receipt, usdc: USDC, to: TO, cents: 5012, from: "0x5555555555555555555555555555555555555555" })).toMatchObject({ ok: false });
  });
});
