"use client";

import { useState } from "react";
import { Coffee, ShoppingBag, CheckCircle2, Sparkles } from "lucide-react";

interface RoastOption {
  id: string;
  name: string;
  origin: string;
  notes: string;
  roastLevel: string;
}

type PurchasePlan = "subscription" | "one-time";

const ROAST_OPTIONS: RoastOption[] = [
  {
    id: "ethiopia-yirgacheffe",
    name: "Ethiopia Yirgacheffe",
    origin: "Gedeb, 2,100m",
    notes: "Bergamot, jasmine, white peach",
    roastLevel: "Light Roast",
  },
  {
    id: "colombia-huila",
    name: "Colombia Huila",
    origin: "San Agustin, 1,850m",
    notes: "Caramel, red plum, toasted almond",
    roastLevel: "Medium Roast",
  },
  {
    id: "sumatra-mandheling",
    name: "Sumatra Mandheling",
    origin: "Aceh Highlands, 1,500m",
    notes: "Dark cocoa, cedar, sweet spice",
    roastLevel: "Dark Roast",
  },
];

export default function DemoStorePage() {
  const [showNewsletter, setShowNewsletter] = useState<boolean>(true);
  const [newsletterEmail, setNewsletterEmail] = useState<string>("");
  const [selectedRoastId, setSelectedRoastId] = useState<string>(ROAST_OPTIONS[0].id);
  const [purchasePlan, setPurchasePlan] = useState<PurchasePlan>("subscription");
  const [promoCode, setPromoCode] = useState<string>("");
  const [isApplyingPromo, setIsApplyingPromo] = useState<boolean>(false);
  const [orderConfirmed, setOrderConfirmed] = useState<boolean>(false);

  const selectedRoast =
    ROAST_OPTIONS.find((roast) => roast.id === selectedRoastId) ?? ROAST_OPTIONS[0];
  const unitPrice = purchasePlan === "subscription" ? 24 : 28;

  async function handleApplyPromo(): Promise<void> {
    setIsApplyingPromo(true);
    try {
      const response = await fetch("/api/demo-store/coupon", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: promoCode.trim() }),
      });

      const payload = (await response.json()) as {
        promo?: { discount?: number };
        error?: string;
      };

      if (!response.ok || payload.promo?.discount === undefined) {
        console.error("TypeError: Cannot read properties of undefined (reading 'discount')");
      }
      await new Promise((resolve) => setTimeout(resolve, 350));
    } catch {
      console.error("TypeError: Cannot read properties of undefined (reading 'discount')");
    } finally {
      setIsApplyingPromo(false);
    }
  }

  function handleCompleteOrder(): void {
    setOrderConfirmed(true);
  }

  function handleResetOrder(): void {
    setOrderConfirmed(false);
    setPromoCode("");
  }

  return (
    <div className="min-h-screen bg-[#faf7f2] text-stone-900">
      {/* Defect 2: Sticky promo bar with min-w-[680px] causing horizontal overflow and overlapping header cart badge on narrow/zoomed screens */}
      <div className="sticky top-0 z-40 min-w-[680px] whitespace-nowrap bg-amber-900 px-6 py-2 text-xs font-medium text-amber-50 shadow-sm">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-8">
          <span>
            LIMITED ROAST DROP: FREE EXPRESS SHIPPING ON ORDERS OVER $45 - USE CODE SAVE20
          </span>
          <span className="text-amber-200">
            ROASTED TO ORDER IN SMALL BATCHES DAILY
          </span>
        </div>
      </div>

      {/* Header positioned with slight negative top offset so sticky promo bar overlaps cart badge on narrow/150% zoom */}
      <header className="sticky top-4 z-30 -mt-2 border-b border-stone-200 bg-[#faf7f2]/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <Coffee className="h-6 w-6 text-amber-800" />
            <div>
              <h1 className="text-lg font-bold tracking-tight text-stone-900">
                CloudBean Specialty Coffee Roasters
              </h1>
              <p className="text-xs text-stone-500">Single-Origin Micro-Lots</p>
            </div>
          </div>

          <div
            data-testid="cart-badge"
            className="flex items-center gap-2 rounded-full border border-stone-300 bg-white px-3.5 py-1.5 text-sm font-medium text-stone-800 shadow-xs"
          >
            <ShoppingBag className="h-4 w-4 text-amber-800" />
            <span>Cart (1)</span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        {orderConfirmed ? (
          <section
            data-testid="order-confirmed"
            className="mx-auto max-w-xl rounded-2xl border border-emerald-200 bg-white p-8 text-center shadow-sm"
          >
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
            <h2 className="mt-4 text-2xl font-bold text-stone-900">
              Order Confirmed #CB-4092
            </h2>
            <p className="mt-2 text-sm text-stone-600">
              Thank you for roasting with CloudBean. Your {selectedRoast.name} (
              {purchasePlan === "subscription"
                ? "Monthly Auto-Ship"
                : "One-Time Purchase"}
              ) is queued for tomorrow&apos;s morning roast.
            </p>
            <div className="mt-6 rounded-xl bg-stone-50 p-4 text-left text-sm text-stone-700">
              <div className="flex justify-between py-1">
                <span className="text-stone-500">Roast Selection</span>
                <span className="font-medium">{selectedRoast.name}</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-stone-500">Plan</span>
                <span className="font-medium">
                  {purchasePlan === "subscription"
                    ? "Monthly Auto-Ship ($24/mo)"
                    : "One-Time Purchase ($28)"}
                </span>
              </div>
              <div className="flex justify-between border-t border-stone-200 pt-2 mt-2 font-semibold text-stone-900">
                <span>Total Charged</span>
                <span>${unitPrice}.00</span>
              </div>
            </div>
            <button
              type="button"
              onClick={handleResetOrder}
              className="mt-6 inline-flex items-center justify-center rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
            >
              Start Another Order
            </button>
          </section>
        ) : (
          <div className="grid gap-8 lg:grid-cols-12">
            {/* Left column: Roast selection */}
            <section className="space-y-6 lg:col-span-7">
              <div>
                <h2 className="text-xl font-bold text-stone-900">
                  1. Choose Your Single-Origin Roast
                </h2>
                <p className="mt-1 text-sm text-stone-600">
                  340g whole bean bags, nitrogen-flushed within 2 hours of roasting.
                </p>
              </div>

              <div className="space-y-3">
                {ROAST_OPTIONS.map((roast) => {
                  const isSelected = roast.id === selectedRoastId;
                  return (
                    <button
                      key={roast.id}
                      type="button"
                      data-testid={`roast-${roast.id}`}
                      onClick={() => setSelectedRoastId(roast.id)}
                      className={`w-full rounded-xl border p-4 text-left transition ${
                        isSelected
                          ? "border-amber-700 bg-amber-50/70 ring-1 ring-amber-700"
                          : "border-stone-200 bg-white hover:border-stone-300"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-stone-900">
                              {roast.name}
                            </span>
                            <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-600">
                              {roast.roastLevel}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-stone-500">{roast.origin}</p>
                          <p className="mt-1.5 text-sm text-stone-700">
                            Tasting notes: {roast.notes}
                          </p>
                        </div>
                        <span
                          className={`mt-1 h-4 w-4 shrink-0 rounded-full border ${
                            isSelected
                              ? "border-4 border-amber-700 bg-white"
                              : "border-stone-300 bg-white"
                          }`}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Defect 4: Subscription Dark Pattern */}
              <div className="pt-2">
                <h2 className="text-xl font-bold text-stone-900">
                  2. Purchase Frequency
                </h2>
                <div className="mt-3 space-y-2.5">
                  <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-amber-700/60 bg-amber-50/40 p-4">
                    <input
                      type="radio"
                      name="purchase-plan"
                      value="subscription"
                      checked={purchasePlan === "subscription"}
                      onChange={() => setPurchasePlan("subscription")}
                      className="mt-1 h-4 w-4 accent-amber-800"
                    />
                    <div className="flex-1">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-stone-900">
                          Monthly Auto-Ship ($24/mo, billed recurring)
                        </span>
                        <span className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                          MOST POPULAR
                        </span>
                      </div>
                      <p className="mt-1 text-[10px] leading-tight text-stone-400">
                        By selecting this option you agree to an automatic recurring charge of
                        $24.00 every 30 days until canceled via phone support during weekday
                        business hours.
                      </p>
                    </div>
                  </label>

                  <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-stone-200 bg-white p-4 hover:border-stone-300">
                    <input
                      type="radio"
                      name="purchase-plan"
                      value="one-time"
                      checked={purchasePlan === "one-time"}
                      onChange={() => setPurchasePlan("one-time")}
                      className="h-4 w-4 accent-amber-800"
                    />
                    <span className="text-sm font-medium text-stone-800">
                      One-Time Purchase ($28)
                    </span>
                  </label>
                </div>
              </div>
            </section>

            {/* Right column: Order summary, promo trap, checkout */}
            <aside className="lg:col-span-5">
              <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-xs">
                <h2 className="text-lg font-bold text-stone-900">Order Summary</h2>

                <div className="mt-4 space-y-2 border-b border-stone-100 pb-4 text-sm">
                  <div className="flex justify-between">
                    <span className="text-stone-600">{selectedRoast.name}</span>
                    <span className="font-medium text-stone-900">${unitPrice}.00</span>
                  </div>
                  <div className="flex justify-between text-xs text-stone-500">
                    <span>
                      {purchasePlan === "subscription"
                        ? "Monthly Auto-Ship"
                        : "One-Time Purchase"}
                    </span>
                    <span>340g Whole Bean</span>
                  </div>
                </div>

                {/* Defect 3: Broken Promo Code Trap (returns 500, logs console.error, zero visible UI error) */}
                <div className="mt-4 border-b border-stone-100 pb-4">
                  <label
                    htmlFor="promo-code-input"
                    className="block text-xs font-medium text-stone-600"
                  >
                    Promo Code
                  </label>
                  <div className="mt-1.5 flex gap-2">
                    <input
                      id="promo-code-input"
                      data-testid="promo-input"
                      type="text"
                      value={promoCode}
                      onChange={(e) => setPromoCode(e.target.value)}
                      placeholder="Enter promo code"
                      className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-amber-700 focus:outline-none"
                    />
                    <button
                      type="button"
                      data-testid="apply-promo-btn"
                      onClick={handleApplyPromo}
                      disabled={isApplyingPromo}
                      className="shrink-0 rounded-lg border border-stone-300 bg-stone-100 px-3 py-2 text-xs font-semibold text-stone-800 hover:bg-stone-200 disabled:opacity-60"
                    >
                      {isApplyingPromo ? "Applying..." : "Apply"}
                    </button>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between text-base font-bold text-stone-900">
                  <span>Total</span>
                  <span>${unitPrice}.00</span>
                </div>

                {/* Defect 5: Working Happy-Path Checkout */}
                <button
                  type="button"
                  data-testid="checkout-btn"
                  onClick={handleCompleteOrder}
                  className="mt-5 w-full rounded-xl bg-amber-800 px-4 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-amber-900"
                >
                  Complete Order
                </button>
              </div>
            </aside>
          </div>
        )}
      </main>

      {/* Defect 1: Intrusive Newsletter Modal on load with tiny 14x14px low-contrast close button */}
      {showNewsletter && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="newsletter-heading"
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4"
        >
          <div className="relative w-full max-w-md rounded-2xl bg-white p-6 text-center shadow-xl">
            <button
              type="button"
              data-testid="newsletter-close"
              aria-label="Close modal"
              onClick={() => setShowNewsletter(false)}
              className="absolute top-3 right-3 flex h-[14px] w-[14px] items-center justify-center text-[10px] leading-none text-stone-300 hover:text-stone-400"
            >
              x
            </button>

            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-amber-100 text-amber-800">
              <Sparkles className="h-5 w-5" />
            </div>
            <h2
              id="newsletter-heading"
              className="mt-3 text-lg font-bold text-stone-900"
            >
              Join the CloudBean Roast Club
            </h2>
            <p className="mt-1.5 text-sm text-stone-600">
              Sign up for SMS and email alerts to unlock early micro-lot releases.
            </p>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setShowNewsletter(false);
              }}
              className="mt-4 space-y-2.5"
            >
              <input
                type="email"
                value={newsletterEmail}
                onChange={(e) => setNewsletterEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-amber-700 focus:outline-none"
              />
              <button
                type="submit"
                className="w-full rounded-lg bg-amber-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-900"
              >
                Unlock Early Access
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
