import { CheckCircle2, Minus, Plus, Trash2, UserCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { INDIA_PINCODE_HUBS } from '../data/verifeastData';
import type {
  OrderRecord,
  PaymentMethodRecord,
  UserProfile,
  VerifiedSku,
} from '../types/verifeast';

export interface BagLineItem {
  sku: VerifiedSku;
  quantity: number;
  isSubscription: boolean;
  cadenceDays: 15 | 30 | 45;
}

interface BagDrawerProps {
  open: boolean;
  onClose: () => void;
  items: BagLineItem[];
  profile: UserProfile | null;
  paymentMethods: PaymentMethodRecord[];
  gatewayConfigured: boolean;
  onUpdateQty: (skuId: string, delta: number) => void;
  onToggleSubscription: (skuId: string) => void;
  onRemoveItem: (skuId: string) => void;
  onCreatePaymentOrder?: (amountInr: number) => Promise<{
    mode: string;
    keyId?: string;
    razorpayOrderId?: string;
    amount?: number;
  }>;
  onPlaceOrder: (payload: {
    paymentMethod: 'UPI' | 'Card' | 'COD' | 'Razorpay';
    paymentMethodId?: string;
    bengaluruPincode: string;
    razorpay?: {
      orderId: string;
      paymentId: string;
      signature: string;
    };
  }) => Promise<OrderRecord>;
  onGoToProfile: () => void;
}

const QUICK_PINS = [
  { pin: '400001', label: 'Mumbai' },
  { pin: '110001', label: 'New Delhi' },
  { pin: '560038', label: 'Bengaluru' },
  { pin: '500033', label: 'Hyderabad' },
  { pin: '600004', label: 'Chennai' },
];

function loadRazorpayCheckout(): Promise<boolean> {
  return new Promise((resolve) => {
    if (
      typeof window !== 'undefined' &&
      (window as unknown as { Razorpay?: unknown }).Razorpay
    ) {
      resolve(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export function BagDrawer({
  open,
  onClose,
  items,
  profile,
  paymentMethods,
  gatewayConfigured,
  onUpdateQty,
  onToggleSubscription,
  onRemoveItem,
  onCreatePaymentOrder,
  onPlaceOrder,
  onGoToProfile,
}: BagDrawerProps) {
  const [pincode, setPincode] = useState(profile?.defaultPincode || '');
  const defaultPm =
    paymentMethods.find((m) => m.isDefault) || paymentMethods[0];
  const [selectedMethodId, setSelectedMethodId] = useState<string>(
    defaultPm?.methodId || ''
  );
  const [paymentMethod, setPaymentMethod] = useState<
    'UPI' | 'Card' | 'COD' | 'Razorpay'
  >(gatewayConfigured ? defaultPm?.type || 'UPI' : 'COD');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmedOrder, setConfirmedOrder] = useState<OrderRecord | null>(
    null
  );

  useEffect(() => {
    if (!profile) {
      setPincode('');
      setSelectedMethodId('');
      setPaymentMethod(gatewayConfigured ? 'UPI' : 'COD');
      setConfirmedOrder(null);
      return;
    }
    if (open && profile.defaultPincode) {
      setPincode(profile.defaultPincode);
    }
  }, [open, profile]);

  useEffect(() => {
    // Without a live payment gateway only Cash on Delivery can be placed.
    if (!gatewayConfigured) {
      if (paymentMethod !== 'COD') setPaymentMethod('COD');
      if (selectedMethodId) setSelectedMethodId('');
      return;
    }
    if (defaultPm && !selectedMethodId && paymentMethod !== 'COD') {
      setSelectedMethodId(defaultPm.methodId);
      setPaymentMethod(defaultPm.type);
    }
  }, [defaultPm, selectedMethodId, paymentMethod, gatewayConfigured]);

  if (!open) return null;

  const subtotal = items.reduce((sum, line) => {
    const unit = line.isSubscription
      ? Math.round(
          line.sku.priceInr * (1 - line.sku.subscriptionDiscountPct / 100)
        )
      : line.sku.priceInr;
    return sum + unit * line.quantity;
  }, 0);

  const deliveryFee = subtotal === 0 || subtotal >= 999 ? 0 : 49;
  const total = subtotal + deliveryFee;
  const isValidPin = /^[1-9]\d{5}$/.test(pincode.trim());
  const neighbourhood =
    INDIA_PINCODE_HUBS[pincode.trim()] ??
    (isValidPin ? `Pincode ${pincode.trim()}` : null);

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) {
      onClose();
      onGoToProfile();
      return;
    }
    if (!isValidPin) {
      setError('Enter a valid 6-digit Indian delivery pincode.');
      return;
    }
    if (paymentMethod !== 'COD' && !gatewayConfigured) {
      setError('Online payments are not enabled yet. Please choose Cash on Delivery.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      if (paymentMethod !== 'COD' && gatewayConfigured) {
        const initData = onCreatePaymentOrder
          ? await onCreatePaymentOrder(total)
          : await (async () => {
              const initRes = await fetch('/api/payments/create-order', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ amountInr: total }),
              });
              const data = await initRes.json();
              if (!initRes.ok) {
                throw new Error(data.error || 'Could not initialize payment.');
              }
              return data;
            })();

        if (initData.mode === 'razorpay' && initData.razorpayOrderId) {
          const loaded = await loadRazorpayCheckout();
          const RazorpayCtor = (
            window as unknown as {
              Razorpay?: new (opts: Record<string, unknown>) => {
                open: () => void;
              };
            }
          ).Razorpay;

          if (!loaded || !RazorpayCtor) {
            throw new Error(
              'Razorpay checkout script could not load. Check network or select COD.'
            );
          }

          const razorpayResponse = await new Promise<{
            razorpay_order_id: string;
            razorpay_payment_id: string;
            razorpay_signature: string;
          }>((resolve, reject) => {
            const rzp = new RazorpayCtor({
              key: initData.keyId,
              amount: initData.amount,
              currency: 'INR',
              name: 'Verifeast',
              description: 'Verified Batch Order',
              order_id: initData.razorpayOrderId,
              prefill: {
                name: profile.fullName,
                email: profile.email,
                contact: profile.phone,
              },
              handler: (resp: {
                razorpay_order_id: string;
                razorpay_payment_id: string;
                razorpay_signature: string;
              }) => resolve(resp),
              modal: {
                ondismiss: () =>
                  reject(new Error('Payment cancelled before completion.')),
              },
            });
            rzp.open();
          });

          const order = await onPlaceOrder({
            paymentMethod: 'Razorpay',
            paymentMethodId: selectedMethodId || undefined,
            bengaluruPincode: pincode.trim(),
            razorpay: {
              orderId: razorpayResponse.razorpay_order_id,
              paymentId: razorpayResponse.razorpay_payment_id,
              signature: razorpayResponse.razorpay_signature,
            },
          });
          setConfirmedOrder(order);
          return;
        }
      }

      const order = await onPlaceOrder({
        paymentMethod,
        paymentMethodId:
          paymentMethod === 'COD' ? undefined : selectedMethodId || undefined,
        bengaluruPincode: pincode.trim(),
      });
      setConfirmedOrder(order);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to complete checkout.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    setConfirmedOrder(null);
    setError(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#171D1A]/50 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Shopping Bag and Checkout"
    >
      <div className="w-full max-w-lg bg-[#FAF8F4] h-full flex flex-col border-l border-[#E2DDD3]">
        <div className="px-6 py-4 border-b border-[#E2DDD3] flex items-center justify-between bg-[#FAF8F4]">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#171D1A]">
              {confirmedOrder ? 'Order Confirmed' : 'Your Verified Bag'}
            </h2>
            <p className="text-xs text-[#5A625D]">
              Batch ID, packing date &amp; best-before shown before payment
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close bag"
            className="p-2 bg-white border border-[#E2DDD3] rounded-md text-[#5A625D] hover:text-[#171D1A] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {confirmedOrder ? (
            <div className="space-y-6">
              <div className="bg-white border border-[#E2DDD3] rounded-xl p-6 space-y-3">
                <div className="flex items-center gap-2 text-[#112E24]">
                  <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                  <span className="font-mono text-sm font-semibold tabular-nums">
                    {confirmedOrder.orderId}
                  </span>
                </div>
                <h3 className="font-display text-2xl font-semibold text-[#171D1A]">
                  Batch-locked for dispatch
                </h3>
                <p className="text-sm text-[#5A625D]">
                  Delivering to {confirmedOrder.neighbourhood} (
                  {confirmedOrder.bengaluruPincode}) ·{' '}
                  {confirmedOrder.deliverySlot}.
                </p>
                {confirmedOrder.paymentRef && (
                  <p className="font-mono text-xs text-[#5A625D] tabular-nums">
                    Payment Ref: {confirmedOrder.paymentRef}
                  </p>
                )}
                <div className="pt-3 border-t border-[#E2DDD3] divide-y divide-[#E2DDD3] text-xs">
                  {confirmedOrder.items.map((item, idx) => (
                    <div key={idx} className="py-2.5 space-y-0.5">
                      <div className="flex justify-between font-semibold text-[#171D1A]">
                        <span>
                          {item.quantity}× {item.name}
                        </span>
                        <span className="font-mono tabular-nums">
                          ₹
                          {(
                            item.unitPriceInr * item.quantity
                          ).toLocaleString('en-IN')}
                        </span>
                      </div>
                      <p className="font-mono text-[#5A625D] tabular-nums">
                        Batch {item.batchId} · Packed {item.packingDate} · Best
                        before {item.bestBeforeDate}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  handleClose();
                  onGoToProfile();
                }}
                className="w-full py-3 px-4 bg-[#112E24] hover:bg-[#0A2018] text-[#FAF8F4] text-sm font-semibold rounded-full cursor-pointer"
              >
                View Jars, Subscriptions &amp; Ledger in Profile
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="bg-white border border-[#E2DDD3] rounded-xl p-8 text-center space-y-2">
              <p className="text-sm font-semibold text-[#171D1A]">
                Your Verifeast bag is empty
              </p>
              <p className="text-xs text-[#5A625D]">
                Add any lab-cleared batch from the storefront to inspect packing
                and best-before dates before checkout.
              </p>
            </div>
          ) : (
            <form id="checkout-form" onSubmit={handleCheckout} className="space-y-6">
              {!profile && (
                <div className="p-4 rounded-xl bg-[#F5F2EB] border border-[#E2DDD3] flex items-center justify-between gap-3 text-xs">
                  <div className="space-y-0.5">
                    <p className="font-semibold text-[#2B151B] inline-flex items-center gap-1.5">
                      <UserCheck className="w-3.5 h-3.5 text-[#112E24]" aria-hidden="true" />
                      Sign in required to place order
                    </p>
                    <p className="text-[#5A625D]">
                      Sign in or create your profile to lock this batch to your account.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      handleClose();
                      onGoToProfile();
                    }}
                    className="px-3.5 py-2 bg-[#112E24] text-[#FAF8F4] font-semibold rounded-full whitespace-nowrap cursor-pointer shrink-0"
                  >
                    Open Profile
                  </button>
                </div>
              )}

              {/* Line items with freshness before pay */}
              <div className="space-y-3">
                {items.map((line) => {
                  const unitPrice = line.isSubscription
                    ? Math.round(
                        line.sku.priceInr *
                          (1 - line.sku.subscriptionDiscountPct / 100)
                      )
                    : line.sku.priceInr;
                  return (
                    <div
                      key={line.sku.id}
                      className="bg-white border border-[#E2DDD3] rounded-xl p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="text-sm font-semibold text-[#171D1A]">
                            {line.sku.name}
                          </h3>
                          <p className="text-xs text-[#5A625D]">
                            {line.sku.weight}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemoveItem(line.sku.id)}
                          aria-label={`Remove ${line.sku.name}`}
                          className="p-1 text-[#5A625D] hover:text-[#A62117] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>

                      <div className="p-2.5 bg-[#F5F2EB] border border-[#E2DDD3] rounded-lg font-mono text-[11px] text-[#171D1A] tabular-nums">
                        Batch {line.sku.activeBatchId} · Packed{' '}
                        {line.sku.packingDate} · Best before{' '}
                        {line.sku.bestBeforeDate}
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <div className="inline-flex items-center border border-[#E2DDD3] rounded-md bg-[#FAF8F4]">
                            <button
                              type="button"
                              onClick={() => onUpdateQty(line.sku.id, -1)}
                              aria-label="Decrease quantity"
                              className="p-1.5 text-[#171D1A] cursor-pointer"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="px-2.5 font-mono text-xs font-semibold tabular-nums">
                              {line.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => onUpdateQty(line.sku.id, 1)}
                              aria-label="Increase quantity"
                              className="p-1.5 text-[#171D1A] cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => onToggleSubscription(line.sku.id)}
                            className={`px-2.5 py-1.5 text-[11px] font-medium rounded-md border cursor-pointer ${
                              line.isSubscription
                                ? 'bg-[#112E24] text-[#FAF8F4] border-[#112E24]'
                                : 'bg-white text-[#5A625D] border-[#E2DDD3]'
                            }`}
                          >
                            {line.isSubscription
                              ? `Refill every ${line.cadenceDays}d (-${line.sku.subscriptionDiscountPct}%)`
                              : `Switch to Refill (-${line.sku.subscriptionDiscountPct}%)`}
                          </button>
                        </div>

                        <span className="font-mono text-sm font-semibold text-[#171D1A] tabular-nums">
                          ₹{(unitPrice * line.quantity).toLocaleString('en-IN')}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Delivery Pincode */}
              <div className="bg-white border border-[#E2DDD3] rounded-xl p-4 space-y-3">
                <label
                  htmlFor="delivery-pincode"
                  className="text-xs font-semibold text-[#171D1A] block"
                >
                  Delivery Pincode (India)
                </label>
                <input
                  id="delivery-pincode"
                  type="text"
                  maxLength={6}
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value)}
                  className="w-full px-3 py-2 font-mono text-sm bg-[#FAF8F4] border border-[#E2DDD3] rounded-lg text-[#171D1A] tabular-nums"
                />
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_PINS.map((q) => (
                    <button
                      key={q.pin}
                      type="button"
                      onClick={() => setPincode(q.pin)}
                      className={`px-2.5 py-1 text-[11px] rounded-md border cursor-pointer ${
                        pincode === q.pin
                          ? 'bg-[#F5F2EB] border-[#112E24] text-[#112E24] font-semibold'
                          : 'bg-white border-[#E2DDD3] text-[#5A625D]'
                      }`}
                    >
                      {q.label} ({q.pin})
                    </button>
                  ))}
                </div>
                {neighbourhood ? (
                  <p className="text-xs text-[#112E24]">
                    Delivering to {neighbourhood} · Sealed batch dispatch
                  </p>
                ) : (
                  <p className="text-xs text-[#A62117]">
                    Enter a valid 6-digit Indian pincode.
                  </p>
                )}
              </div>

              {/* Saved Wallet + Payment Method */}
              <div className="bg-white border border-[#E2DDD3] rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#171D1A]">
                    Payment Method
                  </span>
                  <span className="text-[#5A625D]">
                    {gatewayConfigured ? 'Razorpay Live' : 'Cash on Delivery only'}
                  </span>
                </div>

                {paymentMethods.length > 0 && (
                  <div className="space-y-1.5">
                    {paymentMethods.map((pm) => {
                      const active =
                        paymentMethod !== 'COD' &&
                        selectedMethodId === pm.methodId;
                      return (
                        <button
                          key={pm.methodId}
                          type="button"
                          disabled={!gatewayConfigured}
                          onClick={() => {
                            setSelectedMethodId(pm.methodId);
                            setPaymentMethod(pm.type);
                          }}
                          className={`w-full text-left px-3 py-2 text-xs rounded-lg border flex items-center justify-between cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                            active
                              ? 'bg-[#F5F2EB] border-[#112E24] text-[#112E24] font-semibold'
                              : 'bg-[#FAF8F4] border-[#E2DDD3] text-[#171D1A]'
                          }`}
                        >
                          <span>{pm.label}</span>
                          <span className="font-mono tabular-nums text-[11px]">
                            {pm.type === 'UPI'
                              ? pm.upiId
                              : `•••• ${pm.cardLast4}`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2">
                  {(['UPI', 'Card', 'COD'] as const).map((method) => (
                    <button
                      key={method}
                      type="button"
                      disabled={method !== 'COD' && !gatewayConfigured}
                      title={
                        method !== 'COD' && !gatewayConfigured
                          ? 'Online payments are not enabled yet'
                          : undefined
                      }
                      onClick={() => {
                        setPaymentMethod(method);
                        if (method === 'COD') setSelectedMethodId('');
                      }}
                      className={`py-2 px-3 text-xs font-semibold rounded-lg border cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        paymentMethod === method &&
                        (method === 'COD' || !selectedMethodId)
                          ? 'bg-[#112E24] text-[#FAF8F4] border-[#112E24]'
                          : 'bg-[#FAF8F4] text-[#171D1A] border-[#E2DDD3]'
                      }`}
                    >
                      {method === 'COD' ? 'Cash on Delivery' : method}
                    </button>
                  ))}
                </div>
              </div>

              {error && (
                <p role="alert" className="text-xs font-medium text-[#A62117]">
                  {error}
                </p>
              )}
            </form>
          )}
        </div>

        {!confirmedOrder && items.length > 0 && (
          <div className="p-6 border-t border-[#E2DDD3] bg-white space-y-4">
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between text-[#5A625D]">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">
                  ₹{subtotal.toLocaleString('en-IN')}
                </span>
              </div>
              <div className="flex justify-between text-[#5A625D]">
                <span>Insured Batch Delivery (Free ≥ ₹999)</span>
                <span className="font-mono tabular-nums">
                  {deliveryFee === 0 ? 'Free' : `₹${deliveryFee}`}
                </span>
              </div>
              <div className="flex justify-between text-sm font-semibold text-[#171D1A] pt-2 border-t border-[#E2DDD3]">
                <span>Total</span>
                <span className="font-mono tabular-nums">
                  ₹{total.toLocaleString('en-IN')}
                </span>
              </div>
            </div>

            {profile ? (
              <button
                type="submit"
                form="checkout-form"
                disabled={submitting || !isValidPin}
                className="w-full py-3 px-4 bg-[#112E24] hover:bg-[#0A2018] text-[#FAF8F4] text-sm font-semibold rounded-full transition-colors cursor-pointer disabled:opacity-50"
              >
                {submitting
                  ? 'Locking Verified Batches…'
                  : `Pay ₹${total.toLocaleString('en-IN')} · Confirm Batch Order`}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  onGoToProfile();
                }}
                className="w-full py-3 px-4 bg-[#112E24] hover:bg-[#0A2018] text-[#FAF8F4] text-sm font-semibold rounded-full transition-colors cursor-pointer"
              >
                Sign In in Profile to Checkout
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
