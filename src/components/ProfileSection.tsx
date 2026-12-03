import {
  CheckCircle2,
  CreditCard,
  FlaskConical,
  KeyRound,
  LogOut,
  Package,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  FoodCategory,
  OrderRecord,
  PantryItem,
  PaymentMethodRecord,
  RecallNotice,
  SubscriptionRecord,
  TransactionRecord,
  UserProfile,
  VerdictStatus,
  VerifiedSku,
} from '../types/verifeast';
import { VerdictText } from './VerdictText';

export type ProfileTab =
  | 'pantry'
  | 'payments'
  | 'subscriptions'
  | 'account'
  | 'operator';

interface ProfileSectionProps {
  profile: UserProfile | null;
  pantry: PantryItem[];
  recalls: RecallNotice[];
  subscriptions: SubscriptionRecord[];
  orders: OrderRecord[];
  paymentMethods: PaymentMethodRecord[];
  transactions: TransactionRecord[];
  skus: VerifiedSku[];
  gatewayConfigured: boolean;
  operatorToken: string | null;
  onSelectSku: (sku: VerifiedSku) => void;
  onDeletePantryItem: (pantryItemId: string) => Promise<void>;
  onClaimRecallRefund: (pantryItemId: string) => Promise<void>;
  onUpdateSubscription: (
    subId: string,
    action: 'skip' | 'pause' | 'resume' | 'cancel' | 'cadence' | 'payment',
    options?: { cadenceDays?: 15 | 30 | 45; paymentMethodId?: string }
  ) => Promise<void>;
  onAddPaymentMethod: (payload: {
    type: 'UPI' | 'Card';
    label: string;
    upiId?: string;
    cardLast4?: string;
    cardNetwork?: string;
    cardExpiry?: string;
    isDefault: boolean;
  }) => Promise<void>;
  onSetDefaultPaymentMethod: (methodId: string) => Promise<void>;
  onDeletePaymentMethod: (methodId: string) => Promise<void>;
  onUpdateProfile: (payload: {
    fullName: string;
    phone: string;
    householdSize: number;
    defaultPincode: string;
    defaultAddress: string;
    recallAlertsEmail: boolean;
    recallAlertsSms: boolean;
  }) => Promise<void>;
  onAuthLogin: (email: string, password: string) => Promise<void>;
  onAuthRegister: (payload: {
    fullName: string;
    email: string;
    phone: string;
    password: string;
    defaultPincode: string;
    defaultAddress: string;
  }) => Promise<void>;
  onAuthLogout: () => Promise<void>;
  onSetOperatorToken: (token: string | null) => void;
  onPublishLabReport: (payload: {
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
  }) => Promise<void>;
  onIssueRecall: (payload: {
    batchId: string;
    brandName: string;
    productName: string;
    category: FoodCategory;
    reason: string;
    refundAmountInr: number;
  }) => Promise<void>;
  onOpenPassport: () => void;
}

export function ProfileSection({
  profile,
  pantry,
  recalls,
  subscriptions,
  orders,
  paymentMethods,
  transactions,
  skus,
  gatewayConfigured,
  operatorToken,
  onSelectSku,
  onDeletePantryItem,
  onClaimRecallRefund,
  onUpdateSubscription,
  onAddPaymentMethod,
  onSetDefaultPaymentMethod,
  onDeletePaymentMethod,
  onUpdateProfile,
  onAuthLogin,
  onAuthRegister,
  onAuthLogout,
  onSetOperatorToken,
  onPublishLabReport,
  onIssueRecall,
  onOpenPassport,
}: ProfileSectionProps) {
  const [tab, setTab] = useState<ProfileTab>('pantry');
  const [guestOperatorView, setGuestOperatorView] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Payment method add form state
  const [pmType, setPmType] = useState<'UPI' | 'Card'>('UPI');
  const [pmLabel, setPmLabel] = useState('');
  const [pmUpi, setPmUpi] = useState('');
  const [pmCardLast4, setPmCardLast4] = useState('');
  const [pmCardNet, setPmCardNet] = useState('Visa');
  const [pmCardExp, setPmCardExp] = useState('');
  const [pmDefault, setPmDefault] = useState(true);

  // Auth form state
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authName, setAuthName] = useState('');
  const [authPhone, setAuthPhone] = useState('');
  const [authPincode, setAuthPincode] = useState('');
  const [authAddress, setAuthAddress] = useState('');

  // Profile edit form state
  const [fullName, setFullName] = useState(profile?.fullName ?? '');
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [householdSize, setHouseholdSize] = useState(profile?.householdSize ?? 2);
  const [defaultPincode, setDefaultPincode] = useState(
    profile?.defaultPincode ?? ''
  );
  const [defaultAddress, setDefaultAddress] = useState(
    profile?.defaultAddress ?? ''
  );
  const [recallAlertsEmail, setRecallAlertsEmail] = useState(
    profile?.recallAlertsEmail ?? true
  );
  const [recallAlertsSms, setRecallAlertsSms] = useState(
    profile?.recallAlertsSms ?? true
  );

  useEffect(() => {
    if (!profile) return;
    setFullName(profile.fullName);
    setPhone(profile.phone);
    setHouseholdSize(profile.householdSize);
    setDefaultPincode(profile.defaultPincode);
    setDefaultAddress(profile.defaultAddress);
    setRecallAlertsEmail(profile.recallAlertsEmail);
    setRecallAlertsSms(profile.recallAlertsSms);
  }, [profile]);

  // Operator state
  const [opRequiresClaim, setOpRequiresClaim] = useState<boolean | null>(null);
  const [opAuthorized, setOpAuthorized] = useState(Boolean(operatorToken));
  const [opPasscode, setOpPasscode] = useState('');

  // Publish Lab Report form
  const [repBrand, setRepBrand] = useState('');
  const [repProduct, setRepProduct] = useState('');
  const [repBarcode, setRepBarcode] = useState('');
  const [repCategory, setRepCategory] = useState<FoodCategory>('Spices');
  const [repBatch, setRepBatch] = useState('');
  const [repLab, setRepLab] = useState('');
  const [repCert, setRepCert] = useState('');
  const [repVerdict, setRepVerdict] = useState<VerdictStatus>('Failed');
  const [repFssai, setRepFssai] = useState('');
  const [repAdulterant, setRepAdulterant] = useState('');
  const [repMeasured, setRepMeasured] = useState('');
  const [repLimit, setRepLimit] = useState('');
  const [repSummary, setRepSummary] = useState('');
  const [repAltSku, setRepAltSku] = useState(skus[0]?.id ?? '');

  // Issue Recall form
  const [recBatch, setRecBatch] = useState('');
  const [recBrand, setRecBrand] = useState('');
  const [recProduct, setRecProduct] = useState('');
  const [recCategory, setRecCategory] = useState<FoodCategory>('Spices');
  const [recReason, setRecReason] = useState('');
  const [recRefund, setRecRefund] = useState('');

  useEffect(() => {
    const showOperator = tab === 'operator' || (!profile && guestOperatorView);
    if (!showOperator) return;
    let active = true;
    fetch('/api/operator/status', {
      headers: operatorToken ? { 'x-operator-token': operatorToken } : {},
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setOpRequiresClaim(Boolean(data.requiresClaim));
        setOpAuthorized(Boolean(data.authorized));
      })
      .catch(() => {
        // Ignore status check error
      });
    return () => {
      active = false;
    };
  }, [tab, profile, guestOperatorView, operatorToken]);

  const affectedItems = pantry
    .map((item) => {
      const recall = recalls.find(
        (r) =>
          r.recallId === item.recallId ||
          r.batchId.toLowerCase() === item.batchId.toLowerCase()
      );
      return recall ? { item, recall } : null;
    })
    .filter((entry): entry is { item: PantryItem; recall: RecallNotice } =>
      Boolean(entry)
    );

  const clearFeedback = () => {
    setStatusMessage(null);
    setErrorMessage(null);
  };

  const handleClaim = async (pantryItemId: string) => {
    clearFeedback();
    setBusyId(pantryItemId);
    try {
      await onClaimRecallRefund(pantryItemId);
      setStatusMessage('Automatic recall refund credited to your payment ledger.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Refund failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSubAction = async (
    subId: string,
    action: 'skip' | 'pause' | 'resume' | 'cancel' | 'cadence' | 'payment',
    options?: { cadenceDays?: 15 | 30 | 45; paymentMethodId?: string }
  ) => {
    clearFeedback();
    setBusyId(subId);
    try {
      await onUpdateSubscription(subId, action, options);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not update subscription.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleAddPmSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setBusyId('add-pm');
    try {
      await onAddPaymentMethod({
        type: pmType,
        label: pmLabel,
        upiId: pmType === 'UPI' ? pmUpi : undefined,
        cardLast4: pmType === 'Card' ? pmCardLast4 : undefined,
        cardNetwork: pmType === 'Card' ? pmCardNet : undefined,
        cardExpiry: pmType === 'Card' ? pmCardExp : undefined,
        isDefault: pmDefault,
      });
      setPmLabel('');
      setPmUpi('');
      setPmCardLast4('');
      setPmCardExp('');
      setStatusMessage('Payment method saved to your account.');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not save payment method.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setBusyId('save-profile');
    try {
      await onUpdateProfile({
        fullName,
        phone,
        householdSize,
        defaultPincode,
        defaultAddress,
        recallAlertsEmail,
        recallAlertsSms,
      });
      setStatusMessage('Profile and delivery preferences saved.');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not update profile.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setBusyId('auth-submit');
    try {
      if (authMode === 'login') {
        await onAuthLogin(authEmail, authPassword);
        setStatusMessage('Signed in to your Verifeast profile.');
      } else {
        await onAuthRegister({
          fullName: authName,
          email: authEmail,
          phone: authPhone,
          password: authPassword,
          defaultPincode: authPincode,
          defaultAddress: authAddress,
        });
        setStatusMessage('Account created and signed in.');
      }
      setAuthPassword('');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Authentication failed.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleOperatorAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setBusyId('op-auth');
    try {
      const endpoint = opRequiresClaim
        ? '/api/operator/claim'
        : '/api/operator/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: opPasscode }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Operator authorization failed.');
      }
      onSetOperatorToken(data.operatorToken);
      setOpAuthorized(true);
      setOpRequiresClaim(false);
      setOpPasscode('');
      setStatusMessage('Operator Lab Publisher unlocked.');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Operator unlock failed.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handlePublishReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setBusyId('pub-report');
    try {
      await onPublishLabReport({
        brandName: repBrand,
        productName: repProduct,
        barcode: repBarcode,
        category: repCategory,
        batchId: repBatch,
        nablLab: repLab,
        nablCertNo: repCert,
        verdict: repVerdict,
        fssaiLicense: repFssai,
        adulterant: repAdulterant,
        measuredReading: repMeasured,
        legalLimit: repLimit,
        summaryFinding: repSummary,
        safeAlternativeSkuId: repAltSku,
      });
      setRepBrand('');
      setRepProduct('');
      setRepBarcode('');
      setRepBatch('');
      setRepAdulterant('');
      setRepMeasured('');
      setRepLimit('');
      setRepSummary('');
      setStatusMessage(
        repVerdict === 'Failed'
          ? 'Lab report published to Verifeast Index and Public Fail Wall.'
          : 'Lab report published to Verifeast Index.'
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to publish lab report.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleIssueRecallSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setBusyId('pub-recall');
    try {
      await onIssueRecall({
        batchId: recBatch,
        brandName: recBrand,
        productName: recProduct,
        category: recCategory,
        reason: recReason,
        refundAmountInr: Number(recRefund),
      });
      setRecBatch('');
      setRecBrand('');
      setRecProduct('');
      setRecReason('');
      setStatusMessage(
        'Recall notice issued and matched pantry batches flagged.'
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to issue recall.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const renderOperatorPanel = () => (
    <div className="space-y-8">
      {!opAuthorized ? (
        <div className="max-w-md bg-[#FAF8F4] border border-[#E2DDD3] rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2 text-[#112E24]">
            <KeyRound className="w-5 h-5" aria-hidden="true" />
            <h2 className="font-display text-xl font-semibold text-[#2B151B]">
              {opRequiresClaim
                ? 'Claim Operator Passcode'
                : 'Lab Publisher Operator Unlock'}
            </h2>
          </div>
          <p className="text-xs text-[#5A625D] leading-relaxed">
            {opRequiresClaim
              ? 'Set your private operator passcode (6+ characters) to publish real NABL lab reports, Fail Wall disclosures, and batch recalls.'
              : 'Enter your operator passcode (or ADMIN_PASSCODE from server Secrets) to publish NABL reports and issue batch recalls.'}
          </p>
          <form onSubmit={handleOperatorAuth} className="space-y-3 text-xs">
            <input
              type="password"
              required
              minLength={6}
              value={opPasscode}
              onChange={(e) => setOpPasscode(e.target.value)}
              placeholder="Operator passcode"
              className="w-full px-3 py-2 bg-white border border-[#E2DDD3] rounded-lg"
            />
            <button
              type="submit"
              disabled={busyId === 'op-auth'}
              className="w-full py-2.5 bg-[#112E24] hover:bg-[#0A2018] text-[#FAF8F4] font-semibold rounded-full cursor-pointer disabled:opacity-60"
            >
              {opRequiresClaim ? 'Set Passcode & Unlock' : 'Unlock Console'}
            </button>
          </form>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7 bg-[#FAF8F4] border border-[#E2DDD3] rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-[#112E24]">
              <FlaskConical className="w-5 h-5" aria-hidden="true" />
              <h2 className="font-display text-xl font-semibold text-[#2B151B]">
                Publish Real NABL Lab Report
              </h2>
            </div>
            <form
              onSubmit={handlePublishReportSubmit}
              className="space-y-3 text-xs"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={repBrand}
                  onChange={(e) => setRepBrand(e.target.value)}
                  placeholder="Brand Name"
                  className="px-3 py-2 bg-white border border-[#E2DDD3] rounded-lg"
                />
                <input
                  type="text"
                  required
                  value={repProduct}
                  onChange={(e) => setRepProduct(e.target.value)}
                  placeholder="Product Name"
                  className="px-3 py-2 bg-white border border-[#E2DDD3] rounded-lg"
                />
                <input
                  type="text"
                  value={repBarcode}
                  onChange={(e) => setRepBarcode(e.target.value)}
                  placeholder="EAN Barcode"
                  className="px-3 py-2 font-mono bg-white border border-[#E2DDD3] rounded-lg"
                />
                <input
                  type="text"
                  required
                  value={repBatch}
                  onChange={(e) => setRepBatch(e.target.value)}
                  placeholder="Batch ID"
                  className="px-3 py-2 font-mono bg-white border border-[#E2DDD3] rounded-lg"
                />
                <select
                  value={repCategory}
                  onChange={(e) =>
                    setRepCategory(e.target.value as FoodCategory)
                  }
                  className="px-3 py-2 bg-white border border-[#E2DDD3] rounded-lg"
                >
                  <option value="Spices">Spices</option>
                  <option value="Cold-Pressed Oils">Cold-Pressed Oils</option>
                  <option value="Dairy & Pantry">Dairy &amp; Pantry</option>
                </select>
                <select
                  value={repVerdict}
                  onChange={(e) =>
                    setRepVerdict(e.target.value as VerdictStatus)
                  }
                  className="px-3 py-2 bg-white border border-[#E2DDD3] rounded-lg"
                >
                  <option value="Failed">Failed (Posts to Fail Wall)</option>
                  <option value="Caution">Caution</option>
                  <option value="Verified Pass">Verified Pass</option>
                </select>
                <input
                  type="text"
                  required
                  value={repLab}
                  onChange={(e) => setRepLab(e.target.value)}
                  placeholder="NABL Lab Name"
                  className="px-3 py-2 bg-white border border-[#E2DDD3] rounded-lg"
                />
                <input
                  type="text"
                  required
                  value={repCert}
                  onChange={(e) => setRepCert(e.target.value)}
                  placeholder="NABL Cert No"
                  className="px-3 py-2 font-mono bg-white border border-[#E2DDD3] rounded-lg"
                />
                <input
                  type="text"
                  value={repFssai}
                  onChange={(e) => setRepFssai(e.target.value)}
                  placeholder="14-digit FSSAI Licence"
                  className="px-3 py-2 font-mono bg-white border border-[#E2DDD3] rounded-lg"
                />
                <input
                  type="text"
                  value={repAdulterant}
                  onChange={(e) => setRepAdulterant(e.target.value)}
                  placeholder="Marker / Adulterant"
                  className="px-3 py-2 bg-white border border-[#E2DDD3] rounded-lg"
                />
                <input
                  type="text"
                  value={repMeasured}
                  onChange={(e) => setRepMeasured(e.target.value)}
                  placeholder="Measured Reading"
                  className="px-3 py-2 font-mono bg-white border border-[#E2DDD3] rounded-lg"
                />
                <input
                  type="text"
                  value={repLimit}
                  onChange={(e) => setRepLimit(e.target.value)}
                  placeholder="FSSAI Limit"
                  className="px-3 py-2 font-mono bg-white border border-[#E2DDD3] rounded-lg"
                />
              </div>
              <input
                type="text"
                value={repSummary}
                onChange={(e) => setRepSummary(e.target.value)}
                placeholder="Concise factual laboratory finding summary"
                className="w-full px-3 py-2 bg-white border border-[#E2DDD3] rounded-lg"
              />
              <div>
                <label className="block text-[#5A625D] mb-1">
                  Safe Verified Alternative SKU
                </label>
                <select
                  value={repAltSku}
                  onChange={(e) => setRepAltSku(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-[#E2DDD3] rounded-lg"
                >
                  {skus.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.shortTitle} ({s.category})
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={busyId === 'pub-report'}
                className="px-5 py-2.5 bg-[#112E24] hover:bg-[#0A2018] text-[#FAF8F4] font-semibold rounded-full cursor-pointer disabled:opacity-60"
              >
                {busyId === 'pub-report'
                  ? 'Publishing…'
                  : 'Publish NABL Lab Report'}
              </button>
            </form>
          </div>

          <div className="lg:col-span-5 bg-[#FAF8F4] border border-[#E2DDD3] rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-[#A62117]">
              <ShieldAlert className="w-5 h-5" aria-hidden="true" />
              <h2 className="font-display text-xl font-semibold text-[#2B151B]">
                Issue Recall Radar Notice
              </h2>
            </div>
            <form
              onSubmit={handleIssueRecallSubmit}
              className="space-y-3 text-xs"
            >
              <input
                type="text"
                required
                value={recBatch}
                onChange={(e) => setRecBatch(e.target.value)}
                placeholder="Affected Batch ID"
                className="w-full px-3 py-2 font-mono bg-white border border-[#E2DDD3] rounded-lg"
              />
              <input
                type="text"
                required
                value={recBrand}
                onChange={(e) => setRecBrand(e.target.value)}
                placeholder="Brand Name"
                className="w-full px-3 py-2 bg-white border border-[#E2DDD3] rounded-lg"
              />
              <input
                type="text"
                required
                value={recProduct}
                onChange={(e) => setRecProduct(e.target.value)}
                placeholder="Product Name"
                className="w-full px-3 py-2 bg-white border border-[#E2DDD3] rounded-lg"
              />
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={recCategory}
                  onChange={(e) =>
                    setRecCategory(e.target.value as FoodCategory)
                  }
                  className="px-3 py-2 bg-white border border-[#E2DDD3] rounded-lg"
                >
                  <option value="Spices">Spices</option>
                  <option value="Cold-Pressed Oils">Cold-Pressed Oils</option>
                  <option value="Dairy & Pantry">Dairy &amp; Pantry</option>
                </select>
                <input
                  type="number"
                  required
                  min={50}
                  value={recRefund}
                  onChange={(e) => setRecRefund(e.target.value)}
                  placeholder="Refund ₹"
                  className="px-3 py-2 font-mono bg-white border border-[#E2DDD3] rounded-lg"
                />
              </div>
              <textarea
                required
                rows={3}
                value={recReason}
                onChange={(e) => setRecReason(e.target.value)}
                placeholder="Laboratory reason for batch recall & refund…"
                className="w-full px-3 py-2 bg-white border border-[#E2DDD3] rounded-lg"
              />
              <button
                type="submit"
                disabled={busyId === 'pub-recall'}
                className="w-full py-2.5 bg-[#A62117] hover:bg-[#891B12] text-white font-semibold rounded-full cursor-pointer disabled:opacity-60"
              >
                {busyId === 'pub-recall'
                  ? 'Issuing Recall…'
                  : 'Issue Batch Recall & Trigger Alerts'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );

  // Separate unauthenticated profile gate — zero demo users
  if (!profile) {
    return (
      <section className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12 space-y-10">
        <div className="border-b border-[#E2DDD3] pb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-[#112E24]">
              Private Member Workspace
            </p>
            <h1 className="font-display text-3xl sm:text-5xl font-semibold text-[#2B151B]">
              Your Verifeast{' '}
              <span className="italic font-normal text-[#112E24]">Profile</span>
            </h1>
            <p className="text-sm text-[#5A625D] max-w-xl">
              Sign in or create your own account to track saved kitchen jars,
              receive batch-specific Recall Radar alerts, store UPI/cards, and
              manage honest refills.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              clearFeedback();
              setGuestOperatorView((prev) => !prev);
            }}
            className="px-4 py-2 text-xs font-semibold bg-[#FAF8F4] border border-[#E2DDD3] hover:border-[#112E24] text-[#2B151B] rounded-full cursor-pointer whitespace-nowrap self-start sm:self-auto"
          >
            {guestOperatorView ? 'Back to Member Sign In' : 'Lab Publisher Console'}
          </button>
        </div>

        {statusMessage && (
          <div
            role="status"
            className="p-3.5 bg-[#112E24]/10 border border-[#112E24]/30 rounded-xl text-xs font-medium text-[#112E24]"
          >
            {statusMessage}
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="p-3.5 bg-[#A62117]/10 border border-[#A62117]/30 rounded-xl text-xs font-medium text-[#A62117]"
          >
            {errorMessage}
          </div>
        )}

        {guestOperatorView ? (
          renderOperatorPanel()
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-6 bg-[#FAF8F4] border border-[#E2DDD3] rounded-2xl p-6 sm:p-8 space-y-6">
              <div className="flex items-center justify-between border-b border-[#E2DDD3] pb-4">
                <h2 className="font-display text-2xl font-semibold text-[#2B151B]">
                  {authMode === 'login' ? 'Sign In' : 'Create Account'}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    clearFeedback();
                    setAuthMode((m) => (m === 'login' ? 'register' : 'login'));
                  }}
                  className="text-xs font-semibold text-[#112E24] hover:underline cursor-pointer"
                >
                  {authMode === 'login'
                    ? 'New here? Create Account'
                    : 'Already registered? Sign In'}
                </button>
              </div>

              <form onSubmit={handleAuthSubmit} className="space-y-4 text-xs">
                {authMode === 'register' && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[#5A625D] mb-1">
                          Full Name
                        </label>
                        <input
                          type="text"
                          required
                          value={authName}
                          onChange={(e) => setAuthName(e.target.value)}
                          placeholder="Your full name"
                          className="w-full px-3 py-2.5 bg-white border border-[#E2DDD3] rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-[#5A625D] mb-1">
                          Phone Number
                        </label>
                        <input
                          type="text"
                          value={authPhone}
                          onChange={(e) => setAuthPhone(e.target.value)}
                          placeholder="+91 9XXXXXXXXX"
                          className="w-full px-3 py-2.5 bg-white border border-[#E2DDD3] rounded-lg"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[#5A625D] mb-1">
                          Delivery Pincode
                        </label>
                        <input
                          type="text"
                          maxLength={6}
                          value={authPincode}
                          onChange={(e) => setAuthPincode(e.target.value)}
                          placeholder="6-digit pincode"
                          className="w-full px-3 py-2.5 font-mono bg-white border border-[#E2DDD3] rounded-lg"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[#5A625D] mb-1">
                          Delivery Address
                        </label>
                        <input
                          type="text"
                          value={authAddress}
                          onChange={(e) => setAuthAddress(e.target.value)}
                          placeholder="House / apartment & street"
                          className="w-full px-3 py-2.5 bg-white border border-[#E2DDD3] rounded-lg"
                        />
                      </div>
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-[#5A625D] mb-1">
                    Email Address
                  </label>
                  <input
                    type="email"
                    required
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full px-3 py-2.5 bg-white border border-[#E2DDD3] rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-[#5A625D] mb-1">
                    Password (6+ characters)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    className="w-full px-3 py-2.5 bg-white border border-[#E2DDD3] rounded-lg"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busyId === 'auth-submit'}
                  className="w-full py-3 bg-[#112E24] hover:bg-[#0A2018] text-[#FAF8F4] font-semibold rounded-full cursor-pointer disabled:opacity-60"
                >
                  {busyId === 'auth-submit'
                    ? 'Authenticating…'
                    : authMode === 'login'
                    ? 'Sign In to Profile'
                    : 'Create Account & Start Pantry'}
                </button>
              </form>
            </div>

            <div className="lg:col-span-6 bg-[#112E24] text-[#FAF8F4] rounded-2xl p-6 sm:p-8 space-y-6">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#B87333]">
                  Private Account Architecture
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-semibold">
                  Zero Demo Records. Strictly Your Own Data.
                </h2>
                <p className="text-xs text-[#F5F2EB]/80 leading-relaxed">
                  Your saved Pantry Passport scans, Recall Radar alerts, UPI &amp;
                  card wallet, transaction ledger, and flexible subscriptions are
                  stored privately per authenticated user.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs pt-2 border-t border-white/15">
                <div className="p-4 rounded-xl bg-[#0A2018] border border-white/10 space-y-1">
                  <span className="font-semibold text-[#B87333] block">
                    Pantry &amp; Recall Radar
                  </span>
                  <span className="text-[#F5F2EB]/75">
                    Alerts only if a batch ID you hold triggers an active NABL
                    recall.
                  </span>
                </div>
                <div className="p-4 rounded-xl bg-[#0A2018] border border-white/10 space-y-1">
                  <span className="font-semibold text-[#B87333] block">
                    Payments &amp; Subscriptions
                  </span>
                  <span className="text-[#F5F2EB]/75">
                    Save UPI/cards, inspect order invoices, and skip or pause
                    refills in one tap.
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>
    );
  }

  const TABS: Array<{ id: ProfileTab; label: string }> = [
    { id: 'pantry', label: 'Pantry & Recalls' },
    { id: 'payments', label: 'Payments & Ledger' },
    { id: 'subscriptions', label: 'Subscriptions' },
    { id: 'account', label: 'Account & Address' },
    { id: 'operator', label: 'Lab Publisher' },
  ];

  return (
    <section className="max-w-[1200px] mx-auto px-4 sm:px-6 py-10 space-y-8">
      {/* Header Summary */}
      <div className="border-b border-[#E2DDD3] pb-6 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#112E24] font-medium">
            <UserCheck className="w-4 h-4" aria-hidden="true" />
            <span>Verified Member</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {profile.defaultPincode}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {pantry.length} jars ·{' '}
              {subscriptions.filter((s) => s.status === 'Active').length} active
              refills
            </span>
          </div>
          <h1 className="font-display text-3xl sm:text-5xl font-semibold text-[#2B151B]">
            {profile.fullName}
          </h1>
          <p className="text-xs text-[#5A625D]">
            {profile.email}
            {profile.defaultAddress ? ` · ${profile.defaultAddress}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start md:self-auto">
          <button
            type="button"
            onClick={onOpenPassport}
            className="px-4 py-2.5 text-xs font-semibold bg-[#112E24] hover:bg-[#0A2018] text-[#FAF8F4] rounded-full whitespace-nowrap cursor-pointer"
          >
            Scan Another Jar
          </button>
          <button
            type="button"
            onClick={() => void onAuthLogout()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold bg-[#FAF8F4] border border-[#E2DDD3] hover:border-[#A62117] text-[#A62117] rounded-full whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {/* Sub-navigation tabs */}
      <div
        role="tablist"
        aria-label="Profile workspace sections"
        className="flex items-center gap-2 overflow-x-auto pb-1 border-b border-[#E2DDD3]"
      >
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              role="tab"
              aria-selected={active}
              type="button"
              onClick={() => {
                clearFeedback();
                setTab(t.id);
              }}
              className={`px-4 py-2 text-xs font-semibold rounded-full whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                active
                  ? 'bg-[#112E24] text-[#FAF8F4]'
                  : 'bg-[#FAF8F4] border border-[#E2DDD3] text-[#2B151B] hover:border-[#112E24]'
              }`}
            >
              {t.label}
              {t.id === 'pantry' && affectedItems.length > 0
                ? ` (${affectedItems.length} Alert)`
                : ''}
            </button>
          );
        })}
      </div>

      {statusMessage && (
        <div
          role="status"
          className="p-3.5 bg-[#112E24]/10 border border-[#112E24]/30 rounded-xl text-xs font-medium text-[#112E24]"
        >
          {statusMessage}
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="p-3.5 bg-[#A62117]/10 border border-[#A62117]/30 rounded-xl text-xs font-medium text-[#A62117]"
        >
          {errorMessage}
        </div>
      )}

      {/* TAB 1: Pantry, Recall Radar & Order History */}
      {tab === 'pantry' && (
        <div className="space-y-10">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-semibold text-[#2B151B]">
                Recall Radar
              </h2>
              <span className="font-mono text-xs text-[#5A625D] tabular-nums">
                {affectedItems.length} batch match
                {affectedItems.length === 1 ? '' : 'es'}
              </span>
            </div>

            {affectedItems.length === 0 ? (
              <div className="bg-[#FAF8F4] border border-[#E2DDD3] rounded-2xl p-6 flex items-center gap-3">
                <CheckCircle2
                  className="w-5 h-5 text-[#112E24] shrink-0"
                  aria-hidden="true"
                />
                <div>
                  <p className="text-sm font-semibold text-[#171D1A]">
                    No recalled batches in your saved pantry
                  </p>
                  <p className="text-xs text-[#5A625D]">
                    Recall Radar notifies only accounts holding a matching batch
                    ID and credits automatic refunds to your payment ledger.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {affectedItems.map(({ item, recall }) => (
                  <div
                    key={item.pantryItemId}
                    className="bg-[#FAF8F4] border border-[#A62117]/40 rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6"
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[#A62117]">
                          <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                          Targeted Alert · {recall.recallId}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[#5A625D] tabular-nums">
                          Batch {item.batchId}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#5A625D]">
                          Issued {recall.issuedDate}
                        </span>
                      </div>
                      <h3 className="text-base font-semibold text-[#171D1A]">
                        {item.brandName} — {item.productName}
                      </h3>
                      <p className="text-sm text-[#5A625D] max-w-2xl">
                        {recall.reason}
                      </p>
                    </div>

                    <div className="shrink-0">
                      {item.recallRefundClaimed ? (
                        <div className="px-4 py-3 bg-white border border-[#E2DDD3] rounded-xl text-xs space-y-0.5">
                          <span className="font-semibold text-[#112E24] block">
                            {item.recallRefundRef?.startsWith('rfnd_')
                              ? 'Refund Issued via Razorpay'
                              : 'Refund Claim Submitted · Under Review'}
                          </span>
                          <span className="font-mono text-[#5A625D] tabular-nums">
                            Ref: {item.recallRefundRef}
                          </span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === item.pantryItemId}
                          onClick={() => void handleClaim(item.pantryItemId)}
                          className="px-5 py-2.5 text-xs font-semibold bg-[#A62117] hover:bg-[#891B12] text-white rounded-full transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                        >
                          {busyId === item.pantryItemId
                            ? 'Processing Refund…'
                            : `Claim Automatic Refund (₹${recall.refundAmountInr})`}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-semibold text-[#2B151B]">
                Saved Kitchen Jars
              </h2>
              <span className="font-mono text-xs text-[#5A625D] tabular-nums">
                {pantry.length} jar{pantry.length === 1 ? '' : 's'} tracked
              </span>
            </div>

            {pantry.length === 0 ? (
              <div className="bg-[#FAF8F4] border border-[#E2DDD3] rounded-2xl p-8 text-center space-y-2">
                <p className="text-sm font-semibold text-[#171D1A]">
                  No jars saved yet.
                </p>
                <p className="text-xs text-[#5A625D]">
                  Scan any jar in Pantry Passport or place an order to track its
                  batch proof here.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {pantry.map((item) => {
                  const matchedSku = item.matchedSkuId
                    ? skus.find((s) => s.id === item.matchedSkuId)
                    : undefined;
                  return (
                    <article
                      key={item.pantryItemId}
                      className="bg-[#FAF8F4] border border-[#E2DDD3] rounded-2xl p-5 flex flex-col justify-between space-y-4"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2 text-xs text-[#5A625D]">
                          <span>
                            {item.category} · {item.source}
                          </span>
                          <VerdictText verdict={item.verdict} />
                        </div>
                        <h3 className="text-base font-semibold text-[#171D1A]">
                          {item.productName}
                        </h3>
                        <p className="text-xs text-[#5A625D]">
                          {item.brandName} ·{' '}
                          <span className="font-mono tabular-nums">
                            Batch {item.batchId}
                          </span>
                        </p>
                        <p className="text-xs text-[#5A625D] leading-relaxed">
                          {item.summaryFinding}
                        </p>
                      </div>

                      <div className="pt-3 border-t border-[#E2DDD3] flex items-center justify-between gap-3">
                        <span className="font-mono text-[11px] text-[#5A625D] tabular-nums">
                          {item.bestBeforeDate
                            ? `Best before ${item.bestBeforeDate}`
                            : `FSSAI ${item.fssaiLicense}`}
                        </span>

                        <div className="flex items-center gap-2">
                          {matchedSku && (
                            <button
                              type="button"
                              onClick={() => onSelectSku(matchedSku)}
                              className="px-3 py-1.5 text-xs font-medium text-[#112E24] bg-white border border-[#E2DDD3] hover:border-[#112E24] rounded-full cursor-pointer"
                            >
                              Batch Proof
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              void onDeletePantryItem(item.pantryItemId)
                            }
                            aria-label={`Remove ${item.productName} from pantry`}
                            className="p-1.5 text-[#5A625D] hover:text-[#A62117] border border-[#E2DDD3] rounded-md cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          <div className="space-y-4">
            <h2 className="font-display text-2xl font-semibold text-[#2B151B]">
              Order History
            </h2>
            {orders.length === 0 ? (
              <div className="bg-[#FAF8F4] border border-[#E2DDD3] rounded-2xl p-6 text-xs text-[#5A625D]">
                No orders placed yet. Add any verified batch to your bag to view
                packing date, best-before date, and payment confirmation.
              </div>
            ) : (
              <div className="space-y-4">
                {orders.map((order) => (
                  <div
                    key={order.orderId}
                    className="bg-[#FAF8F4] border border-[#E2DDD3] rounded-2xl p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2DDD3] pb-3 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <Package
                          className="w-4 h-4 text-[#112E24]"
                          aria-hidden="true"
                        />
                        <span className="font-mono font-semibold text-[#171D1A] tabular-nums">
                          {order.orderId}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#112E24] font-medium">
                          {order.status}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#5A625D]">
                          {order.neighbourhood} ({order.bengaluruPincode})
                        </span>
                      </div>
                      <span className="font-mono font-semibold text-[#171D1A] tabular-nums">
                        ₹{order.totalInr.toLocaleString('en-IN')} ({order.paymentMethod})
                      </span>
                    </div>

                    <div className="divide-y divide-[#E2DDD3] text-xs">
                      {order.items.map((item, idx) => (
                        <div
                          key={`${order.orderId}-${item.skuId}-${idx}`}
                          className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div>
                            <span className="font-semibold text-[#171D1A]">
                              {item.quantity}× {item.name}
                            </span>{' '}
                            <span className="text-[#5A625D]">({item.weight})</span>
                          </div>
                          <div className="font-mono text-[#5A625D] tabular-nums">
                            Batch {item.batchId} · Packed {item.packingDate} · Best
                            before {item.bestBeforeDate}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Saved Payment Methods & Transaction Ledger */}
      {tab === 'payments' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-[#FAF8F4] border border-[#E2DDD3] rounded-2xl p-5 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#2B151B] inline-flex items-center gap-1.5">
                  <Wallet className="w-4 h-4 text-[#112E24]" aria-hidden="true" />
                  Payment Gateway Status
                </span>
                <span
                  className={`font-semibold ${
                    gatewayConfigured ? 'text-[#112E24]' : 'text-[#B87333]'
                  }`}
                >
                  {gatewayConfigured ? 'Razorpay Live' : 'Direct Batch Mode'}
                </span>
              </div>
              <p className="text-[#5A625D] leading-relaxed">
                {gatewayConfigured
                  ? 'Razorpay server keys are active for live UPI/Card HMAC signature verification.'
                  : 'Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in server Secrets to enable live Razorpay order capture; direct batch-locked checkout works immediately.'}
              </p>
            </div>

            <div className="bg-[#FAF8F4] border border-[#E2DDD3] rounded-2xl p-5 space-y-4">
              <h2 className="font-display text-xl font-semibold text-[#2B151B]">
                Add UPI or Card
              </h2>
              <form onSubmit={handleAddPmSubmit} className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  {(['UPI', 'Card'] as const).map((type) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setPmType(type)}
                      className={`py-2 font-semibold rounded-lg border cursor-pointer ${
                        pmType === type
                          ? 'bg-[#112E24] text-[#FAF8F4] border-[#112E24]'
                          : 'bg-white text-[#171D1A] border-[#E2DDD3]'
                      }`}
                    >
                      {type === 'UPI' ? 'UPI Handle' : 'Debit / Credit Card'}
                    </button>
                  ))}
                </div>

                <div>
                  <label className="block text-[#5A625D] mb-1">Label</label>
                  <input
                    type="text"
                    value={pmLabel}
                    onChange={(e) => setPmLabel(e.target.value)}
                    placeholder={pmType === 'UPI' ? 'Primary UPI' : 'Personal Card'}
                    className="w-full px-3 py-2 bg-white border border-[#E2DDD3] rounded-lg"
                  />
                </div>

                {pmType === 'UPI' ? (
                  <div>
                    <label className="block text-[#5A625D] mb-1">UPI ID</label>
                    <input
                      type="text"
                      required
                      value={pmUpi}
                      onChange={(e) => setPmUpi(e.target.value)}
                      placeholder="name@okhdfcbank"
                      className="w-full px-3 py-2 font-mono bg-white border border-[#E2DDD3] rounded-lg"
                    />
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[#5A625D] mb-1">Last 4</label>
                      <input
                        type="text"
                        required
                        maxLength={4}
                        value={pmCardLast4}
                        onChange={(e) => setPmCardLast4(e.target.value)}
                        placeholder="1234"
                        className="w-full px-3 py-2 font-mono bg-white border border-[#E2DDD3] rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-[#5A625D] mb-1">Network</label>
                      <select
                        value={pmCardNet}
                        onChange={(e) => setPmCardNet(e.target.value)}
                        className="w-full px-2 py-2 bg-white border border-[#E2DDD3] rounded-lg"
                      >
                        <option value="Visa">Visa</option>
                        <option value="Mastercard">Mastercard</option>
                        <option value="RuPay">RuPay</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[#5A625D] mb-1">Expiry</label>
                      <input
                        type="text"
                        required
                        maxLength={5}
                        value={pmCardExp}
                        onChange={(e) => setPmCardExp(e.target.value)}
                        placeholder="MM/YY"
                        className="w-full px-3 py-2 font-mono bg-white border border-[#E2DDD3] rounded-lg"
                      />
                    </div>
                  </div>
                )}

                <label className="inline-flex items-center gap-2 text-[#171D1A] cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={pmDefault}
                    onChange={(e) => setPmDefault(e.target.checked)}
                    className="accent-[#112E24]"
                  />
                  <span>Set as default for orders &amp; auto-refunds</span>
                </label>

                <button
                  type="submit"
                  disabled={busyId === 'add-pm'}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 bg-[#112E24] hover:bg-[#0A2018] text-[#FAF8F4] font-semibold rounded-full cursor-pointer disabled:opacity-60"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{busyId === 'add-pm' ? 'Saving…' : 'Save Payment Method'}</span>
                </button>
              </form>
            </div>
          </div>

          <div className="lg:col-span-7 space-y-6">
            <div className="bg-[#FAF8F4] border border-[#E2DDD3] rounded-2xl p-5 space-y-4">
              <h2 className="font-display text-xl font-semibold text-[#2B151B]">
                Saved Payment Methods ({paymentMethods.length})
              </h2>
              {paymentMethods.length === 0 ? (
                <p className="text-xs text-[#5A625D]">
                  No UPI ID or card saved yet. Add one on the left for faster
                  refills and recall auto-refund credits.
                </p>
              ) : (
                <div className="divide-y divide-[#E2DDD3]">
                  {paymentMethods.map((pm) => (
                    <div
                      key={pm.methodId}
                      className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex items-center gap-3">
                        <CreditCard
                          className="w-4 h-4 text-[#112E24]"
                          aria-hidden="true"
                        />
                        <div>
                          <p className="font-semibold text-[#171D1A]">
                            {pm.label}
                            {pm.isDefault && (
                              <span className="ml-2 text-[#112E24]">· Default</span>
                            )}
                          </p>
                          <p className="font-mono text-[#5A625D] tabular-nums">
                            {pm.type === 'UPI'
                              ? pm.upiId
                              : `${pm.cardNetwork} •••• ${pm.cardLast4} (Exp ${pm.cardExpiry})`}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {!pm.isDefault && (
                          <button
                            type="button"
                            onClick={() =>
                              void onSetDefaultPaymentMethod(pm.methodId)
                            }
                            className="px-2.5 py-1 border border-[#E2DDD3] rounded-full hover:border-[#112E24] text-[#112E24] cursor-pointer"
                          >
                            Set Default
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void onDeletePaymentMethod(pm.methodId)}
                          aria-label={`Remove ${pm.label}`}
                          className="p-1.5 text-[#5A625D] hover:text-[#A62117] border border-[#E2DDD3] rounded-md cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-[#FAF8F4] border border-[#E2DDD3] rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E2DDD3] flex items-center justify-between">
                <h2 className="font-display text-xl font-semibold text-[#2B151B]">
                  Payment &amp; Auto-Refund Ledger
                </h2>
                <span className="font-mono text-xs text-[#5A625D] tabular-nums">
                  {transactions.length} entries
                </span>
              </div>
              {transactions.length === 0 ? (
                <p className="p-5 text-xs text-[#5A625D]">
                  No transactions recorded yet.
                </p>
              ) : (
                <div className="divide-y divide-[#E2DDD3]">
                  {transactions.map((tx) => (
                    <div
                      key={tx.txId}
                      className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-[#171D1A]">
                          {tx.kind} · {tx.status}
                        </p>
                        <p className="font-mono text-[#5A625D] tabular-nums">
                          {tx.methodLabel} · Ref {tx.gatewayRef}
                        </p>
                      </div>
                      <span
                        className={`font-mono font-semibold tabular-nums ${
                          tx.direction === 'Credit'
                            ? 'text-[#112E24]'
                            : 'text-[#2B151B]'
                        }`}
                      >
                        {tx.direction === 'Credit' ? '+' : '-'}₹
                        {tx.amountInr.toLocaleString('en-IN')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Honest Subscriptions */}
      {tab === 'subscriptions' && (
        <div className="space-y-4">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#2B151B]">
              Honest Subscriptions
            </h2>
            <p className="text-xs text-[#5A625D] mt-0.5">
              Usage-based refills linked to your saved payment method, with
              one-tap skip, pause, or cancel.
            </p>
          </div>

          {subscriptions.length === 0 ? (
            <div className="bg-[#FAF8F4] border border-[#E2DDD3] rounded-2xl p-8 text-center text-xs text-[#5A625D]">
              No active refills yet. Choose &ldquo;Honest Refill&rdquo; on any
              verified jar to schedule automated deliveries.
            </div>
          ) : (
            <div className="bg-[#FAF8F4] border border-[#E2DDD3] rounded-2xl divide-y divide-[#E2DDD3]">
              {subscriptions.map((sub) => (
                <div
                  key={sub.subId}
                  className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#5A625D]">
                      <span
                        className={`font-semibold ${
                          sub.status === 'Active'
                            ? 'text-[#112E24]'
                            : sub.status === 'Paused'
                            ? 'text-[#B87333]'
                            : 'text-[#5A625D]'
                        }`}
                      >
                        {sub.status}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Every {sub.cadenceDays} days
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Next: {sub.status === 'Active' ? sub.nextDeliveryDate : '—'}
                      </span>
                      {sub.skippedCount > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Skipped {sub.skippedCount}×</span>
                        </>
                      )}
                    </div>

                    <h3 className="text-base font-semibold text-[#171D1A]">
                      {sub.productName}
                    </h3>
                    <p className="text-xs text-[#5A625D] font-mono tabular-nums">
                      {sub.weight} · ₹{sub.priceInr.toLocaleString('en-IN')} / jar ·
                      Active Batch {sub.activeBatchId}
                    </p>

                    {paymentMethods.length > 0 && (
                      <div className="pt-1 flex items-center gap-2 text-xs">
                        <span className="text-[#5A625D]">Billing method:</span>
                        <select
                          aria-label={`Payment method for ${sub.productName}`}
                          value={sub.paymentMethodId || ''}
                          onChange={(e) =>
                            void handleSubAction(sub.subId, 'payment', {
                              paymentMethodId: e.target.value,
                            })
                          }
                          className="px-2 py-1 bg-white border border-[#E2DDD3] rounded-md text-xs"
                        >
                          <option value="">Default wallet</option>
                          {paymentMethods.map((pm) => (
                            <option key={pm.methodId} value={pm.methodId}>
                              {pm.label} ({pm.upiId || `•••• ${pm.cardLast4}`})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  {sub.status !== 'Cancelled' ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-1 mr-2">
                        {([15, 30, 45] as const).map((days) => (
                          <button
                            key={days}
                            type="button"
                            disabled={busyId === sub.subId}
                            onClick={() =>
                              void handleSubAction(sub.subId, 'cadence', {
                                cadenceDays: days,
                              })
                            }
                            className={`px-2.5 py-1 text-xs rounded-md border cursor-pointer ${
                              sub.cadenceDays === days
                                ? 'bg-[#F5F2EB] border-[#112E24] text-[#112E24] font-semibold'
                                : 'bg-white border-[#E2DDD3] text-[#5A625D]'
                            }`}
                          >
                            {days}d
                          </button>
                        ))}
                      </div>

                      {sub.status === 'Active' ? (
                        <>
                          <button
                            type="button"
                            disabled={busyId === sub.subId}
                            onClick={() => void handleSubAction(sub.subId, 'skip')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-[#E2DDD3] hover:border-[#112E24] text-[#171D1A] rounded-full cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" aria-hidden="true" />
                            <span>Skip Next</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyId === sub.subId}
                            onClick={() => void handleSubAction(sub.subId, 'pause')}
                            className="px-3 py-1.5 text-xs font-medium bg-white border border-[#E2DDD3] hover:border-[#B87333] text-[#B87333] rounded-full cursor-pointer"
                          >
                            Pause
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === sub.subId}
                          onClick={() => void handleSubAction(sub.subId, 'resume')}
                          className="px-3 py-1.5 text-xs font-semibold bg-[#112E24] text-[#FAF8F4] rounded-full cursor-pointer"
                        >
                          Resume
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={busyId === sub.subId}
                        onClick={() => void handleSubAction(sub.subId, 'cancel')}
                        className="px-3 py-1.5 text-xs font-medium bg-white border border-[#E2DDD3] hover:border-[#A62117] text-[#A62117] rounded-full cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={busyId === sub.subId}
                      onClick={() => void handleSubAction(sub.subId, 'resume')}
                      className="px-3.5 py-1.5 text-xs font-medium bg-white border border-[#E2DDD3] hover:border-[#112E24] text-[#112E24] rounded-full cursor-pointer self-start lg:self-auto"
                    >
                      Restart Refill
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: Account Authentication & Delivery Address */}
      {tab === 'account' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-5 bg-[#FAF8F4] border border-[#E2DDD3] rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-[#112E24]">
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
              <h2 className="font-display text-xl font-semibold text-[#2B151B]">
                Authenticated Account
              </h2>
            </div>
            <p className="text-xs text-[#5A625D] leading-relaxed">
              Signed in as <strong className="text-[#171D1A]">{profile.email}</strong>.
              Your session token is held strictly in memory for security.
            </p>
            <button
              type="button"
              onClick={() => void onAuthLogout()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold border border-[#E2DDD3] hover:border-[#A62117] text-[#A62117] rounded-full cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </div>

          <div className="lg:col-span-7 bg-[#FAF8F4] border border-[#E2DDD3] rounded-2xl p-6 space-y-4">
            <h2 className="font-display text-xl font-semibold text-[#2B151B]">
              Delivery &amp; Recall Alert Settings
            </h2>
            <form onSubmit={handleProfileSave} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[#5A625D] mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-[#E2DDD3] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[#5A625D] mb-1">Phone</label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-[#E2DDD3] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[#5A625D] mb-1">
                    Delivery Pincode (6 digits)
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={defaultPincode}
                    onChange={(e) => setDefaultPincode(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-white border border-[#E2DDD3] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[#5A625D] mb-1">
                    Household Size
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={15}
                    value={householdSize}
                    onChange={(e) =>
                      setHouseholdSize(Number(e.target.value) || 2)
                    }
                    className="w-full px-3 py-2 font-mono bg-white border border-[#E2DDD3] rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[#5A625D] mb-1">
                  Delivery Address
                </label>
                <input
                  type="text"
                  value={defaultAddress}
                  onChange={(e) => setDefaultAddress(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-[#E2DDD3] rounded-lg"
                />
              </div>

              <div className="flex flex-wrap gap-6 pt-1">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={recallAlertsEmail}
                    onChange={(e) => setRecallAlertsEmail(e.target.checked)}
                    className="accent-[#112E24]"
                  />
                  <span>Email notifications for matched Recall Radar batches</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={recallAlertsSms}
                    onChange={(e) => setRecallAlertsSms(e.target.checked)}
                    className="accent-[#112E24]"
                  />
                  <span>SMS alerts for high-severity recalls</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={busyId === 'save-profile'}
                className="px-5 py-2.5 bg-[#112E24] hover:bg-[#0A2018] text-[#FAF8F4] font-semibold rounded-full cursor-pointer disabled:opacity-60"
              >
                {busyId === 'save-profile' ? 'Saving…' : 'Save Profile'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB 5: Operator Lab & Batch Publisher */}
      {tab === 'operator' && renderOperatorPanel()}
    </section>
  );
}
