import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getAllSessions, deleteSession, clearAllSessions } from '../utils/db';
import { MODES } from '../store/useAppStore.jsx';
import { ArrowLeft, Trash2, Trash, Users, ScanLine, Activity, ImageOff } from 'lucide-react';

const MODE_META = {
  [MODES.STATIC]: { label: 'Static Count', icon: Users, color: '#6366f1', bg: 'rgba(99,102,241,0.15)' },
  [MODES.PANORAMIC]: { label: 'Panoramic', icon: ScanLine, color: '#a855f7', bg: 'rgba(168,85,247,0.15)' },
  [MODES.LIVE]: { label: 'Live Continuous', icon: Activity, color: '#10b981', bg: 'rgba(16,185,129,0.15)' },
};

export default function History() {
  const navigate = useNavigate();
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const data = await getAllSessions();
    setSessions(data);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const handleDelete = async (id) => {
    await deleteSession(id);
    setSessions(s => s.filter(x => x.id !== id));
  };

  const handleClearAll = async () => {
    if (!window.confirm('Delete all history?')) return;
    await clearAllSessions();
    setSessions([]);
  };

  const fmtDate = (iso) => {
    const d = new Date(iso);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
      + ' • ' + d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div className="flex flex-col min-h-screen page-scroll" style={{ background: 'var(--bg)' }}>
      {/* Header */}
      <div className="safe-top glass px-4 pt-4 pb-4 flex items-center justify-between sticky top-0 z-10">
        <div className="flex items-center gap-3">
          <button id="btn-back-history" onClick={() => navigate('/')}
            className="w-9 h-9 rounded-full flex items-center justify-center btn-ghost">
            <ArrowLeft size={18} />
          </button>
          <div>
            <h1 className="font-bold text-base" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>History</h1>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{sessions.length} session{sessions.length !== 1 ? 's' : ''}</p>
          </div>
        </div>
        {sessions.length > 0 && (
          <button id="btn-clear-all" onClick={handleClearAll}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium"
            style={{ background: 'rgba(239,68,68,0.15)', color: '#ef4444' }}>
            <Trash size={12} /> Clear All
          </button>
        )}
      </div>

      <div className="flex-1 px-4 py-4">
        {loading && (
          <div className="flex flex-col items-center justify-center py-20 gap-3">
            <div className="spinner" />
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Loading history…</p>
          </div>
        )}

        {!loading && sessions.length === 0 && (
          <div className="flex flex-col items-center justify-center py-24 gap-4 text-center">
            <div className="w-20 h-20 rounded-3xl flex items-center justify-center" style={{ background: 'rgba(99,102,241,0.1)' }}>
              <ImageOff size={32} style={{ color: '#6366f1' }} />
            </div>
            <div>
              <p className="font-semibold text-base mb-1">No sessions yet</p>
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Start counting to save your first session</p>
            </div>
            <button id="btn-start-counting" className="btn-primary px-6 py-3 text-sm mt-2" onClick={() => navigate('/')}>
              Start Counting
            </button>
          </div>
        )}

        {!loading && sessions.length > 0 && (
          <div className="flex flex-col gap-3">
            {sessions.map((session) => {
              const meta = MODE_META[session.mode] || MODE_META[MODES.STATIC];
              const ModeIcon = meta.icon;
              return (
                <div key={session.id} id={`session-${session.id}`} className="history-card overflow-hidden flex gap-0">
                  {/* Thumbnail */}
                  <div className="w-24 h-24 flex-shrink-0 relative" style={{ background: 'rgba(0,0,0,0.3)' }}>
                    {session.imageDataUrl ? (
                      <img src={session.imageDataUrl} alt="snapshot" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <ImageOff size={20} style={{ color: 'var(--text-muted)' }} />
                      </div>
                    )}
                    {/* Count badge */}
                    <div className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded text-xs font-black"
                      style={{ background: 'rgba(0,0,0,0.75)', color: 'white', lineHeight: 1.2 }}>
                      {session.count}
                    </div>
                  </div>

                  {/* Details */}
                  <div className="flex-1 p-3 flex flex-col justify-between min-w-0">
                    <div>
                      <div className="flex items-center gap-1.5 mb-1">
                        <div className="w-5 h-5 rounded-md flex items-center justify-center flex-shrink-0" style={{ background: meta.bg }}>
                          <ModeIcon size={11} color={meta.color} />
                        </div>
                        <span className="text-xs font-semibold" style={{ color: meta.color }}>{meta.label}</span>
                      </div>
                      <div className="flex items-baseline gap-1">
                        <span className="text-2xl font-black" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>{session.count}</span>
                        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>people</span>
                      </div>
                      {session.liveStats && (
                        <div className="flex gap-2 mt-0.5">
                          <span className="text-xs" style={{ color: '#10b981' }}>↑ {session.liveStats.entryCount} in</span>
                          <span className="text-xs" style={{ color: '#f59e0b' }}>↓ {session.liveStats.exitCount} out</span>
                        </div>
                      )}
                    </div>
                    <div className="flex items-center justify-between mt-1">
                      <span className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>{fmtDate(session.timestamp)}</span>
                      <button onClick={() => handleDelete(session.id)}
                        className="w-7 h-7 rounded-lg flex items-center justify-center ml-2 flex-shrink-0"
                        style={{ background: 'rgba(239,68,68,0.1)', color: '#ef4444' }}>
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
