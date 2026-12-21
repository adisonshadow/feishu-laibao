import { Link, useLocation } from 'react-router-dom';
import {
  ArrowLeftOutlined,
  ArrowRightOutlined,
  CheckSquareOutlined,
  HistoryOutlined,
  SettingOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { BrandMark } from '@/components/BrandMark';

const QUICK_LINKS = [
  { to: '/groups', label: '项目群组', icon: <TeamOutlined /> },
  { to: '/tasks', label: '项目任务', icon: <CheckSquareOutlined /> },
  { to: '/archives', label: '历史存档', icon: <HistoryOutlined /> },
  { to: '/config', label: '配置中心', icon: <SettingOutlined /> },
];

export function NotFoundPage() {
  const location = useLocation();
  const path = `${location.pathname}${location.search}`;

  return (
    <div className="nf page-enter">
      <div className="nf__glow" aria-hidden="true" />
      <div className="nf__grid" aria-hidden="true" />
      <div className="nf__inner">
        <div className="nf__art" aria-hidden="true">
          <svg viewBox="0 0 420 300" fill="none">
            <defs>
              <linearGradient id="nf-num" x1="60" y1="60" x2="360" y2="250" gradientUnits="userSpaceOnUse">
                <stop stopColor="#8FA6FF" />
                <stop offset="0.55" stopColor="#335CFF" />
                <stop offset="1" stopColor="#2038C7" />
              </linearGradient>
            </defs>
            <ellipse cx="210" cy="150" rx="188" ry="72" transform="rotate(-14 210 150)" stroke="#C7D2FE" strokeWidth="1.6" strokeDasharray="4 8" />
            <ellipse cx="210" cy="150" rx="160" ry="118" stroke="#DCE4FF" strokeWidth="1.4" />
            <circle cx="360" cy="104" r="7" fill="#FFC86B" />
            <circle cx="58" cy="190" r="5" fill="#12B76A" />
            <circle cx="330" cy="240" r="4" fill="#A9BAFF" />
            <circle cx="86" cy="70" r="3.4" fill="#A9BAFF" />
            <text x="210" y="187" textAnchor="middle" fontFamily="'Segoe UI', 'PingFang SC', sans-serif" fontWeight="800" fontSize="138" letterSpacing="-6" fill="url(#nf-num)">
              404
            </text>
            <path d="M210 44l6.4 16.4L233 67l-16.6 6.6L210 90l-6.4-16.4L187 67l16.6-6.6L210 44z" fill="#FFC86B" />
          </svg>
        </div>
        <div className="nf__brand">
          <BrandMark size={34} />
          <span>来报 · 飞书 AI 虚拟项目经理</span>
        </div>
        <div className="eyebrow nf__eyebrow">
          <span className="eyebrow__mark" aria-hidden="true" />
          LOST IN THE WORKSPACE
        </div>
        <h1 className="nf__title">这个页面走丢了</h1>
        <p className="nf__desc">
          你访问的地址可能已经移动、被归档，或者从未存在过。别担心，来报里的项目数据都还好好的。
        </p>
        <div className="nf__path">
          <span className="nf__path-label">当前路径</span>
          <code className="mono">{path}</code>
        </div>
        <div className="nf__actions">
          <Link to="/" className="btn btn--primary btn--lg">
            <ArrowLeftOutlined aria-hidden="true" />
            返回总览
          </Link>
          <Link to="/groups" className="btn btn--ghost btn--lg">
            查看项目群组
            <ArrowRightOutlined aria-hidden="true" />
          </Link>
        </div>
        <div className="nf__quick">
          <span className="nf__quick-label">或者去这些地方看看</span>
          <div className="nf__quick-links">
            {QUICK_LINKS.map((item) => (
              <Link to={item.to} key={item.to} className="nf__quick-link">
                {item.icon}
                <span>{item.label}</span>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
