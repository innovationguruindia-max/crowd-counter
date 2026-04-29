import { useNavigate } from 'react-router-dom';
import { useAppStore, MODES } from '../store/useAppStore.jsx';
import { Users, ScanLine, Activity, History, Zap, AlertTriangle } from 'lucide-react';

const MODES_CONFIG = [
  {
    id: MODES.STATIC,
    label: 'Static Count',
    icon: Users,
    description: 'Multi-scale AI detection with density estimation. Handles dense crowds, aerial views, and uploaded photos. Best for large gatherings.',
    tags: ['Dense Crowd', 'Upload Photo', 'Aerial View', 'Assembly'],
    color: 'from-indigo-500 to-purple-600',
    glow: 'rgba(99, 102, 241, 0.4)',
  },
  {
    id: MODES.PANORAMIC,
    label: 'Panoramic Crowd',
    icon: ScanLine,
    description: 'Sweep your camera across a large area. Tracks unique people to avoid duplicate counts.',
    tags: ['Stadium', 'Auditorium', 'Hall'],
    color: 'from-purple-500 to-pink-600',
    glow: 'rgba(168, 85, 247, 0.4)',
  },
  {
    id: MODES.LIVE,
    label: 'Live Continuous',
    icon: Activity,
    description: 'Real-time tracking at entrances and exits. Counts entries and exits as people move through.',
    tags: ['Entrance', 'Queue', 'Passageway'],
    color: 'from-emerald-500 to-teal-600',
    glow: 'rgba(16, 185, 129, 0.4)',
  },
];

export default function ModeSelect() {
  const navigate = useNavigate();
  const { dispatch } = useAppStore();

  const handleSelect = (modeId) => {
    dispatch({ type: 'SET_MODE', payload: modeId });
    dispatch({ type: 'RESET_COUNT' });
    navigate('/camera');
  };

  return (
    <div className="flex flex-col min-h-screen page-scroll" style={{ background: 'var(--bg)' }}>
      {/* Header */}
      <div className="safe-top px-6 pt-8 pb-4">
        <div className="flex items-center gap-3 mb-2">
          <div
            className="w-10 h-10 rounded-2xl flex items-center justify-center text-xl"
            style={{ background: 'linear-gradient(135deg, #6366f1, #a855f7)' }}
          >
            👥
          </div>
          <div>
            <h1 className="text-xl font-bold" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>
              CrowdCount<span className="gradient-text">AI</span>
            </h1>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Powered by TensorFlow.js</p>
          </div>
        </div>

        {/* Tagline */}
        <div className="mt-6">
          <h2 className="text-3xl font-black leading-tight mb-2" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>
            Choose Your<br />
            <span className="gradient-text">Counting Mode</span>
          </h2>
          <p style={{ color: 'var(--text-muted)' }} className="text-sm">
            AI-powered real-time crowd detection using your camera
          </p>
        </div>
      </div>

      {/* Live badge */}
      <div className="px-6 mb-4">
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full glass text-xs font-semibold">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          <span style={{ color: 'var(--text-muted)' }}>Real-time AI detection active</span>
          <Zap size={10} className="text-yellow-400" />
        </div>
      </div>

      {/* Mode cards */}
      <div className="px-4 flex flex-col gap-4 pb-8">
        {MODES_CONFIG.map((mode, i) => {
          const Icon = mode.icon;
          return (
            <button
              key={mode.id}
              id={`mode-${mode.id}`}
              className="mode-card text-left p-5 w-full"
              style={{ animationDelay: `${i * 0.1}s` }}
              onClick={() => handleSelect(mode.id)}
            >
              <div className="flex items-start gap-4">
                {/* Icon */}
                <div
                  className={`w-14 h-14 rounded-2xl flex items-center justify-center flex-shrink-0 bg-gradient-to-br ${mode.color}`}
                  style={{ boxShadow: `0 4px 16px ${mode.glow}` }}
                >
                  <Icon size={26} color="white" />
                </div>

                {/* Content */}
                <div className="flex-1 min-w-0">
                  <h3 className="font-bold text-base mb-1" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>
                    {mode.label}
                  </h3>
                  <p className="text-xs leading-relaxed mb-3" style={{ color: 'var(--text-muted)' }}>
                    {mode.description}
                  </p>
                  {/* Tags */}
                  <div className="flex flex-wrap gap-1.5">
                    {mode.tags.map(tag => (
                      <span
                        key={tag}
                        className="px-2 py-0.5 rounded-full text-xs font-medium"
                        style={{ background: 'rgba(99,102,241,0.15)', color: '#a5b4fc' }}
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Arrow */}
                <div className="flex-shrink-0 mt-1">
                  <div
                    className="w-7 h-7 rounded-full flex items-center justify-center"
                    style={{ background: 'rgba(99,102,241,0.15)' }}
                  >
                    <span style={{ color: '#6366f1', fontSize: 14 }}>›</span>
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* History button */}
      <div className="px-4 pb-safe-bottom pb-8 flex flex-col gap-2">
        <button
          id="btn-history"
          className="btn-ghost w-full py-4 flex items-center justify-center gap-2 text-sm font-medium"
          onClick={() => navigate('/history')}
        >
          <History size={16} />
          View Counting History
        </button>
        <button
          id="btn-reports"
          className="w-full py-3 flex items-center justify-center gap-2 text-xs font-medium rounded-xl"
          style={{ background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.2)', color: '#fbbf24' }}
          onClick={() => navigate('/reports')}
        >
          <AlertTriangle size={14} />
          Bug Reports
        </button>
      </div>
    </div>
  );
}
