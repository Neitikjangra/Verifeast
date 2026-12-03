import QRCode from 'qrcode';
import { createContext, useContext, useEffect, useState } from 'react';
import type { FoodCategory } from '../types/verifeast';

interface PublicQrContextValue {
  publicAppUrl?: string;
  onVerifyCode?: (code: string) => void;
}

export const PublicQrContext = createContext<PublicQrContextValue>({});

function isPreviewProxyOrigin(origin: string): boolean {
  const lower = origin.toLowerCase();
  return (
    lower.includes('aistudio') ||
    lower.includes('ais-dev-') ||
    lower.includes('ais-pre-') ||
    lower.includes('.run.app')
  );
}

interface BatchQrCodeProps {
  hash: string;
  verifyCode?: string;
  size?: number;
  showLink?: boolean;
  linkLabel?: string;
}

export function BatchQrCode({
  hash,
  verifyCode,
  size = 84,
  showLink = false,
  linkLabel = 'Open Product Directly →',
}: BatchQrCodeProps) {
  const { publicAppUrl, onVerifyCode } = useContext(PublicQrContext);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const code = verifyCode || hash;
  const verifyHref = `/?verify=${encodeURIComponent(code)}`;

  const resolvedOrigin = (() => {
    if (publicAppUrl && !isPreviewProxyOrigin(publicAppUrl)) {
      return publicAppUrl.replace(/\/+$/, '');
    }
    if (typeof window !== 'undefined') {
      const customOrigin = window.localStorage
        .getItem('verifeast_public_url')
        ?.trim()
        .replace(/\/+$/, '');
      if (
        customOrigin &&
        /^https?:\/\//i.test(customOrigin) &&
        !isPreviewProxyOrigin(customOrigin)
      ) {
        return customOrigin;
      }
      if (!isPreviewProxyOrigin(window.location.origin)) {
        return window.location.origin;
      }
    }
    return '';
  })();

  const targetUrl = resolvedOrigin ? `${resolvedOrigin}${verifyHref}` : verifyHref;
  const isExternalUrlReady = /^https?:\/\//i.test(targetUrl);

  useEffect(() => {
    let active = true;
    const qrPayload = isExternalUrlReady ? targetUrl : `verifeast://verify/${code}`;

    QRCode.toDataURL(qrPayload, {
      width: size * 2,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#153B2E',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl(null);
      });

    return () => {
      active = false;
    };
  }, [targetUrl, isExternalUrlReady, code, size]);

  return (
    <div className="inline-flex flex-col items-center gap-1.5 shrink-0">
      <div
        className="bg-white p-1.5 border border-[#DFDAD0] rounded-sm flex items-center justify-center"
        style={{ width: size + 12, height: size + 12 }}
      >
        {qrDataUrl ? (
          <img
            src={qrDataUrl}
            width={size}
            height={size}
            alt={`Scannable QR verification certificate for ${code}`}
            className="block w-full h-full object-contain"
          />
        ) : (
          <div className="w-full h-full bg-[#F7F5EF] animate-pulse" />
        )}
      </div>
      {showLink && (
        <div className="flex flex-col items-center gap-0.5 text-center">
          <a
            href={verifyHref}
            onClick={(e) => {
              if (onVerifyCode) {
                e.preventDefault();
                onVerifyCode(code);
              }
            }}
            className="font-mono text-[10px] font-medium text-[#153B2E] hover:underline whitespace-nowrap cursor-pointer"
          >
            {linkLabel}
          </a>
          <span className="text-[10px] text-[#5C645E] max-w-[155px] leading-tight">
            {isExternalUrlReady
              ? 'Scan QR to open product directly'
              : 'Direct product QR · Verified without platform links'}
          </span>
        </div>
      )}
    </div>
  );
}

interface ApothecaryImageProps {
  src?: string;
  alt: string;
  category: FoodCategory | string;
  batchId?: string;
  title?: string;
  className?: string;
}

export function ApothecaryImage({
  src,
  alt,
  category,
  batchId,
  title,
  className = '',
}: ApothecaryImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#F2EFE7] border-b border-[#E4DFD3] p-6 text-center ${className}`}
      >
        <svg
          viewBox="0 0 80 96"
          className="w-16 h-20 text-[#153B2E]/80 mb-3"
          fill="none"
          aria-hidden="true"
        >
          <rect
            x="24"
            y="8"
            width="32"
            height="10"
            rx="2"
            fill="#B86E14"
            fillOpacity="0.22"
            stroke="#153B2E"
            strokeWidth="1.5"
          />
          <path
            d="M20 24C20 20.6863 22.6863 18 26 18H54C57.3137 18 60 20.6863 60 24V78C60 83.5228 55.5228 88 50 88H30C24.4772 88 20 83.5228 20 78V24Z"
            fill="#FFFFFF"
            stroke="#153B2E"
            strokeWidth="1.5"
          />
          <rect
            x="26"
            y="36"
            width="28"
            height="32"
            rx="1"
            fill="#F9F7F2"
            stroke="#E4DFD3"
            strokeWidth="1"
          />
          <line
            x1="31"
            y1="46"
            x2="49"
            y2="46"
            stroke="#153B2E"
            strokeWidth="1.5"
          />
          <line
            x1="31"
            y1="53"
            x2="45"
            y2="53"
            stroke="#B86E14"
            strokeWidth="1.5"
          />
          <line
            x1="31"
            y1="60"
            x2="42"
            y2="60"
            stroke="#5C645E"
            strokeWidth="1.2"
          />
        </svg>
        <p className="text-xs font-medium text-[#5C645E]">{category}</p>
        {title && (
          <p className="text-sm font-semibold text-[#181E1B] mt-0.5 line-clamp-1">
            {title}
          </p>
        )}
        {batchId && (
          <p className="font-mono text-[11px] text-[#153B2E] mt-1 tabular-nums">
            {batchId}
          </p>
        )}
      </div>
    );
  }

  const isRetailPackPhoto = src.startsWith('https://images.openfoodfacts.org');

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={
        isRetailPackPhoto
          ? `${className.replace('object-cover', 'object-contain')} bg-white p-3`
          : className
      }
    />
  );
}
