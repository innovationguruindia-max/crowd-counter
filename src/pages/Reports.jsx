import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getAllReports, deleteReport, clearAllReports, exportReports } from '../utils/db';
import { ArrowLeft, Trash2, Trash, AlertTriangle, Download, ImageOff } from 'lucide-react';

export default function Reports() {
  const navigate = useNavigate();
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    setReports(await getAllReports());
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const handleDelete = async (id) => {
    await deleteReport(id);
    setReports(r => r.filter(x => x.id !== id));
  };

  const handleClearAll = async () => {
    if (!window.confirm('Delete all reports?')) return;
    await clearAllReports();
    setReports([]);
  };

  const handleExport = async () => {
    const json = await exportReports();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `crowd_reports_${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const fmtDate = (iso) => {
    const d = new Date(iso);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
      + ' • ' + d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div className="flex flex-col min-h-screen page-scroll" style={{ background: 'var(--bg)' }}>
      {/* Header */}
      <div className="safe-top glass px-4 pt-4 pb-4 flex items-center justify-between sticky top-0 z-10">
        <div className="flex items-center gap-3">
          <button id="btn-back-reports" onClick={() => navigate('/')}
            className="w-9 h-9 rounded-full flex items-center justify-center btn-ghost">
            <ArrowLeft size={18} />
          </button>
          <div>
            <h1 className="font-bold text-base" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>Bug Reports</h1>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{reports.length} report{reports.length !== 1 ? 's' : ''}</p>
          </div>
        </div>
        <div className="flex gap-2">
          {reports.length > 0 && (
            <>
              <button onClick={handleExport}
                className="flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium"
                style={{ background: 'rgba(99,102,241,0.15)', color: '#a5b4fc' }}>
                <Download size={12} /> Export
              </button>
              <button onClick={handleClearAll}
                className="flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium"
                style={{ background: 'rgba(239,68,68,0.15)', color: '#ef4444' }}>
                <Trash size={12} /> Clear
              </button>
            </>
          )}
        </div>
      </div>

      <div className="flex-1 px-4 py-4">
        {loading && (
          <div className="flex flex-col items-center justify-center py-20 gap-3">
            <div className="spinner" />
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Loading reports…</p>
          </div>
        )}

        {!loading && reports.length === 0 && (
          <div className="flex flex-col items-center justify-center py-24 gap-4 text-center">
            <div className="w-20 h-20 rounded-3xl flex items-center justify-center" style={{ background: 'rgba(245,158,11,0.1)' }}>
              <AlertTriangle size={32} style={{ color: '#f59e0b' }} />
            </div>
            <div>
              <p className="font-semibold text-base mb-1">No reports yet</p>
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                When counts seem wrong, tap "Report Incorrect Count" on the camera page
              </p>
            </div>
          </div>
        )}

        {!loading && reports.length > 0 && (
          <div className="flex flex-col gap-3">
            {reports.map((report) => (
              <div key={report.id} className="history-card overflow-hidden">
                <div className="flex gap-0">
                  {/* Screenshot */}
                  <div className="w-28 h-28 flex-shrink-0 relative" style={{ background: 'rgba(0,0,0,0.3)' }}>
                    {report.screenshotUrl ? (
                      <img src={report.screenshotUrl} alt="report" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <ImageOff size={20} style={{ color: 'var(--text-muted)' }} />
                      </div>
                    )}
                  </div>

                  {/* Details */}
                  <div className="flex-1 p-3 flex flex-col justify-between min-w-0">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-xs font-semibold px-2 py-0.5 rounded-full"
                          style={{ background: 'rgba(239,68,68,0.15)', color: '#ef4444' }}>
                          AI: {report.aiCount}
                        </span>
                        {report.expectedCount && (
                          <span className="text-xs font-semibold px-2 py-0.5 rounded-full"
                            style={{ background: 'rgba(16,185,129,0.15)', color: '#10b981' }}>
                            Actual: ~{report.expectedCount}
                          </span>
                        )}
                      </div>
                      {report.notes && (
                        <p className="text-xs mt-1 truncate" style={{ color: 'var(--text-muted)' }}>
                          {report.notes}
                        </p>
                      )}
                      <div className="flex gap-2 mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                        <span>{report.mode}</span>
                        {report.isUploaded && <span>• uploaded</span>}
                        {report.densityInfo && <span>• density est.</span>}
                      </div>
                    </div>
                    <div className="flex items-center justify-between mt-1">
                      <span className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>{fmtDate(report.timestamp)}</span>
                      <button onClick={() => handleDelete(report.id)}
                        className="w-7 h-7 rounded-lg flex items-center justify-center ml-2 flex-shrink-0"
                        style={{ background: 'rgba(239,68,68,0.1)', color: '#ef4444' }}>
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Export hint */}
      {reports.length > 0 && (
        <div className="px-4 pb-8 safe-bottom">
          <p className="text-center text-xs" style={{ color: 'var(--text-muted)' }}>
            Tap "Export" to download all reports as JSON for analysis
          </p>
        </div>
      )}
    </div>
  );
}
