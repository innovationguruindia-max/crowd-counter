import { useEffect, useRef, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppStore, MODES } from '../store/useAppStore.jsx';
import {
  loadModel, detectPeople, detectDenseCrowd, drawDetections,
  resetPanoramicTracker, updatePanoramicCount, stopPanoramicTracker,
  resetContinuousTracker, updateContinuousCount,
} from '../utils/detection';
import { saveSession, saveReport } from '../utils/db';
import {
  ArrowLeft, Camera, Pause, Play, Upload,
  RotateCcw, Download, RotateCw, Zap, Users, ScanLine, Activity, AlertTriangle,
  TrendingUp, Eye, Layers,
} from 'lucide-react';

const MODE_LABELS = {
  [MODES.STATIC]: { icon: Users, label: 'Static Count', color: '#6366f1' },
  [MODES.PANORAMIC]: { icon: ScanLine, label: 'Panoramic', color: '#a855f7' },
  [MODES.LIVE]: { icon: Activity, label: 'Live Continuous', color: '#10b981' },
};

export default function CameraPage() {
  const navigate = useNavigate();
  const { state, dispatch } = useAppStore();
  const { mode, modelLoaded, isPaused, count, liveStats, facingMode } = state;

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const detectingRef = useRef(false);
  const fileInputRef = useRef(null);
  const uploadedImgRef = useRef(null);

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState(null);
  const [capturing, setCapturing] = useState(false);
  const [saved, setSaved] = useState(false);
  const [loadProgress, setLoadProgress] = useState(0);
  const [countAnim, setCountAnim] = useState(false);
  const [statusMsg, setStatusMsg] = useState('Initializing...');
  const [inFrameCount, setInFrameCount] = useState(0);
  const [densityInfo, setDensityInfo] = useState(null);
  const [uploadedImage, setUploadedImage] = useState(null);
  const [scanProgress, setScanProgress] = useState(null);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportExpected, setReportExpected] = useState('');
  const [reportNotes, setReportNotes] = useState('');
  const [reportSaved, setReportSaved] = useState(false);

  const modeInfo = MODE_LABELS[mode];
  const ModeIcon = modeInfo.icon;

  const startCamera = useCallback(async () => {
    if (uploadedImage) return; // Don't start camera when viewing uploaded image
    setCameraError(null);
    setCameraReady(false);
    setStatusMsg('Starting camera…');
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: facingMode }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setCameraReady(true);
        setStatusMsg('Camera ready');
      }
    } catch (err) {
      setCameraError(err.message || 'Camera access denied');
      setStatusMsg('Camera error');
    }
  }, [facingMode, uploadedImage]);

  useEffect(() => {
    if (!modelLoaded) {
      dispatch({ type: 'MODEL_LOADING' });
      setStatusMsg('Loading AI model…');
      loadModel((p) => { setLoadProgress(p); dispatch({ type: 'MODEL_PROGRESS', payload: p }); })
        .then(() => { dispatch({ type: 'MODEL_LOADED' }); setStatusMsg('AI ready ✓'); })
        .catch(() => setStatusMsg('Model load failed'));
    }
  }, []);

  useEffect(() => {
    if (!uploadedImage) startCamera();
    return () => {
      if (streamRef.current) streamRef.current.getTracks().forEach(t => t.stop());
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      detectingRef.current = false;
      stopPanoramicTracker();
    };
  }, [facingMode, uploadedImage]);

  const triggerAnim = () => { setCountAnim(true); setTimeout(() => setCountAnim(false), 300); };

  // Detection loop for panoramic & live modes
  useEffect(() => {
    if (!cameraReady || !modelLoaded || mode === MODES.STATIC || uploadedImage) return;
    detectingRef.current = true;
    dispatch({ type: 'SET_DETECTING', payload: true });
    if (mode === MODES.PANORAMIC) resetPanoramicTracker();
    if (mode === MODES.LIVE) resetContinuousTracker();

    const loop = async () => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!detectingRef.current || !video || video.readyState < 2) {
        rafRef.current = requestAnimationFrame(loop);
        return;
      }
      if (isPaused) { rafRef.current = requestAnimationFrame(loop); return; }

      try {
        const dets = await detectPeople(video, 0.3);
        setInFrameCount(dets.length);
        if (canvas.width !== video.videoWidth) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
        }
        drawDetections(canvas, dets, video.videoWidth, video.videoHeight);

        if (mode === MODES.PANORAMIC) {
          const nc = updatePanoramicCount(dets);
          dispatch({ type: 'SET_COUNT', payload: nc });
          triggerAnim();
        } else if (mode === MODES.LIVE) {
          const stats = updateContinuousCount(dets, video.videoHeight);
          dispatch({ type: 'SET_LIVE_STATS', payload: stats });
        }
      } catch (e) { console.error(e); }

      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);

    return () => {
      detectingRef.current = false;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [cameraReady, modelLoaded, mode, isPaused, uploadedImage]);

  // ─── Dense crowd detection (static mode) ──────────────────────────────────
  const handleStaticCapture = async () => {
    if (!modelLoaded || capturing) return;
    setCapturing(true);
    setDensityInfo(null);
    setScanProgress(null);

    const source = uploadedImage ? uploadedImgRef.current : videoRef.current;
    if (!source) { setCapturing(false); return; }

    const srcW = source.videoWidth || source.naturalWidth || source.width;
    const srcH = source.videoHeight || source.naturalHeight || source.height;

    try {
      setStatusMsg('Multi-scale scanning…');
      const { detections, densityInfo: di } = await detectDenseCrowd(source, {
        gridX: 3, gridY: 3, overlap: 0.25, minScore: 0.2,
        onProgress: (p) => {
          setScanProgress(p);
          if (p.msg) setStatusMsg(p.msg);
        },
      });

      const canvas = canvasRef.current;
      canvas.width = srcW;
      canvas.height = srcH;
      drawDetections(canvas, detections, srcW, srcH, di);

      const totalCount = di ? di.total : detections.length;
      dispatch({ type: 'SET_COUNT', payload: totalCount });
      dispatch({ type: 'SET_DETECTIONS', payload: detections });
      setInFrameCount(detections.length);
      setDensityInfo(di);
      triggerAnim();
      setStatusMsg(
        di && di.estimated > 0
          ? `${di.detected} detected + ~${di.estimated} estimated = ~${di.total}`
          : `Found ${detections.length} people`
      );
    } catch (e) {
      console.error(e);
      setStatusMsg('Detection failed');
    }
    setCapturing(false);
    setScanProgress(null);
  };

  // ─── Image upload ─────────────────────────────────────────────────────────
  const handleImageUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Stop camera
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    setCameraReady(false);

    const url = URL.createObjectURL(file);
    setUploadedImage(url);
    setDensityInfo(null);
    dispatch({ type: 'RESET_COUNT' });
    setInFrameCount(0);
    setStatusMsg('Image loaded — tap Count People');
  };

  const handleClearUpload = () => {
    if (uploadedImage) URL.revokeObjectURL(uploadedImage);
    setUploadedImage(null);
    setDensityInfo(null);
    dispatch({ type: 'RESET_COUNT' });
    setInFrameCount(0);
    startCamera();
  };

  const handleSave = async () => {
    const source = uploadedImage ? uploadedImgRef.current : videoRef.current;
    if (!source) return;
    const srcW = source.videoWidth || source.naturalWidth || source.width || 640;
    const srcH = source.videoHeight || source.naturalHeight || source.height || 480;

    const snap = document.createElement('canvas');
    snap.width = srcW;
    snap.height = srcH;
    const ctx = snap.getContext('2d');
    ctx.drawImage(source, 0, 0, srcW, srcH);
    if (canvasRef.current) ctx.drawImage(canvasRef.current, 0, 0, srcW, srcH);

    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, snap.height - 70, snap.width, 70);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 26px sans-serif';
    const countLabel = densityInfo && densityInfo.estimated > 0 ? `~${count}` : `${count}`;
    ctx.fillText(`Count: ${countLabel}`, 16, snap.height - 36);
    ctx.font = '13px sans-serif';
    ctx.fillStyle = '#a5b4fc';
    ctx.fillText(modeInfo.label + ' • ' + new Date().toLocaleTimeString(), 16, snap.height - 14);

    const url = snap.toDataURL('image/jpeg', 0.85);
    const a = document.createElement('a'); a.href = url; a.download = `crowd_${Date.now()}.jpg`; a.click();
    await saveSession({
      imageDataUrl: url, count, mode,
      timestamp: new Date().toISOString(),
      liveStats: mode === MODES.LIVE ? liveStats : null,
      densityInfo,
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const handleReset = () => {
    dispatch({ type: 'RESET_COUNT' });
    setInFrameCount(0);
    setDensityInfo(null);
    if (canvasRef.current) {
      const c = canvasRef.current.getContext('2d');
      c.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
    if (mode === MODES.PANORAMIC) resetPanoramicTracker();
    if (mode === MODES.LIVE) resetContinuousTracker();
  };

  // ─── Report incorrect count ─────────────────────────────────────────────
  const handleOpenReport = () => {
    setReportExpected('');
    setReportNotes('');
    setReportSaved(false);
    setShowReportModal(true);
  };

  const handleSubmitReport = async () => {
    const source = uploadedImage ? uploadedImgRef.current : videoRef.current;
    if (!source) return;
    const srcW = source.videoWidth || source.naturalWidth || source.width || 640;
    const srcH = source.videoHeight || source.naturalHeight || source.height || 480;

    // Capture screenshot with detections
    const snap = document.createElement('canvas');
    snap.width = srcW;
    snap.height = srcH;
    const ctx = snap.getContext('2d');
    ctx.drawImage(source, 0, 0, srcW, srcH);
    if (canvasRef.current) ctx.drawImage(canvasRef.current, 0, 0, srcW, srcH);
    const screenshotUrl = snap.toDataURL('image/jpeg', 0.85);

    await saveReport({
      screenshotUrl,
      aiCount: count,
      expectedCount: reportExpected ? parseInt(reportExpected, 10) : null,
      notes: reportNotes,
      mode,
      densityInfo,
      detectionCount: inFrameCount,
      isUploaded: !!uploadedImage,
    });

    setReportSaved(true);
    setTimeout(() => {
      setShowReportModal(false);
      setReportSaved(false);
    }, 1500);
  };

  const displayCount = mode === MODES.LIVE ? liveStats.inFrame : count;

  return (
    <div className="flex flex-col h-screen bg-black">
      {/* Hidden file input */}
      <input ref={fileInputRef} type="file" accept="image/*" className="hidden"
        onChange={handleImageUpload} />

      {/* Camera / Image viewport */}
      <div className="relative flex-1 overflow-hidden">
        {/* Video feed */}
        {!uploadedImage && (
          <video ref={videoRef} playsInline muted autoPlay
            className="absolute inset-0 w-full h-full object-cover"
            style={{ transform: facingMode === 'user' ? 'scaleX(-1)' : 'none' }}
          />
        )}

        {/* Uploaded image */}
        {uploadedImage && (
          <img
            ref={uploadedImgRef}
            src={uploadedImage}
            alt="Uploaded crowd"
            className="absolute inset-0 w-full h-full object-contain"
            style={{ background: '#000' }}
            crossOrigin="anonymous"
          />
        )}

        {/* Detection overlay canvas */}
        <canvas ref={canvasRef}
          className="absolute inset-0 w-full h-full"
          style={{ objectFit: uploadedImage ? 'contain' : 'cover', pointerEvents: 'none' }}
        />

        {/* Panoramic scan line */}
        {mode === MODES.PANORAMIC && (
          <div className="absolute inset-0 scan-overlay pointer-events-none" />
        )}

        {/* Live tracking midline */}
        {mode === MODES.LIVE && (
          <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 pointer-events-none">
            <div className="h-px w-full" style={{ background: 'linear-gradient(90deg,transparent,#10b981 20%,#10b981 80%,transparent)', opacity: 0.7 }} />
            <span className="absolute right-3 -top-5 text-xs font-bold px-2 py-0.5 rounded" style={{ background: 'rgba(16,185,129,0.8)', color: '#fff' }}>Tracking Line</span>
          </div>
        )}

        {/* Loading overlay */}
        {(!uploadedImage && !cameraReady || !modelLoaded) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4" style={{ background: 'rgba(15,15,26,0.92)' }}>
            <div className="spinner" />
            <p className="text-sm font-medium">{statusMsg}</p>
            {loadProgress > 0 && loadProgress < 1 && (
              <div className="w-44 h-1.5 rounded-full" style={{ background: 'rgba(255,255,255,0.1)' }}>
                <div className="h-full rounded-full transition-all" style={{ width: `${loadProgress * 100}%`, background: 'linear-gradient(90deg,#6366f1,#a855f7)' }} />
              </div>
            )}
            {cameraError && <p className="text-xs px-6 text-center" style={{ color: '#ef4444' }}>{cameraError}</p>}
          </div>
        )}

        {/* Scanning progress overlay */}
        {capturing && scanProgress && (
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none" style={{ background: 'rgba(15,15,26,0.5)' }}>
            <div className="px-6 py-4 rounded-2xl flex flex-col items-center gap-3" style={{ background: 'rgba(15,15,26,0.9)', backdropFilter: 'blur(12px)' }}>
              <div className="spinner" style={{ width: 32, height: 32 }} />
              <p className="text-sm font-medium">{scanProgress.msg || 'Scanning…'}</p>
              {scanProgress.total && (
                <div className="w-40 h-1.5 rounded-full" style={{ background: 'rgba(255,255,255,0.1)' }}>
                  <div className="h-full rounded-full transition-all" style={{
                    width: `${(scanProgress.pass / scanProgress.total) * 100}%`,
                    background: 'linear-gradient(90deg,#6366f1,#a855f7)',
                  }} />
                </div>
              )}
            </div>
          </div>
        )}

        {/* Top bar */}
        <div className="absolute top-0 left-0 right-0 safe-top flex items-center justify-between px-4 pt-3 pb-2" style={{ background: 'linear-gradient(to bottom,rgba(0,0,0,0.7),transparent)' }}>
          <button id="btn-back" onClick={() => { detectingRef.current = false; navigate('/'); }}
            className="w-9 h-9 rounded-full flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(8px)' }}>
            <ArrowLeft size={18} color="white" />
          </button>
          <div className="flex items-center gap-1.5 px-3 py-1 rounded-full" style={{ background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(8px)' }}>
            <ModeIcon size={12} color={modeInfo.color} />
            <span className="text-xs font-semibold text-white">{modeInfo.label}</span>
            {uploadedImage && (
              <span className="text-xs px-1.5 py-0.5 rounded-full ml-1" style={{ background: 'rgba(168,85,247,0.3)', color: '#c084fc', fontSize: 9 }}>PHOTO</span>
            )}
          </div>
          {!uploadedImage ? (
            <button id="btn-flip" onClick={() => dispatch({ type: 'TOGGLE_CAMERA' })}
              className="w-9 h-9 rounded-full flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(8px)' }}>
              <RotateCw size={18} color="white" />
            </button>
          ) : (
            <button id="btn-clear-upload" onClick={handleClearUpload}
              className="px-3 py-1.5 rounded-full text-xs font-semibold" style={{ background: 'rgba(239,68,68,0.3)', color: '#fca5a5' }}>
              ✕ Clear
            </button>
          )}
        </div>

        {/* Big counter */}
        <div className="absolute top-20 left-1/2 -translate-x-1/2 flex flex-col items-center pointer-events-none">
          <div className={`counter-display text-8xl font-black ${countAnim ? 'animate-count-pop' : ''}`}>
            {densityInfo && densityInfo.estimated > 0 ? `~${displayCount}` : displayCount}
          </div>
          <div className="text-xs font-semibold mt-1 px-3 py-1 rounded-full" style={{ background: 'rgba(0,0,0,0.55)', color: 'rgba(255,255,255,0.6)' }}>
            {mode === MODES.LIVE ? 'currently in frame' : 'people detected'}
          </div>
        </div>

        {/* Density breakdown chip */}
        {densityInfo && densityInfo.estimated > 0 && (
          <div className="absolute bottom-36 left-4 right-4 flex gap-2">
            <div className="flex-1 py-2 px-2 rounded-xl flex flex-col items-center" style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(8px)' }}>
              <Eye size={14} color="#10b981" />
              <span className="text-xl font-black" style={{ color: '#10b981' }}>{densityInfo.detected}</span>
              <span className="text-xs" style={{ color: 'rgba(255,255,255,0.55)' }}>Detected</span>
            </div>
            <div className="flex-1 py-2 px-2 rounded-xl flex flex-col items-center" style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(8px)' }}>
              <Layers size={14} color="#a855f7" />
              <span className="text-xl font-black" style={{ color: '#a855f7' }}>~{densityInfo.estimated}</span>
              <span className="text-xs" style={{ color: 'rgba(255,255,255,0.55)' }}>Estimated</span>
            </div>
            <div className="flex-1 py-2 px-2 rounded-xl flex flex-col items-center" style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(8px)' }}>
              <TrendingUp size={14} color="#f59e0b" />
              <span className="text-xl font-black" style={{ color: '#f59e0b' }}>{Math.round(densityInfo.confidence * 100)}%</span>
              <span className="text-xs" style={{ color: 'rgba(255,255,255,0.55)' }}>Confidence</span>
            </div>
          </div>
        )}

        {/* Live stats chips */}
        {mode === MODES.LIVE && !densityInfo && (
          <div className="absolute bottom-36 left-4 right-4 flex gap-2">
            {[
              { label: 'Entries', value: liveStats.entryCount, color: '#10b981' },
              { label: 'In Frame', value: liveStats.inFrame, color: '#a855f7' },
              { label: 'Exits', value: liveStats.exitCount, color: '#f59e0b' },
            ].map(s => (
              <div key={s.label} className="flex-1 py-2 px-1 rounded-xl flex flex-col items-center" style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(8px)' }}>
                <span className="text-2xl font-black" style={{ color: s.color }}>{s.value}</span>
                <span className="text-xs" style={{ color: 'rgba(255,255,255,0.55)' }}>{s.label}</span>
              </div>
            ))}
          </div>
        )}

        {/* Panoramic total chip */}
        {mode === MODES.PANORAMIC && count > 0 && (
          <div className="absolute bottom-36 left-1/2 -translate-x-1/2 px-4 py-2 rounded-2xl" style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(8px)' }}>
            <span className="text-xs" style={{ color: 'rgba(255,255,255,0.6)' }}>Unique people scanned: </span>
            <span className="font-bold text-white">{count}</span>
          </div>
        )}
      </div>

      {/* Bottom controls */}
      <div className="safe-bottom glass px-4 pt-4 pb-6 flex flex-col gap-3">
        {/* Status */}
        <div className="flex items-center justify-between text-xs">
          <div className="flex items-center gap-1.5">
            <div className={`w-1.5 h-1.5 rounded-full animate-pulse ${(cameraReady || uploadedImage) && modelLoaded ? 'bg-emerald-400' : 'bg-yellow-400'}`} />
            <span style={{ color: 'var(--text-muted)' }}>{(cameraReady || uploadedImage) && modelLoaded ? (capturing ? statusMsg : 'AI Active') : statusMsg}</span>
          </div>
          <div className="flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
            <Zap size={10} /><span>COCO-SSD v2</span>
          </div>
        </div>

        {/* Buttons */}
        <div className="flex items-center gap-3">
          <button id="btn-reset" className="btn-ghost w-12 h-12 rounded-2xl flex items-center justify-center flex-shrink-0" onClick={handleReset}>
            <RotateCcw size={20} />
          </button>

          {mode === MODES.STATIC ? (
            <button id="btn-capture" className="btn-primary flex-1 py-4 font-bold flex items-center justify-center gap-2 text-base"
              style={{ borderRadius: 16 }} onClick={handleStaticCapture}
              disabled={capturing || (!cameraReady && !uploadedImage) || !modelLoaded}>
              <Camera size={20} />
              {capturing ? 'Scanning…' : 'Count People'}
            </button>
          ) : (
            <button id="btn-pause" className="btn-primary flex-1 py-4 font-bold flex items-center justify-center gap-2 text-base"
              style={{ borderRadius: 16 }} onClick={() => dispatch({ type: 'TOGGLE_PAUSE' })}>
              {isPaused ? <Play size={20} /> : <Pause size={20} />}
              {isPaused ? 'Resume' : 'Pause'}
            </button>
          )}

          <button id="btn-save" onClick={handleSave}
            className="w-12 h-12 rounded-2xl flex items-center justify-center flex-shrink-0 transition-all"
            style={{ background: saved ? '#10b981' : 'rgba(255,255,255,0.08)', border: '1px solid rgba(99,102,241,0.3)' }}>
            <Download size={20} color={saved ? 'white' : 'currentColor'} />
          </button>
        </div>

        {/* Upload button for static mode */}
        {mode === MODES.STATIC && (
          <button id="btn-upload" className="btn-ghost w-full py-3 flex items-center justify-center gap-2 text-sm font-medium"
            onClick={() => fileInputRef.current?.click()}>
            <Upload size={16} />
            Upload Crowd Photo
          </button>
        )}

        <p className="text-center text-xs" style={{ color: 'var(--text-muted)' }}>
          {mode === MODES.STATIC && !uploadedImage && 'Point at the crowd then tap Count People'}
          {mode === MODES.STATIC && uploadedImage && 'Photo loaded — tap Count People for multi-scale analysis'}
          {mode === MODES.PANORAMIC && 'Slowly sweep your camera across the crowd'}
          {mode === MODES.LIVE && 'Hold steady at an entrance or passageway'}
        </p>

        {/* Density info footer */}
        {densityInfo && densityInfo.estimated > 0 && (
          <div className="text-center text-xs px-4 py-2 rounded-xl" style={{ background: 'rgba(168,85,247,0.1)', color: '#c084fc' }}>
            ✨ Density estimation active — {densityInfo.detected} directly detected,
            ~{densityInfo.estimated} estimated from crowd texture analysis
          </div>
        )}

        {/* Report incorrect count button */}
        {count > 0 && !capturing && (
          <button id="btn-report" onClick={handleOpenReport}
            className="flex items-center justify-center gap-2 text-xs font-medium py-2 px-4 rounded-xl mx-auto"
            style={{ background: 'rgba(239,68,68,0.1)', color: '#fca5a5', border: '1px solid rgba(239,68,68,0.2)' }}>
            <AlertTriangle size={13} />
            Report Incorrect Count
          </button>
        )}
      </div>

      {/* ─── Report Modal ─────────────────────────────────────────────── */}
      {showReportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.7)' }}>
          <div className="w-full max-w-sm rounded-2xl p-6 flex flex-col gap-4" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
            <div className="flex items-center gap-2">
              <AlertTriangle size={20} color="#f59e0b" />
              <h3 className="font-bold text-base" style={{ fontFamily: 'Space Grotesk, sans-serif' }}>Report Incorrect Count</h3>
            </div>

            <div className="flex items-center gap-3 px-3 py-2 rounded-xl" style={{ background: 'rgba(99,102,241,0.1)' }}>
              <div>
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>AI Count:</span>
                <span className="ml-2 text-lg font-black" style={{ color: '#6366f1' }}>{densityInfo && densityInfo.estimated > 0 ? `~${count}` : count}</span>
              </div>
            </div>

            <div>
              <label className="text-xs font-medium mb-1 block" style={{ color: 'var(--text-muted)' }}>What's the actual count? (approximate)</label>
              <input type="number" value={reportExpected} onChange={e => setReportExpected(e.target.value)}
                placeholder="e.g. 500" className="w-full px-3 py-2.5 rounded-xl text-sm font-medium"
                style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid var(--border)', color: 'var(--text)', outline: 'none' }}
              />
            </div>

            <div>
              <label className="text-xs font-medium mb-1 block" style={{ color: 'var(--text-muted)' }}>Notes (optional)</label>
              <textarea value={reportNotes} onChange={e => setReportNotes(e.target.value)}
                placeholder="e.g. aerial view, very dense, nighttime…" rows={2}
                className="w-full px-3 py-2.5 rounded-xl text-sm resize-none"
                style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid var(--border)', color: 'var(--text)', outline: 'none' }}
              />
            </div>

            <div className="flex gap-2">
              <button onClick={() => setShowReportModal(false)}
                className="btn-ghost flex-1 py-3 text-sm font-medium">Cancel</button>
              <button onClick={handleSubmitReport}
                className="btn-primary flex-1 py-3 text-sm font-bold flex items-center justify-center gap-2"
                disabled={reportSaved}>
                {reportSaved ? '✓ Saved!' : 'Submit Report'}
              </button>
            </div>

            <p className="text-xs text-center" style={{ color: 'var(--text-muted)' }}>
              Screenshot + data will be saved locally for analysis
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
