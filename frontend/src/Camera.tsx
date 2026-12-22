import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Modal } from './ui';

/** Scan a QR label (or barcode where the browser supports it) with the device camera. */
export function Camera({ onResult, onClose }: { onResult: (text: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null), [err, setErr] = useState('');
  useEffect(() => {
    let stream: MediaStream, stop = false, raf = 0;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) return setErr('This browser cannot open the camera. Type the ID instead.' + (location.protocol === 'http:' && location.hostname !== 'localhost' ? ' (The camera needs a secure https address.)' : ''));
      try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false }); }
      catch { return setErr('Camera blocked. Allow camera access for this site in the browser settings, or type the ID.'); }
      const v = video.current!; v.srcObject = stream; await v.play().catch(() => {});
      const cv = document.createElement('canvas'), ctx = cv.getContext('2d', { willReadFrequently: true })!, BD = (window as any).BarcodeDetector, det = BD ? new BD({ formats: ['qr_code', 'code_128', 'code_39', 'ean_13'] }) : null;
      const tick = async () => {
        if (stop) return;
        if (v.readyState >= 2 && v.videoWidth) {
          let text = '';
          try {
            if (det) text = (await det.detect(v))[0]?.rawValue || '';
            if (!text) { cv.width = v.videoWidth; cv.height = v.videoHeight; ctx.drawImage(v, 0, 0); const d = ctx.getImageData(0, 0, cv.width, cv.height); text = jsQR(d.data, d.width, d.height)?.data || ''; }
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
    {err ? <p className="red">{err}</p> : <><div className="camwrap"><video ref={video} playsInline muted /><i className="camframe" /></div><p className="muted">Hold the QR label inside the frame. It reads by itself.</p></>}
    <div className="row"><button onClick={onClose}>Close</button></div></Modal>);
}
export function ScanButton({ onResult }: { onResult: (t: string) => void }) {
  const [open, setOpen] = useState(false);
  return (<><button type="button" onClick={() => setOpen(true)}>Scan with camera</button>{open && <Camera onClose={() => setOpen(false)} onResult={(t) => { setOpen(false); onResult(t); }} />}</>);
}
