import { useId } from 'react';
import { cn } from '@/utils/misc';

interface BrandMarkProps {
  size?: number;
  className?: string;
}

/**
 * 自绘品牌标识：靛蓝渐变圆角方块 + 轨道 + 四芒星 + 星点。
 * 寓意「AI 项目经理 @ 项目轨道中心」；全部内联 SVG，离线可用。
 */
export function BrandMark({ size = 40, className }: BrandMarkProps) {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9]/g, '');
  const bgId = `bm-bg-${uid}`;
  const shineId = `bm-shine-${uid}`;

  return (
    <svg
      className={cn('brand-mark', className)}
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      role="img"
      aria-label="来报品牌标识"
    >
      <defs>
        <linearGradient id={bgId} x1="4" y1="2" x2="44" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#7695FF" />
          <stop offset="0.52" stopColor="#3B63FF" />
          <stop offset="1" stopColor="#1E36C8" />
        </linearGradient>
        <radialGradient id={shineId} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(14 9) rotate(48) scale(30)">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.42" />
          <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect x="2" y="2" width="44" height="44" rx="13" fill={`url(#${bgId})`} />
      <rect x="2" y="2" width="44" height="44" rx="13" fill={`url(#${shineId})`} />
      <rect x="2.75" y="2.75" width="42.5" height="42.5" rx="12.25" stroke="#FFFFFF" strokeOpacity="0.3" strokeWidth="1.5" />
      <g className="brand-mark__orbit" style={{ transformOrigin: '24px 24px' }}>
        <ellipse cx="24" cy="24" rx="16" ry="7.6" transform="rotate(-32 24 24)" stroke="#FFFFFF" strokeOpacity="0.58" strokeWidth="1.7" />
        <circle cx="36.4" cy="15.4" r="2.1" fill="#FFE29A" />
      </g>
      <path className="brand-mark__star" d="M24 11.6 27.5 20.5 36.4 24 27.5 27.5 24 36.4 20.5 27.5 11.6 24 20.5 20.5Z" fill="#FFFFFF" />
      <circle cx="24" cy="24" r="2.3" fill="#335CFF" />
    </svg>
  );
}

interface BrandWordmarkProps {
  size?: number;
  inverse?: boolean;
  subtitle?: string;
  /** 在「来报」右上角展示的小版本号（如 0.1.0 → v0.1.0）。 */
  version?: string;
  className?: string;
}

export function BrandWordmark({ size = 40, inverse = false, subtitle = '飞书 AI 虚拟项目经理', version, className }: BrandWordmarkProps) {
  const versionLabel = version ? `v${String(version).replace(/^v/i, '')}` : '';
  return (
    <div className={cn('brand-wordmark', inverse && 'brand-wordmark--inverse', className)}>
      <BrandMark size={size} />
      <div className="brand-wordmark__text">
        <span className="brand-wordmark__name-row">
          <span className="brand-wordmark__name">来报</span>
          {versionLabel ? (
            <span className="brand-wordmark__version" title={`FSPM ${versionLabel}`}>
              {versionLabel}
            </span>
          ) : null}
        </span>
        <span className="brand-wordmark__meta">{subtitle}</span>
      </div>
    </div>
  );
}
