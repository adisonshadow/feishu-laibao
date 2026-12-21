import type { CSSProperties } from 'react';

export type EmptyVariant = 'groups' | 'tasks' | 'archives' | 'search' | 'automation' | 'activity' | 'briefs' | 'default';

const S = { width: '100%', height: '100%', display: 'block' } as const;

/** 空态插画：统一的靛蓝/琥珀/薄荷几何语言，全部内联 SVG。 */
export function EmptyArt({ variant = 'default', style }: { variant?: EmptyVariant; style?: CSSProperties }) {
  return (
    <div className="empty-art" style={style} aria-hidden="true">
      <svg viewBox="0 0 160 120" fill="none" style={S}>
        <circle cx="80" cy="60" r="48" fill="#EEF2FF" />
        <circle cx="80" cy="60" r="56" stroke="#D9E1FA" strokeWidth="1.4" strokeDasharray="2 7" strokeLinecap="round" />
        <ellipse cx="80" cy="104" rx="42" ry="7" fill="#E2E7F4" />
        {variant === 'groups' && <GroupsArt />}
        {variant === 'tasks' && <TasksArt />}
        {variant === 'archives' && <ArchivesArt />}
        {variant === 'search' && <SearchArt />}
        {variant === 'automation' && <AutomationArt />}
        {variant === 'activity' && <ActivityArt />}
        {variant === 'briefs' && <BriefsArt />}
        {variant === 'default' && <DefaultArt />}
      </svg>
    </div>
  );
}

function GroupsArt() {
  return (
    <g>
      <path d="M95 30l4.2 7.9 8.8 1.4-6.4 6.2 1.5 8.7-8.1-4.2-8.1 4.2 1.5-8.7-6.4-6.2 8.8-1.4L95 30z" fill="#FFC86B" />
      <rect x="34" y="34" width="60" height="42" rx="13" fill="#FFFFFF" stroke="#C3CFF7" strokeWidth="1.6" />
      <path d="M52 75l0 9 11-9z" fill="#FFFFFF" stroke="#C3CFF7" strokeWidth="1.6" strokeLinejoin="round" />
      <rect x="51" y="75" width="12" height="2.5" fill="#FFFFFF" />
      <circle cx="54" cy="55" r="4" fill="#335CFF" />
      <circle cx="67" cy="55" r="4" fill="#8FA6FF" />
      <circle cx="80" cy="55" r="4" fill="#C7D2FE" />
      <rect x="84" y="58" width="40" height="30" rx="11" fill="#335CFF" />
      <path d="M113 86l0 7-8-7z" fill="#335CFF" />
      <circle cx="95" cy="73" r="3" fill="#FFFFFF" fillOpacity="0.95" />
      <circle cx="104" cy="73" r="3" fill="#FFFFFF" fillOpacity="0.75" />
      <circle cx="113" cy="73" r="3" fill="#FFFFFF" fillOpacity="0.55" />
      <rect x="119" y="37" width="11" height="11" rx="5.5" fill="#12B76A" />
      <path d="M122.6 42.6l2.1 2.1 3.8-4" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );
}

function TasksArt() {
  return (
    <g>
      <path d="M37 37l2.8 5.3 5.9.9-4.3 4.2 1 5.8-5.4-2.8-5.4 2.8 1-5.8-4.3-4.2 5.9-.9L37 37z" fill="#FFC86B" />
      <rect x="48" y="22" width="66" height="76" rx="13" fill="#FFFFFF" stroke="#C3CFF7" strokeWidth="1.6" />
      <rect x="62" y="17" width="38" height="11" rx="5.5" fill="#335CFF" />
      <circle cx="81" cy="22.5" r="2.6" fill="#FFFFFF" />
      <rect x="61" y="42" width="14" height="14" rx="7" fill="#ECFDF3" />
      <path d="M65.7 49.2l2.6 2.7 4.4-5.2" stroke="#12B76A" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="81" y="45" width="22" height="5" rx="2.5" fill="#C7D2FE" />
      <rect x="81" y="52" width="14" height="3.5" rx="1.75" fill="#E4E9F6" />
      <circle cx="68" cy="70" r="7" fill="#EEF2FF" stroke="#93A9FF" strokeWidth="1.5" />
      <rect x="81" y="65" width="22" height="5" rx="2.5" fill="#C7D2FE" />
      <rect x="81" y="72" width="16" height="3.5" rx="1.75" fill="#E4E9F6" />
      <circle cx="68" cy="89" r="7" fill="#FFF7E6" stroke="#F5B84B" strokeWidth="1.5" />
      <path d="M68 85.5v4.2M68 92.2v.3" stroke="#E59612" strokeWidth="1.8" strokeLinecap="round" />
      <rect x="81" y="84" width="18" height="5" rx="2.5" fill="#C7D2FE" />
      <rect x="81" y="91" width="12" height="3.5" rx="1.75" fill="#E4E9F6" />
      <circle cx="117" cy="34" r="13" fill="#12B76A" />
      <path d="M111.5 34.2l3.7 3.8 6.3-7.3" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="40" cy="76" r="2.4" fill="#A9BAFF" />
      <circle cx="126" cy="78" r="3.2" fill="#C7D2FE" />
    </g>
  );
}

function ArchivesArt() {
  return (
    <g>
      <g transform="rotate(-9 80 60)">
        <rect x="51" y="34" width="58" height="46" rx="9" fill="#DCE4FF" stroke="#B9C7FA" strokeWidth="1.4" />
      </g>
      <g transform="rotate(6 80 60)">
        <rect x="48" y="38" width="64" height="44" rx="9" fill="#FFFFFF" stroke="#C3CFF7" strokeWidth="1.6" />
        <rect x="58" y="48" width="26" height="4.5" rx="2.25" fill="#C7D2FE" />
        <rect x="58" y="57" width="40" height="3.5" rx="1.75" fill="#E4E9F6" />
        <rect x="58" y="64" width="32" height="3.5" rx="1.75" fill="#E4E9F6" />
      </g>
      <rect x="40" y="58" width="80" height="34" rx="10" fill="#335CFF" />
      <rect x="35" y="49" width="90" height="17" rx="8" fill="#2746D9" />
      <rect x="68" y="54" width="24" height="7" rx="3.5" fill="#FFFFFF" fillOpacity="0.35" />
      <rect x="52" y="70" width="28" height="4.5" rx="2.25" fill="#FFFFFF" fillOpacity="0.85" />
      <rect x="52" y="79" width="18" height="4" rx="2" fill="#FFFFFF" fillOpacity="0.45" />
      <circle cx="112" cy="76" r="8" fill="#12B76A" />
      <path d="M108.3 76.2l2.5 2.5 4-4.5" stroke="#FFFFFF" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="121" cy="34" r="13" fill="#FFFFFF" stroke="#F5B84B" strokeWidth="2" />
      <path d="M121 27.8V34l4 2.6" stroke="#E59612" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M35 36l2.3 4.4 4.7.7-3.5 3.4.8 4.7-4.3-2.3-4.3 2.3.8-4.7-3.5-3.4 4.7-.7L35 36z" fill="#FFC86B" />
    </g>
  );
}

function SearchArt() {
  return (
    <g>
      <circle cx="72" cy="54" r="26" fill="#FFFFFF" stroke="#335CFF" strokeWidth="3.4" />
      <circle cx="72" cy="54" r="18" stroke="#C7D2FE" strokeWidth="1.6" strokeDasharray="3 4" />
      <path d="M64 51h16M64 57h11" stroke="#A9BAFF" strokeWidth="3" strokeLinecap="round" />
      <path d="M91 73l17 17" stroke="#335CFF" strokeWidth="5.5" strokeLinecap="round" />
      <circle cx="116" cy="34" r="3.2" fill="#FFC86B" />
      <circle cx="39" cy="77" r="3" fill="#A9BAFF" />
      <circle cx="118" cy="88" r="4.4" fill="#DCE4FF" />
      <path d="M36 34l2 4 4 .6-3 2.9.7 4-3.7-2-3.7 2 .7-4-3-2.9 4-.6 2-4z" fill="#FFC86B" />
    </g>
  );
}

function AutomationArt() {
  return (
    <g>
      <ellipse cx="80" cy="60" rx="50" ry="23" transform="rotate(-24 80 60)" stroke="#B9C7FA" strokeWidth="1.7" strokeDasharray="4 5" />
      <ellipse cx="80" cy="60" rx="45" ry="19" transform="rotate(34 80 60)" stroke="#C7D2FE" strokeWidth="1.7" />
      <circle cx="80" cy="60" r="21" fill="#335CFF" />
      <path d="M83.4 42.6l-13.2 20h9.4l-2.6 14.8 13.6-20.6h-9.5l2.3-14.2z" fill="#FFFFFF" />
      <circle cx="43" cy="40" r="8" fill="#FFFFFF" stroke="#F5B84B" strokeWidth="2" />
      <circle cx="43" cy="40" r="2.6" fill="#F59E0B" />
      <circle cx="121" cy="77" r="8" fill="#FFFFFF" stroke="#12B76A" strokeWidth="2" />
      <circle cx="121" cy="77" r="2.6" fill="#12B76A" />
      <circle cx="116" cy="29" r="5" fill="#FFC86B" />
      <circle cx="36" cy="77" r="3.2" fill="#A9BAFF" />
    </g>
  );
}

function ActivityArt() {
  return (
    <g>
      <rect x="30" y="30" width="100" height="60" rx="13" fill="#FFFFFF" stroke="#C3CFF7" strokeWidth="1.6" />
      <rect x="42" y="42" width="24" height="4.5" rx="2.25" fill="#C7D2FE" />
      <rect x="100" y="42" width="18" height="4.5" rx="2.25" fill="#E4E9F6" />
      <path d="M42 73l14-8 12 5 13-15 11 9 13-13 17 8" stroke="#335CFF" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="56" cy="65" r="3.6" fill="#FFFFFF" stroke="#335CFF" strokeWidth="2.4" />
      <circle cx="81" cy="55" r="3.6" fill="#FFFFFF" stroke="#335CFF" strokeWidth="2.4" />
      <circle cx="105" cy="64" r="3.6" fill="#FFFFFF" stroke="#335CFF" strokeWidth="2.4" />
      <circle cx="122" cy="64" r="5" fill="#12B76A" />
      <path d="M119.8 64.2l1.6 1.6 2.6-3" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="34" cy="28" r="3.2" fill="#FFC86B" />
      <circle cx="128" cy="93" r="3.2" fill="#C7D2FE" />
    </g>
  );
}

function BriefsArt() {
  return (
    <g>
      <rect x="44" y="25" width="56" height="70" rx="11" fill="#FFFFFF" stroke="#C3CFF7" strokeWidth="1.6" />
      <rect x="62" y="20" width="34" height="10" rx="5" fill="#335CFF" />
      <rect x="55" y="43" width="34" height="5" rx="2.5" fill="#C7D2FE" />
      <rect x="55" y="54" width="20" height="3.6" rx="1.8" fill="#E4E9F6" />
      <rect x="55" y="66" width="34" height="4.5" rx="2.25" fill="#E4E9F6" />
      <rect x="55" y="76" width="26" height="4.5" rx="2.25" fill="#E4E9F6" />
      <g transform="rotate(10 110 62)">
        <rect x="92" y="38" width="38" height="48" rx="9" fill="#EEF2FF" stroke="#93A9FF" strokeWidth="1.6" />
        <rect x="100" y="49" width="22" height="5" rx="2.5" fill="#335CFF" />
        <rect x="100" y="59" width="16" height="3.5" rx="1.75" fill="#A9BAFF" />
        <rect x="100" y="67" width="20" height="3.5" rx="1.75" fill="#C7D2FE" />
        <rect x="100" y="75" width="12" height="3.5" rx="1.75" fill="#C7D2FE" />
      </g>
      <path d="M39 35l2.4 4.7 5.1.7-3.7 3.6.9 5.1-4.7-2.5-4.7 2.5.9-5.1-3.7-3.6 5.1-.7L39 35z" fill="#FFC86B" />
      <circle cx="128" cy="94" r="8" fill="#12B76A" />
      <path d="M124.3 94.2l2.5 2.5 4-4.5" stroke="#FFFFFF" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );
}

function DefaultArt() {
  return (
    <g>
      <circle cx="80" cy="60" r="28" fill="#FFFFFF" stroke="#C3CFF7" strokeWidth="1.6" />
      <ellipse cx="80" cy="60" rx="38" ry="15" transform="rotate(-25 80 60)" stroke="#335CFF" strokeWidth="2" strokeDasharray="4 5" />
      <path d="M80 37l6.2 16.8L103 60l-16.8 6.2L80 83l-6.2-16.8L57 60l16.8-6.2L80 37z" fill="#335CFF" />
      <circle cx="80" cy="60" r="4.8" fill="#FFFFFF" />
      <circle cx="114" cy="35" r="5" fill="#FFC86B" />
      <circle cx="41" cy="79" r="3.4" fill="#A9BAFF" />
      <circle cx="120" cy="88" r="3.4" fill="#C7D2FE" />
    </g>
  );
}
