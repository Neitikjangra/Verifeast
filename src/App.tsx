import { CheckCircle2, FlaskConical, QrCode, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { VERIFEAST_LOGO_URL } from './data/verifeastData';
import { BagDrawer, type BagLineItem } from './components/BagDrawer';
import { PublicQrContext } from './components/BatchQrCode';
import { Header, type AppView } from './components/Header';
import { LabReportModal } from './components/LabReportModal';
import { PantryPassportSection } from './components/PantryPassportSection';
import { PoliciesModal, type PolicyTab } from './components/PoliciesModal';
import { ProductDetailModal } from './components/ProductDetailModal';
import { ProfileSection } from './components/ProfileSection';
import { StorefrontSection } from './components/StorefrontSection';
import { VerifeastIndexSection } from './components/VerifeastIndexSection';
import { getBrowserSupabase } from './lib/supabaseClient';
import { computeLiveTrustMetrics } from './utils/trustMetrics';
import type {
  ComplaintRecord,
  DatasetSyncStatus,
  ExternalRecallRecord,
  FailWallEntry,
  FoodCategory,
  IndexEntry,
  LabReportRecord,
  LiveFssaiAlert,
  OrderRecord,
  PantryItem,
  PaymentMethodRecord,
  RecallNotice,
  ScanAnalysisResult,
  SubscriptionRecord,
  TransactionRecord,
  UserProfile,
  VerdictStatus,
  VerifiedSku,
} from './types/verifeast';

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('shop');
  const [bootstrapped, setBootstrapped] = useState(false);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [operatorToken, setOperatorToken] = useState<string | null>(null);
  const lastSyncRef = useRef<number>(0);

  const [skus, setSkus] = useState<VerifiedSku[]>([]);
  const [indexEntries, setIndexEntries] = useState<IndexEntry[]>([]);
  const [failWallEntries, setFailWallEntries] = useState<FailWallEntry[]>([]);
  const [recalls, setRecalls] = useState<RecallNotice[]>([]);
  const [pantry, setPantry] = useState<PantryItem[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodRecord[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [liveAlerts, setLiveAlerts] = useState<LiveFssaiAlert[]>([]);
  const [externalRecalls, setExternalRecalls] = useState<ExternalRecallRecord[]>([]);
  const [datasetSyncStatus, setDatasetSyncStatus] = useState<DatasetSyncStatus[]>([]);
  const [complaints, setComplaints] = useState<ComplaintRecord[]>([]);
  const [publicAppUrl, setPublicAppUrl] = useState<string | undefined>(undefined);
  const [gatewayConfigured, setGatewayConfigured] = useState(false);

  const [selectedSku, setSelectedSku] = useState<VerifiedSku | null>(null);
  const [activeLabReport, setActiveLabReport] = useState<{
    report: LabReportRecord;
    altSku?: VerifiedSku;
  } | null>(null);
  const [activePolicyTab, setActivePolicyTab] = useState<PolicyTab | null>(null);
  const [bagOpen, setBagOpen] = useState(false);
  const [bagItems, setBagItems] = useState<BagLineItem[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3400);
  }, []);

  const applyBootstrapPayload = useCallback((data: Record<string, unknown>) => {
    if (Array.isArray(data.skus)) setSkus(data.skus as VerifiedSku[]);
    if (Array.isArray(data.index)) setIndexEntries(data.index as IndexEntry[]);
    if (Array.isArray(data.failWall))
      setFailWallEntries(data.failWall as FailWallEntry[]);
    if (Array.isArray(data.recalls)) setRecalls(data.recalls as RecallNotice[]);
    if (Array.isArray(data.pantry)) setPantry(data.pantry as PantryItem[]);
    if (Array.isArray(data.orders)) setOrders(data.orders as OrderRecord[]);
    if (Array.isArray(data.subscriptions))
      setSubscriptions(data.subscriptions as SubscriptionRecord[]);
    if ('profile' in data) {
      setProfile((data.profile as UserProfile | null) ?? null);
    }
    if (Array.isArray(data.paymentMethods)) {
      setPaymentMethods(data.paymentMethods as PaymentMethodRecord[]);
    }
    if (Array.isArray(data.transactions)) {
      setTransactions(data.transactions as TransactionRecord[]);
    }
    if (Array.isArray(data.liveAlerts)) {
      setLiveAlerts(data.liveAlerts as LiveFssaiAlert[]);
    }
    if (Array.isArray(data.externalRecalls)) {
      setExternalRecalls(data.externalRecalls as ExternalRecallRecord[]);
    }
    if (Array.isArray(data.datasetSyncStatus)) {
      setDatasetSyncStatus(data.datasetSyncStatus as DatasetSyncStatus[]);
    }
    if (Array.isArray(data.complaints)) {
      setComplaints(data.complaints as ComplaintRecord[]);
    }
    if (typeof data.publicAppUrl === 'string' && data.publicAppUrl.trim()) {
      setPublicAppUrl(data.publicAppUrl);
    }
    if (typeof data.gatewayConfigured === 'boolean') {
      setGatewayConfigured(data.gatewayConfigured);
    }
  }, []);

  const authHeaders = useCallback(
    (extra?: Record<string, string>) => {
      const headers: Record<string, string> = { ...(extra ?? {}) };
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }
      return headers;
    },
    [authToken]
  );

  const fetchBootstrap = useCallback(async () => {
    setBootstrapError(null);
    try {
      const res = await fetch('/api/bootstrap', { headers: authHeaders() });
      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        throw new Error(errBody?.error || 'Could not load Verifeast live database.');
      }
      const payload = (await res.json()) as Record<string, unknown>;
      applyBootstrapPayload(payload);
      lastSyncRef.current = Date.now();
      if (authToken && !payload.profile) {
        setAuthToken(null);
      }
    } catch (err) {
      setBootstrapError(
        err instanceof Error
          ? err.message
          : 'Unable to reach Verifeast live registry.'
      );
    } finally {
      setBootstrapped(true);
    }
  }, [applyBootstrapPayload, authHeaders, authToken]);

  useEffect(() => {
    void fetchBootstrap();
  }, [fetchBootstrap]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastSyncRef.current < 30_000) return;
      void fetchBootstrap();
    };
    document.addEventListener('visibilitychange', onVisibility);

    // Live refresh fallback: re-sync the registry every 60s while the tab is
    // visible, so data stays current even where Supabase Realtime isn't enabled.
    const pollTimer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastSyncRef.current < 55_000) return;
      void fetchBootstrap();
    }, 60_000);

    const sb = getBrowserSupabase();
    const channel = sb
      ? sb
          .channel('verifeast-live-updates')
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'verified_skus' },
            () => void fetchBootstrap()
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'lab_reports' },
            () => void fetchBootstrap()
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'fail_wall' },
            () => void fetchBootstrap()
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'recalls' },
            () => void fetchBootstrap()
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'live_fssai_alerts' },
            () => void fetchBootstrap()
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'external_recalls' },
            () => void fetchBootstrap()
          )
          .subscribe()
      : null;

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(pollTimer);
      if (sb && channel) {
        void sb.removeChannel(channel);
      }
    };
  }, [fetchBootstrap]);

  const handleVerifyCode = useCallback(
    async (verifyCode: string) => {
      const trimmed = verifyCode.trim();
      if (!trimmed) return;
      try {
        const res = await fetch(`/api/verify/${encodeURIComponent(trimmed)}`);
        if (!res.ok) {
          showToast('Verification code not found in live registry');
          return;
        }
        const data = (await res.json()) as {
          matchedSku?: VerifiedSku;
          matchedReport?: LabReportRecord;
          matchedRecall?: RecallNotice;
        };
        if (data.matchedSku) {
          setActiveLabReport(null);
          setActivePolicyTab(null);
          setSelectedSku(data.matchedSku);
          showToast(`QR Verified: ${data.matchedSku.shortTitle}`);
        } else if (data.matchedReport) {
          setSelectedSku(null);
          setActivePolicyTab(null);
          setActiveLabReport({ report: data.matchedReport });
          showToast(`QR Verified: Report ${data.matchedReport.reportId}`);
        } else if (data.matchedRecall) {
          setActiveView('failwall');
          showToast(`Recall Alert matched for ${data.matchedRecall.batchId}`);
        } else {
          showToast('Verification code not found in live registry');
        }
      } catch {
        showToast('Could not verify batch code right now');
      }
    },
    [showToast]
  );

  // Resolve live QR verification links (/?verify=CODE, /product/CODE, or /verify/CODE)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const queryVerify = params.get('verify')?.trim();
    const pathMatch = /^\/(?:product|verify)\/([^/?#]+)/i.exec(
      window.location.pathname
    );
    const pathCode = pathMatch ? decodeURIComponent(pathMatch[1]).trim() : '';
    const verifyCode = queryVerify || pathCode;
    if (!verifyCode) return;

    void handleVerifyCode(verifyCode);
  }, [handleVerifyCode]);

  const handleAddToBag = (
    sku: VerifiedSku,
    options?: { isSubscription: boolean; cadenceDays: 15 | 30 | 45 }
  ) => {
    setBagItems((prev) => {
      const existing = prev.find((i) => i.sku.id === sku.id);
      if (existing) {
        return prev.map((i) =>
          i.sku.id === sku.id ? { ...i, quantity: i.quantity + 1 } : i
        );
      }
      return [
        ...prev,
        {
          sku,
          quantity: 1,
          isSubscription: options?.isSubscription ?? false,
          cadenceDays: options?.cadenceDays ?? sku.recommendedCadenceDays,
        },
      ];
    });
    showToast(`Added Batch ${sku.activeBatchId} (${sku.shortTitle}) to Bag`);
  };

  const handleUpdateQty = (skuId: string, delta: number) => {
    setBagItems((prev) =>
      prev
        .map((item) =>
          item.sku.id === skuId
            ? { ...item, quantity: item.quantity + delta }
            : item
        )
        .filter((item) => item.quantity > 0)
    );
  };

  const handleToggleBagSubscription = (skuId: string) => {
    setBagItems((prev) =>
      prev.map((item) =>
        item.sku.id === skuId
          ? { ...item, isSubscription: !item.isSubscription }
          : item
      )
    );
  };

  const handleRemoveBagItem = (skuId: string) => {
    setBagItems((prev) => prev.filter((item) => item.sku.id !== skuId));
  };

  const handlePlaceOrder = async ({
    paymentMethod,
    paymentMethodId,
    bengaluruPincode,
    razorpay,
  }: {
    paymentMethod: 'UPI' | 'Card' | 'COD' | 'Razorpay';
    paymentMethodId?: string;
    bengaluruPincode: string;
    razorpay?: {
      orderId: string;
      paymentId: string;
      signature: string;
    };
  }): Promise<OrderRecord> => {
    const response = await fetch('/api/orders', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        items: bagItems.map((line) => ({
          skuId: line.sku.id,
          quantity: line.quantity,
          isSubscription: line.isSubscription,
          cadenceDays: line.cadenceDays,
        })),
        paymentMethod,
        paymentMethodId,
        bengaluruPincode,
        razorpay,
      }),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || 'Checkout failed.');
    }
    setOrders(data.orders);
    setPantry(data.pantry);
    setSubscriptions(data.subscriptions);
    if (Array.isArray(data.transactions)) {
      setTransactions(data.transactions);
    }
    setBagItems([]);
    return data.order as OrderRecord;
  };

  const handleCreatePaymentOrder = async (amountInr: number) => {
    const response = await fetch('/api/payments/create-order', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ amountInr }),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || 'Could not initialize payment.');
    }
    return data as {
      mode: string;
      keyId?: string;
      razorpayOrderId?: string;
      amount?: number;
    };
  };

  const handleSaveToPantry = async (result: ScanAnalysisResult) => {
    if (!profile) {
      showToast('Sign in on Profile to save jars to your pantry');
      setActiveView('profile');
      throw new Error('Sign in on Profile to save this jar to your personal pantry.');
    }
    const response = await fetch('/api/pantry', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        brandName: result.extracted.brandName,
        productName: result.extracted.productName,
        barcode: result.extracted.barcode,
        category: result.extracted.category,
        batchId: result.extracted.batchId,
        fssaiLicense: result.extracted.fssaiLicense,
        packingDate: result.extracted.packingDate,
        bestBeforeDate: result.extracted.bestBeforeDate,
        source:
          result.extracted.confidenceNote.includes('Open Food Facts')
            ? 'Barcode Lookup'
            : 'Scanned',
        verdict: result.verdict,
        summaryFinding: result.summaryFinding,
        matchedSkuId:
          result.verdict === 'Verified Pass'
            ? result.alternativeSkus[0]?.id
            : undefined,
        matchedReportId: result.matchedLabReport?.reportId,
        recallId: result.recallHistory[0]?.recallId,
      }),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || 'Could not save jar to your pantry.');
    }
    if (Array.isArray(data.pantry)) {
      setPantry(data.pantry);
      showToast(
        result.recallHistory.length > 0
          ? 'Saved to Profile — Recall Radar alert active'
          : 'Jar saved to your Profile pantry'
      );
    }
  };

  const handleDeletePantryItem = async (pantryItemId: string) => {
    const response = await fetch(`/api/pantry/${pantryItemId}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    const data = await response.json();
    if (response.ok && Array.isArray(data.pantry)) {
      setPantry(data.pantry);
    }
  };

  const handleClaimRecallRefund = async (pantryItemId: string) => {
    const response = await fetch('/api/recalls/claim', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ pantryItemId }),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || 'Could not process recall refund.');
    }
    if (Array.isArray(data.pantry)) setPantry(data.pantry);
    if (Array.isArray(data.transactions)) setTransactions(data.transactions);
    showToast(
      typeof data.message === 'string' && data.message
        ? data.message
        : `Refund claim of ₹${data.refundAmountInr} recorded`
    );
  };

  const handleUpdateSubscription = async (
    subId: string,
    action: 'skip' | 'pause' | 'resume' | 'cancel' | 'cadence' | 'payment',
    options?: { cadenceDays?: 15 | 30 | 45; paymentMethodId?: string }
  ) => {
    const response = await fetch(`/api/subscriptions/${subId}`, {
      method: 'PATCH',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        action,
        cadenceDays: options?.cadenceDays,
        paymentMethodId: options?.paymentMethodId,
      }),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || 'Could not update subscription.');
    }
    if (Array.isArray(data.subscriptions)) {
      setSubscriptions(data.subscriptions);
      showToast('Subscription updated');
    }
  };

  const handleAddPaymentMethod = async (payload: {
    type: 'UPI' | 'Card';
    label: string;
    upiId?: string;
    cardLast4?: string;
    cardNetwork?: string;
    cardExpiry?: string;
    isDefault: boolean;
  }) => {
    const res = await fetch('/api/payment-methods', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not save payment method.');
    setPaymentMethods(data.paymentMethods);
  };

  const handleSetDefaultPaymentMethod = async (methodId: string) => {
    const res = await fetch(`/api/payment-methods/${methodId}/default`, {
      method: 'PATCH',
      headers: authHeaders(),
    });
    const data = await res.json();
    if (res.ok && Array.isArray(data.paymentMethods)) {
      setPaymentMethods(data.paymentMethods);
      showToast('Default payment method updated');
    }
  };

  const handleDeletePaymentMethod = async (methodId: string) => {
    const res = await fetch(`/api/payment-methods/${methodId}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    const data = await res.json();
    if (res.ok && Array.isArray(data.paymentMethods)) {
      setPaymentMethods(data.paymentMethods);
    }
  };

  const handleUpdateProfile = async (payload: {
    fullName: string;
    phone: string;
    householdSize: number;
    defaultPincode: string;
    defaultAddress: string;
    recallAlertsEmail: boolean;
    recallAlertsSms: boolean;
  }) => {
    const res = await fetch('/api/profile', {
      method: 'PATCH',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not update profile.');
    setProfile(data.profile);
    showToast('Household profile saved');
  };

  const handleAuthLogin = async (email: string, password: string) => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Sign-in failed.');
    setAuthToken(data.token ?? null);
    applyBootstrapPayload(data as Record<string, unknown>);
  };

  const handleAuthRegister = async (payload: {
    fullName: string;
    email: string;
    phone: string;
    password: string;
    defaultPincode: string;
    defaultAddress: string;
  }) => {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Registration failed.');
    setAuthToken(data.token ?? null);
    applyBootstrapPayload(data as Record<string, unknown>);
  };

  const handleAuthLogout = async () => {
    const res = await fetch('/api/auth/logout', {
      method: 'POST',
      headers: authHeaders(),
    });
    const data = await res.json().catch(() => null);
    setAuthToken(null);
    setProfile(null);
    setPantry([]);
    setOrders([]);
    setSubscriptions([]);
    setPaymentMethods([]);
    setTransactions([]);
    setComplaints([]);
    if (res.ok && data) applyBootstrapPayload(data as Record<string, unknown>);
    showToast('Signed out');
  };

  const handlePublishLabReport = async (payload: {
    brandName: string;
    productName: string;
    barcode: string;
    category: FoodCategory;
    batchId: string;
    nablLab: string;
    nablCertNo: string;
    verdict: VerdictStatus;
    fssaiLicense: string;
    adulterant: string;
    measuredReading: string;
    legalLimit: string;
    summaryFinding: string;
    safeAlternativeSkuId: string;
  }) => {
    const res = await fetch('/api/operator/publish-report', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(operatorToken ? { 'x-operator-token': operatorToken } : {}),
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to publish report.');
    if (Array.isArray(data.index)) setIndexEntries(data.index);
    if (Array.isArray(data.failWall)) setFailWallEntries(data.failWall);
    showToast('Published lab report to live database');
  };

  const handleIssueRecall = async (payload: {
    batchId: string;
    brandName: string;
    productName: string;
    category: FoodCategory;
    reason: string;
    refundAmountInr: number;
  }) => {
    const res = await fetch('/api/operator/issue-recall', {
      method: 'POST',
      headers: authHeaders({
        'Content-Type': 'application/json',
        ...(operatorToken ? { 'x-operator-token': operatorToken } : {}),
      }),
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to issue recall.');
    if (Array.isArray(data.recalls)) setRecalls(data.recalls);
    if (Array.isArray(data.pantry)) setPantry(data.pantry);
    showToast('Batch recall issued across Recall Radar');
  };

  const handleSyncLiveAlerts = async () => {
    const [datasetsRes, fssaiRes] = await Promise.allSettled([
      fetch('/api/datasets/sync', { method: 'POST' }).then(async (r) => ({
        ok: r.ok,
        data: await r.json(),
      })),
      fetch('/api/failwall/sync-live', { method: 'POST' }).then(async (r) => ({
        ok: r.ok,
        data: await r.json(),
      })),
    ]);

    let updated = false;
    if (datasetsRes.status === 'fulfilled' && datasetsRes.value.ok) {
      const d = datasetsRes.value.data;
      if (Array.isArray(d.externalRecalls)) setExternalRecalls(d.externalRecalls);
      if (Array.isArray(d.datasetSyncStatus)) setDatasetSyncStatus(d.datasetSyncStatus);
      updated = true;
    }
    if (fssaiRes.status === 'fulfilled' && fssaiRes.value.ok) {
      const d = fssaiRes.value.data;
      if (Array.isArray(d.liveAlerts)) setLiveAlerts(d.liveAlerts);
      updated = true;
    }

    if (!updated) {
      throw new Error('Could not sync live external datasets or FSSAI alerts.');
    }
    showToast('Synced live retail registry, openFDA & FSSAI feeds');
  };

  const handleSubmitComplaint = async (payload: {
    complainantName: string;
    email: string;
    referenceCode?: string;
    issueType: string;
    description: string;
  }): Promise<ComplaintRecord> => {
    const res = await fetch('/api/complaints', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Could not submit complaint.');
    }
    const created = data.complaint as ComplaintRecord;
    setComplaints((prev) => [created, ...prev]);
    showToast(`Complaint ${created.complaintId} recorded`);
    return created;
  };

  const trustMetrics = useMemo(
    () =>
      computeLiveTrustMetrics({
        skus,
        reports: indexEntries,
        failWallEntries,
        recalls,
        externalRecalls,
      }),
    [skus, indexEntries, failWallEntries, recalls, externalRecalls]
  );

  // Quick Passport lookups come from the live registry: a mix of verdicts so
  // visitors can see a pass, a caution and a failed/recalled product.
  const passportQuickLookups = useMemo(() => {
    const withBarcode = indexEntries.filter(
      (r) => r.barcode.replace(/\D/g, '').length >= 8
    );
    const pick = (verdict: VerdictStatus, n: number) =>
      withBarcode.filter((r) => r.verdict === verdict).slice(0, n);
    return [
      ...pick('Verified Pass', 2),
      ...pick('Caution', 1),
      ...pick('Failed', 2),
    ].map((r) => {
      const code = r.barcode.replace(/\D/g, '');
      return {
        barcode: code,
        label: `${r.brandName} · ${r.productName} (${r.verdict}) · ${code}`,
      };
    });
  }, [indexEntries]);

  const bagCount = bagItems.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <PublicQrContext.Provider
      value={{ publicAppUrl, onVerifyCode: (code) => void handleVerifyCode(code) }}
    >
    <div className="min-h-screen flex flex-col bg-[#F5F2EB] text-[#171D1A]">
      <Header
        activeView={activeView}
        onNavigate={setActiveView}
        bagCount={bagCount}
        onOpenBag={() => setBagOpen(true)}
      />

      <main className="flex-1">
        {bootstrapError && (
          <div
            role="alert"
            className="max-w-[1200px] mx-auto px-4 sm:px-6 pt-4"
          >
            <div className="p-3.5 bg-[#A62117]/10 border border-[#A62117]/30 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs text-[#A62117]">
              <span>{bootstrapError}</span>
              <button
                type="button"
                onClick={() => void fetchBootstrap()}
                className="px-3.5 py-1.5 bg-[#A62117] text-white font-semibold rounded-full cursor-pointer"
              >
                Retry Connection
              </button>
            </div>
          </div>
        )}
        {!bootstrapped && skus.length === 0 ? (
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-24 text-center space-y-2">
            <p className="font-display text-2xl text-[#2B151B]">
              Loading live Verifeast registry…
            </p>
            <p className="text-xs text-[#5A625D]">
              Connecting to Verifeast NABL batch registry
            </p>
          </div>
        ) : (
          <>
            {activeView === 'shop' && (
              <StorefrontSection
                skus={skus}
                indexEntries={indexEntries}
                failWallEntries={failWallEntries}
                recalls={recalls}
                externalRecalls={externalRecalls}
                onOpenPassport={() => setActiveView('passport')}
                onOpenIndex={() => setActiveView('index')}
                onOpenFailWall={() => setActiveView('failwall')}
                onSelectSku={setSelectedSku}
                onViewLabReport={(report, altSku) =>
                  setActiveLabReport({ report, altSku })
                }
                onQuickAdd={(sku) => handleAddToBag(sku)}
              />
            )}

            {activeView === 'passport' && (
              <PantryPassportSection
                datasetSyncStatus={datasetSyncStatus}
                quickLookups={passportQuickLookups}
                onSaveToPantry={handleSaveToPantry}
                onSelectSku={setSelectedSku}
                onViewLabReport={(report, altSku) =>
                  setActiveLabReport({ report, altSku })
                }
              />
            )}

            {(activeView === 'index' || activeView === 'failwall') && (
              <VerifeastIndexSection
                mode={activeView === 'failwall' ? 'failwall' : 'index'}
                onSwitchMode={(mode) => setActiveView(mode)}
                indexEntries={indexEntries}
                failWallEntries={failWallEntries}
                liveAlerts={liveAlerts}
                externalRecalls={externalRecalls}
                datasetSyncStatus={datasetSyncStatus}
                onSyncLiveAlerts={handleSyncLiveAlerts}
                skus={skus}
                onSelectSku={setSelectedSku}
                onViewLabReport={(report, altSku) =>
                  setActiveLabReport({ report, altSku })
                }
              />
            )}

            {activeView === 'profile' && (
              <ProfileSection
                profile={profile}
                pantry={pantry}
                recalls={recalls}
                subscriptions={subscriptions}
                orders={orders}
                paymentMethods={paymentMethods}
                transactions={transactions}
                skus={skus}
                gatewayConfigured={gatewayConfigured}
                operatorToken={operatorToken}
                onSelectSku={setSelectedSku}
                onDeletePantryItem={handleDeletePantryItem}
                onClaimRecallRefund={handleClaimRecallRefund}
                onUpdateSubscription={handleUpdateSubscription}
                onAddPaymentMethod={handleAddPaymentMethod}
                onSetDefaultPaymentMethod={handleSetDefaultPaymentMethod}
                onDeletePaymentMethod={handleDeletePaymentMethod}
                onUpdateProfile={handleUpdateProfile}
                onAuthLogin={handleAuthLogin}
                onAuthRegister={handleAuthRegister}
                onAuthLogout={handleAuthLogout}
                onSetOperatorToken={setOperatorToken}
                onPublishLabReport={handlePublishLabReport}
                onIssueRecall={handleIssueRecall}
                onOpenPassport={() => setActiveView('passport')}
              />
            )}
          </>
        )}
      </main>

      {/* Deep Obsidian-Forest Footer with VeriFeast Saffron Brand Mark & Policies */}
      <footer className="bg-[#112E24] text-[#FAF8F4] mt-16">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12 space-y-10">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-12 gap-8 items-start">
            <div className="sm:col-span-2 md:col-span-4 space-y-4">
              <h2 className="font-display text-3xl font-semibold leading-tight">
                Verify Every{' '}
                <span className="italic font-normal text-[#B87333]">
                  Kitchen Staple
                </span>
              </h2>
              <p className="text-xs text-[#F5F2EB]/75 max-w-sm leading-relaxed">
                India&apos;s neutral food safety referee. Independent safety
                testing, transparent Fail Wall disclosures, and batch-locked
                verified staples.
              </p>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => setActiveView('passport')}
                  className="px-4 py-2 text-xs font-semibold bg-[#FAF8F4] text-[#112E24] rounded-full hover:bg-[#F5F2EB] cursor-pointer"
                >
                  Open Pantry Passport
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView('failwall')}
                  className="px-4 py-2 text-xs font-semibold border border-white/25 text-[#FAF8F4] rounded-full hover:border-white cursor-pointer"
                >
                  View Fail Wall
                </button>
              </div>
            </div>

            <div className="md:col-span-2 space-y-2.5 text-xs">
              <span className="font-semibold text-[#C67D38] block">
                Platform
              </span>
              <button
                type="button"
                onClick={() => setActiveView('shop')}
                className="block text-[#EFECE6]/80 hover:text-white cursor-pointer"
              >
                Verified Shop
              </button>
              <button
                type="button"
                onClick={() => setActiveView('passport')}
                className="block text-[#EFECE6]/80 hover:text-white cursor-pointer"
              >
                Pantry Passport
              </button>
              <button
                type="button"
                onClick={() => setActiveView('index')}
                className="block text-[#EFECE6]/80 hover:text-white cursor-pointer"
              >
                Verifeast Index
              </button>
            </div>

            <div className="md:col-span-2 space-y-2.5 text-xs">
              <span className="font-semibold text-[#C67D38] block">
                Accountability
              </span>
              <button
                type="button"
                onClick={() => setActiveView('failwall')}
                className="block text-[#EFECE6]/80 hover:text-white cursor-pointer"
              >
                Public Fail Wall
              </button>
              <button
                type="button"
                onClick={() => setActiveView('profile')}
                className="block text-[#EFECE6]/80 hover:text-white cursor-pointer"
              >
                Profile &amp; Payments
              </button>
              <button
                type="button"
                onClick={() => setActiveView('profile')}
                className="block text-[#EFECE6]/80 hover:text-white cursor-pointer"
              >
                Honest Refills
              </button>
            </div>

            {/* Policies Section (from attached footer specification) */}
            <div className="md:col-span-2 space-y-2.5 text-xs">
              <span className="font-semibold text-[#C67D38] block">
                Policies
              </span>
              <button
                type="button"
                onClick={() => setActivePolicyTab('terms')}
                className="block text-[#EFECE6]/85 hover:text-white cursor-pointer text-left"
              >
                Terms of use
              </button>
              <button
                type="button"
                onClick={() => setActivePolicyTab('privacy')}
                className="block text-[#EFECE6]/85 hover:text-white cursor-pointer text-left"
              >
                Privacy policy
              </button>
              <button
                type="button"
                onClick={() => setActivePolicyTab('refund')}
                className="block text-[#EFECE6]/85 hover:text-white cursor-pointer text-left"
              >
                Refund &amp; cancellation
              </button>
              <button
                type="button"
                onClick={() => setActivePolicyTab('grievance')}
                className="block text-[#EFECE6]/85 hover:text-white cursor-pointer text-left"
              >
                Grievance officer
              </button>
              <button
                type="button"
                onClick={() => setActivePolicyTab('dark-pattern')}
                className="block text-[#EFECE6] hover:text-white underline underline-offset-4 cursor-pointer text-left"
              >
                Dark-pattern self-audit
              </button>
              <button
                type="button"
                onClick={() => setActivePolicyTab('complaint')}
                className="block text-[#EFECE6]/85 hover:text-white cursor-pointer text-left"
              >
                Raise a complaint
              </button>
            </div>

            <div className="md:col-span-2 flex md:justify-end">
              <div className="w-32 rounded-xl overflow-hidden border border-white/15 bg-[#F5F2EB] p-2">
                <img
                  src={VERIFEAST_LOGO_URL}
                  alt="Verifeast — Every bite deserves verified trust"
                  className="w-full h-auto object-contain"
                />
              </div>
            </div>
          </div>

          {/* Dynamic Database-Backed Verified Trust Badges */}
          {trustMetrics.badges.length > 0 && (
            <div className="pt-6 border-t border-white/15 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#F5F2EB]/75">
                <span className="font-semibold text-[#C67D38]">
                  Live Verified Trust Credentials (Synced with Supabase)
                </span>
                <span className="font-mono tabular-nums">
                  {trustMetrics.verifiedSkuCount} SKUs · {trustMetrics.totalReportsCount} Reports · {trustMetrics.totalChecksPassed} Checks
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {trustMetrics.badges.map((badge) => (
                  <button
                    key={badge.id}
                    type="button"
                    onClick={() => {
                      if (badge.targetSection === 'index') {
                        setActiveView('index');
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      } else if (badge.targetSection === 'failwall') {
                        setActiveView('failwall');
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      } else {
                        setActiveView('shop');
                        window.setTimeout(() => {
                          document
                            .getElementById('verified-product-ledger')
                            ?.scrollIntoView({ behavior: 'smooth' });
                        }, 60);
                      }
                    }}
                    className="text-left p-3.5 rounded-lg bg-[#0A2018]/85 border border-white/15 hover:border-[#C67D38] transition-colors flex items-start gap-3 cursor-pointer"
                  >
                    <span className="mt-0.5 text-[#C67D38] shrink-0">
                      {badge.id === 'nabl-lab' ? (
                        <FlaskConical className="w-4 h-4" aria-hidden="true" />
                      ) : badge.id === 'batch-validated' ? (
                        <QrCode className="w-4 h-4" aria-hidden="true" />
                      ) : badge.id === 'fssai-checked' ? (
                        <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                      )}
                    </span>
                    <span className="min-w-0">
                      <span className="text-xs font-semibold text-[#FAF8F4] block">
                        {badge.label}
                      </span>
                      <span className="font-mono text-[11px] text-[#C67D38] tabular-nums block mt-0.5">
                        {badge.countDisplay}
                      </span>
                      <span className="text-[11px] text-[#F5F2EB]/70 block mt-0.5">
                        {badge.sublabel}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="pt-6 border-t border-white/15 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-[11px] text-[#F5F2EB]/70">
            <span>
              © 2026 Verifeast · Independent Batch &amp; Food Safety Verification
            </span>
          </div>
        </div>
      </footer>

      <ProductDetailModal
        key={selectedSku?.id ?? 'closed'}
        sku={selectedSku}
        onClose={() => setSelectedSku(null)}
        onAddToBag={handleAddToBag}
      />

      <LabReportModal
        report={activeLabReport?.report ?? null}
        alternativeSku={activeLabReport?.altSku}
        onClose={() => setActiveLabReport(null)}
        onSelectSku={setSelectedSku}
      />

      <PoliciesModal
        openTab={activePolicyTab}
        onSelectTab={setActivePolicyTab}
        onClose={() => setActivePolicyTab(null)}
        profile={profile}
        complaints={complaints}
        onSubmitComplaint={handleSubmitComplaint}
        skuCount={skus.length}
        reportCount={indexEntries.length}
        failWallCount={failWallEntries.length}
        recallsCount={recalls.length}
        externalRecallsCount={externalRecalls.length}
      />

      <BagDrawer
        open={bagOpen}
        onClose={() => setBagOpen(false)}
        items={bagItems}
        profile={profile}
        paymentMethods={paymentMethods}
        gatewayConfigured={gatewayConfigured}
        onUpdateQty={handleUpdateQty}
        onToggleSubscription={handleToggleBagSubscription}
        onRemoveItem={handleRemoveBagItem}
        onCreatePaymentOrder={handleCreatePaymentOrder}
        onPlaceOrder={handlePlaceOrder}
        onGoToProfile={() => {
          showToast('Sign in or create an account to save orders in Supabase');
          setActiveView('profile');
        }}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 px-4 py-3 bg-[#112E24] text-[#FAF8F4] text-xs font-medium rounded-full border border-[#0A2018]"
        >
          {toast}
        </div>
      )}
    </div>
    </PublicQrContext.Provider>
  );
}
