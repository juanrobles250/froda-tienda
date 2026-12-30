import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { cierra, Hoja, abrirHoja } from './hoja.tsx';
import { IconoEscanear } from './iconos.tsx';

const [LADO, CADA, SE_FUE] = [640, 120, 1500];
const POR_QUE: Record<string, string> = {
  NotAllowedError: 'No hay permiso para usar la cámara. Activalo en el navegador, o escribí el código que está debajo del dibujo.',
  NotFoundError: 'No encontramos una cámara. Escribí el código que está debajo del dibujo.',
  NotReadableError: 'Otro programa está usando la cámara. Cerralo y probá de nuevo.',
};
const NO_DEJA = 'Este navegador no deja usar la cámara. Escribí el código que está debajo del dibujo.';

/** La página se abrió desde la tienda, donde la cámara está apagada para todas: hay que entrar de nuevo por el panel. Solo algunos navegadores lo dicen. */
const apagada = () => (document as Document & { featurePolicy?: { allowsFeature(que: string): boolean } }).featurePolicy?.allowsFeature('camera') === false;

/** Lee etiquetas con la cámara, una tras otra, hasta que se cierra. `alLeer` hace lo que haga falta y contesta qué pasó. */
export function Escanear({ alLeer, puestas, alEntrar }: { alLeer(texto: string): { dice: string; sigue: boolean }; puestas: number; /** Se abre sola: se volvió a entrar para poder usar la cámara. */ alEntrar: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [abierta, setAbierta] = useState(false);
  const [dice, setDice] = useState('');
  const [falla, setFalla] = useState('');
  const abrir = () => {
    if (apagada() && !alEntrar) { location.assign('/panel/vender?escanear'); return; }
    setDice(''); setFalla(''); abrirHoja('escanear'); setAbierta(true);
  };
  useEffect(() => { if (alEntrar) abrir(); }, []);
  useEffect(() => {
    const hoja = document.getElementById('escanear')!;
    const cerrar = () => setAbierta(false);
    hoja.addEventListener('close', cerrar);
    return () => hoja.removeEventListener('close', cerrar);
  }, []);
  const leer = useEffectEvent((texto: string) => {
    const r = alLeer(texto);
    setDice(r.dice);
    navigator.vibrate?.(60);
    if (!r.sigue) (document.getElementById('escanear') as HTMLDialogElement).close();
  });
  useEffect(() => {
    if (!abierta) return;
    let [sigue, reloj] = [true, 0];
    let corriente: MediaStream | undefined;
    const apagar = () => corriente?.getTracks().forEach((t) => t.stop());
    const encender = async () => {
      if (!navigator.mediaDevices) { setFalla(NO_DEJA); return; }
      // El lector pesa como media página: baja recién cuando alguien abre la cámara.
      const lector = import('qr/decode.js');
      corriente = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
      const { default: leerQr } = await lector;
      const v = video.current;
      if (!sigue || !v) { apagar(); return; }
      v.srcObject = corriente;
      await v.play();
      const lienzo = Object.assign(document.createElement('canvas'), { width: LADO, height: LADO });
      const dibujo = lienzo.getContext('2d', { willReadFrequently: true })!;
      let [ultimo, visto] = ['', 0];
      const mirar = () => {
        if (!sigue) return;
        const lado = Math.min(v.videoWidth, v.videoHeight);
        if (lado) {
          dibujo.drawImage(v, (v.videoWidth - lado) / 2, (v.videoHeight - lado) / 2, lado, lado, 0, 0, LADO, LADO);
          let texto = '';
          try { texto = leerQr(dibujo.getImageData(0, 0, LADO, LADO)); } catch { /* En esta imagen no hay ninguno. */ }
          if (texto) {
            // La misma etiqueta quieta adelante de la cámara cuenta una vez: para leerla de nuevo hay que sacarla.
            if (texto !== ultimo || performance.now() - visto > SE_FUE) leer(texto);
            [ultimo, visto] = [texto, performance.now()];
          }
        }
        reloj = window.setTimeout(mirar, CADA);
      };
      mirar();
    };
    encender().catch((e: unknown) => { apagar(); if (sigue) setFalla((e instanceof DOMException && POR_QUE[e.name]) || (e instanceof DOMException ? NO_DEJA : 'No pudimos abrir el lector. Revisá tu conexión y probá de nuevo.')); });
    return () => { sigue = false; clearTimeout(reloj); apagar(); };
  }, [abierta]);
  return (
    <>
      <button type="button" className="boton secundario escanear-abrir" aria-haspopup="dialog" aria-label="Escanear una etiqueta" onClick={abrir}><IconoEscanear /></button>
      <Hoja id="escanear" borde="inferior" nombre="Escanear una etiqueta" clase="sumada">
        <div className="hoja-cabeza"><p className="hoja-titulo">Escanear</p></div>
        {falla ? <p className="error" role="alert">{falla}</p> : (
          <>
            <div className="escanear-visor"><video ref={video} playsInline muted aria-label="Lo que ve la cámara" /></div>
            <p role="status" className={dice ? 'escanear-dice fuerte' : 'escanear-dice'}>{dice || 'Poné el dibujo de la etiqueta adentro del cuadro.'}</p>
          </>
        )}
        <div className="sumada-botones"><button className="boton principal" {...cierra('escanear')}>{puestas > 0 && !falla ? `Listo, ${puestas === 1 ? '1 prenda' : `${puestas} prendas`} en la cuenta` : 'Listo'}</button></div>
      </Hoja>
    </>
  );
}
