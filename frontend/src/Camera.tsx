import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Modal } from './ui';

/** Scan a QR label (or barcode where the browser supports it) with the device camera. */
export function Camera({ onResult, onClose }: { onResult: (text: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null), track = useRef<MediaStreamTrack | null>(null), [err, setErr] = useState(''), [zoom, setZoom] = useState<{ min: number; max: number; step: number; v: number } | null>(null);
  const applyZoom = (v: number) => { setZoom((z) => z && { ...z, v }); (track.current as any)?.applyConstraints({ advanced: [{ zoom: v }] }).catch(() => {}); };
  useEffect(() => {
    let stream: MediaStream, stop = false, raf = 0;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) return setErr('This browser cannot open the camera. Type the ID instead.' + (location.protocol === 'http:' && location.hostname !== 'localhost' ? ' (The camera needs a secure https address.)' : ''));
      try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 4096 }, height: { ideal: 2160 }, frameRate: { ideal: 30 } }, audio: false }); }
      catch { return setErr('Camera blocked. Allow camera access for this site in the browser settings, or type the ID.'); }
      try { const tr = stream.getVideoTracks()[0], caps: any = tr.getCapabilities?.() || {}; const adv: any = {};
        if (caps.width?.max && caps.height?.max) await tr.applyConstraints({ width: { ideal: caps.width.max }, height: { ideal: caps.height.max } }).catch(() => {});   // the best the device offers   // sharper image: continuous autofocus, a little zoom for small labels
        track.current = tr; if (caps.zoom) setZoom({ min: caps.zoom.min, max: Math.min(caps.zoom.max, 8), step: caps.zoom.step || 0.1, v: Math.min(caps.zoom.max, Math.max(caps.zoom.min, 1.5)) });
        if (caps.focusMode?.includes('continuous')) adv.focusMode = 'continuous'; if (caps.zoom) adv.zoom = Math.min(caps.zoom.max, Math.max(caps.zoom.min, 1.5));
        if (Object.keys(adv).length) await tr.applyConstraints({ advanced: [adv] }); } catch {}
      const v = video.current!; v.srcObject = stream; await v.play().catch(() => {});
      const cv = document.createElement('canvas'), ctx = cv.getContext('2d', { willReadFrequently: true })!, BD = (window as any).BarcodeDetector, det = BD ? new BD({ formats: ['qr_code', 'code_128', 'code_39', 'ean_13'] }) : null;
      const tick = async () => {
        if (stop) return;
        if (v.readyState >= 2 && v.videoWidth) {
          let text = '';
          try {
            if (det) text = (await det.detect(v))[0]?.rawValue || '';
            if (!text) { const k = Math.min(1, 1280 / v.videoWidth); cv.width = Math.round(v.videoWidth * k); cv.height = Math.round(v.videoHeight * k); ctx.drawImage(v, 0, 0, cv.width, cv.height); const d = ctx.getImageData(0, 0, cv.width, cv.height); text = jsQR(d.data, d.width, d.height)?.data || ''; }
          } catch {}
          if (text) { stop = true; navigator.vibrate?.(60); onResult(text.trim()); return; }
        }
        raf = setTimeout(tick, 120) as any;
      };
      tick();
    })();
    return () => { stop = true; clearTimeout(raf); stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return (<Modal title="Scan with camera" onClose={onClose}>
    {err ? <p className="red">{err}</p> : <><div className="camwrap"><video ref={video} playsInline muted /><i className="camframe" /></div>{zoom ? <label className="zoomrow">Zoom <input type="range" min={zoom.min} max={zoom.max} step={zoom.step} value={zoom.v} onChange={(e) => applyZoom(Number(e.target.value))} /><b>{zoom.v.toFixed(1)}×</b></label> : <p className="muted">This phone does not allow zoom in the browser. Move closer to the label.</p>}<p className="muted">Hold the QR label inside the frame. It reads by itself.</p></>}
    <div className="row"><button onClick={onClose}>Close</button></div></Modal>);
}
export function ScanButton({ onResult }: { onResult: (t: string) => void }) {
  const [open, setOpen] = useState(false);
  return (<><button type="button" onClick={() => setOpen(true)}>Scan with camera</button>{open && <Camera onClose={() => setOpen(false)} onResult={(t) => { setOpen(false); onResult(t); }} />}</>);
}
