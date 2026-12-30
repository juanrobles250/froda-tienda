import { useEffect, useRef, useState } from 'react';
import { Form, useFetcher, useRevalidator } from 'react-router';
import { avisosDeFoto, MAXIMO_POR_PRENDA, NOMBRE_PLANO, planosQueFaltan, TEXTO_AVISO } from '../../dominio/foto.ts';
import type { Foto, Plano } from '../../dominio/prenda.ts';
import { enLista } from '../../dominio/texto.ts';
import { FotoConProblema, nuevaClave, prepararFoto, subirFoto, type FotoLista } from '../preparar-foto.ts';
import { Campo } from './campos.tsx';
import { FotoPrenda } from './foto.tsx';
import { abre, cerrarHoja, cierra, Hoja } from './hoja.tsx';

interface Subida { clave: string; nombre: string; muestra: string; paso: 'espera' | 'prepara' | 'sube' | 'lista' | 'falla'; avance: number; problema: string; reintenta: boolean }

/** Sube de a una y en orden: así quedan como se eligieron y el teléfono no se queda sin memoria. */
function useSubidas(url: string, guardadas: Foto[]) {
  const [subidas, setSubidas] = useState<Subida[]>([]);
  const fila = useRef<Promise<void>>(Promise.resolve());
  const archivos = useRef(new Map<string, { archivo: File; lista?: FotoLista }>());
  const { revalidate } = useRevalidator();
  const cambiar = (clave: string, c: Partial<Subida>) => setSubidas((s) => s.map((x) => (x.clave === clave ? { ...x, ...c } : x)));
  const sacar = (clave: string) => setSubidas((s) => s.filter((x) => { if (x.clave !== clave) return true; URL.revokeObjectURL(x.muestra); archivos.current.delete(clave); return false; }));
  // La que sube deja su lugar en el mismo cuadro en que aparece la guardada. Si se sacara antes, las demás saltarían y volverían.
  const yaEsta = (s: Subida) => guardadas.some((f) => f.clave === s.clave);
  useEffect(() => { subidas.filter(yaEsta).forEach((s) => sacar(s.clave)); }, [guardadas, subidas]);

  const encolar = (clave: string) => {
    fila.current = fila.current.then(async () => {
      const g = archivos.current.get(clave);
      if (!g) return;
      try {
        if (!g.lista) { cambiar(clave, { paso: 'prepara' }); g.lista = await prepararFoto(g.archivo); }
        cambiar(clave, { paso: 'sube', avance: 0 });
        await subirFoto(url, clave, g.lista, (avance) => cambiar(clave, { avance }));
        cambiar(clave, { paso: 'lista' });
        void revalidate();
      } catch (e) {
        if (!(e instanceof FotoConProblema)) console.error(e);
        cambiar(clave, { paso: 'falla', ...(e instanceof FotoConProblema ? { problema: e.message, reintenta: !e.esLaFoto } : { problema: 'No se pudo preparar.', reintenta: true }) });
      }
    });
  };
  return {
    subidas: subidas.filter((s) => !yaEsta(s)), sacar,
    sumar(elegidos: File[]) {
      const nuevas = elegidos.map((archivo): Subida => {
        const clave = nuevaClave();
        archivos.current.set(clave, { archivo });
        return { clave, nombre: archivo.name, muestra: URL.createObjectURL(archivo), paso: 'espera', avance: 0, problema: '', reintenta: false };
      });
      setSubidas((s) => [...s, ...nuevas]);
      nuevas.forEach((n) => encolar(n.clave));
    },
    reintentar(cuales: Subida[]) { cuales.forEach(({ clave }) => { cambiar(clave, { paso: 'espera', problema: '' }); encolar(clave); }); },
  };
}

const ESTADO = { espera: 'En espera', prepara: 'Preparando', sube: 'Subiendo', lista: 'Guardada', falla: '' };

export function FotosDelPanel({ prenda, aviso }: { prenda: { id: string; nombre: string; color: string; fotos: Foto[]; referencia: Foto | null }; aviso: string | undefined }) {
  const { subidas, sumar, reintentar, sacar } = useSubidas(`/panel/prendas/${prenda.id}/fotos`, prenda.fotos);
  const orden = useFetcher();
  const pedidas = (orden.formData?.get('ids') as string | null)?.split(',');
  const fotos = pedidas ? pedidas.map((id) => prenda.fotos.find((f) => f.id === id)).filter((f): f is Foto => !!f) : prenda.fotos;
  const mover = (id: string, a: number) => {
    const ids = fotos.map((f) => f.id!).filter((x) => x !== id);
    ids.splice(a, 0, id);
    void orden.submit({ accion: 'ordenar', ids: ids.join(',') }, { method: 'post' });
  };
  const lugar = MAXIMO_POR_PRENDA - fotos.length - subidas.length;
  const faltan = planosQueFaltan(fotos);
  const fallaron = subidas.filter((s) => s.paso === 'falla');
  const otraVez = fallaron.filter((s) => s.reintenta);
  return (
    <section id="fotos" className="panel-seccion" aria-labelledby="f-fotos">
      <h2 id="f-fotos" className="subtitulo">Fotos</h2>
      <p className="suave">Verticales, con luz de ventana y sin filtros. La primera es la que se ve en la selección.</p>
      {aviso && <p className="error" role="alert">{aviso}</p>}
      {fotos.length + subidas.length === 0 && prenda.referencia && (
        <div className="panel-referencia">
          <FotoPrenda foto={prenda.referencia} prenda={prenda} lugar="media" adorno />
          <div><p className="fuerte">Foto de referencia</p><p className="suave">Es la que tenía en el panel anterior y la ve solo el equipo, para reconocer la prenda. En la tienda van las fotos propias.</p></div>
        </div>
      )}
      <ul className="panel-fotos">
        {fotos.map((f, i) => {
          const avisos = avisosDeFoto(f.ancho, f.alto);
          return (
            <li key={f.id}>
              <button className="panel-foto" {...abre(`foto-${f.id}`)} aria-label={`Editar la foto ${i + 1}`}><FotoPrenda foto={f} prenda={prenda} lugar="media" adorno /></button>
              <p>{i === 0 ? <span className="fuerte">Principal</span> : `Foto ${i + 1}`}</p>
              <p className="suave">{f.plano ? NOMBRE_PLANO[f.plano] : 'Sin plano'}</p>
              {avisos.map((a) => <p key={a} className="panel-nota">{TEXTO_AVISO[a]}</p>)}
            </li>
          );
        })}
        {subidas.map((s) => (
          <li key={s.clave}>
            <div className="panel-foto subiendo">
              <img src={s.muestra} alt="" />
              {s.paso !== 'falla' && <progress max={1} value={s.paso === 'lista' ? 1 : s.paso === 'sube' ? s.avance : 0} aria-label={`Subiendo ${s.nombre}`} />}
            </div>
            {s.paso === 'falla' ? <><p className="error">{s.problema}</p><button type="button" className="texto-boton" onClick={() => sacar(s.clave)}>Sacarla</button></>
              : <p className="suave">{ESTADO[s.paso]}</p>}
          </li>
        ))}
      </ul>
      <p role="status" className="oculto">{subidas.length > fallaron.length ? `Subiendo ${subidas.length - fallaron.length}` : `${fotos.length} fotos${fallaron.length ? `, ${fallaron.length} sin subir` : ''}`}</p>
      {/* Uno solo para todas, abajo y quieto: al lado de cada foto se movía a medida que las otras terminaban. */}
      {otraVez.length > 0 && <p className="panel-reintentar"><button type="button" className="boton principal chico" onClick={() => reintentar(otraVez)}>{otraVez.length > 1 ? `Reintentar las ${otraVez.length}` : 'Reintentar'}</button></p>}
      {lugar > 0 ? (
        <label className="boton secundario panel-sumar">
          {fotos.length ? 'Sumar más fotos' : 'Elegir las fotos'}
          <input type="file" accept="image/*" multiple onChange={(e) => { sumar([...(e.currentTarget.files ?? [])].slice(0, lugar)); e.currentTarget.value = ''; }} />
        </label>
      ) : <p className="suave">Ya están las {MAXIMO_POR_PRENDA} fotos que entran.</p>}
      {fotos.length > 0 && faltan.length > 0 && <p className="suave">El manual pide al menos tres de cuatro planos. Faltan: {enLista(faltan.map((p) => NOMBRE_PLANO[p].toLowerCase()))}.</p>}
      {fotos.map((f, i) => <EditarFoto key={f.id} foto={f} n={i} total={fotos.length} prenda={prenda} mover={mover} />)}
    </section>
  );
}

function EditarFoto({ foto: f, n, total, prenda, mover }: { foto: Foto; n: number; total: number; prenda: { nombre: string; color: string }; mover(id: string, a: number): void }) {
  const id = `foto-${f.id}`;
  const [foco, setFoco] = useState({ x: f.focoX, y: f.focoY });
  const angosta = f.alto / f.ancho > 1.27;
  const ancha = f.alto / f.ancho < 1.23;
  const cambiar = (a: number) => { cerrarHoja(id); mover(f.id!, a); };
  return (
    <Hoja id={id} borde="inferior" nombre={`Foto ${n + 1}`}>
      <div className="hoja-cabeza"><p className="hoja-titulo">{n === 0 ? 'Foto principal' : `Foto ${n + 1}`}</p><button className="texto-boton" {...cierra(id)}>Cerrar</button></div>
      <Form method="post" className="editar-foto grupo" onSubmit={() => cerrarHoja(id)} preventScrollReset>
        <input type="hidden" name="foto" value={f.id} />
        <div className="editar-muestra"><FotoPrenda foto={{ ...f, focoX: foco.x, focoY: foco.y }} prenda={prenda} lugar="media" /></div>
        {angosta && <label className="campo"><span className="rotulo">Qué parte se ve</span><input type="range" name="focoY" min={0} max={100} value={foco.y} onChange={(e) => setFoco({ ...foco, y: e.currentTarget.valueAsNumber })} /><span className="extremos suave"><span>Más arriba</span><span>Más abajo</span></span></label>}
        {ancha && <label className="campo"><span className="rotulo">Qué parte se ve</span><input type="range" name="focoX" min={0} max={100} value={foco.x} onChange={(e) => setFoco({ ...foco, x: e.currentTarget.valueAsNumber })} /><span className="extremos suave"><span>Izquierda</span><span>Derecha</span></span></label>}
        {!angosta && <input type="hidden" name="focoY" value={foco.y} />}
        {!ancha && <input type="hidden" name="focoX" value={foco.x} />}
        <fieldset><legend className="rotulo">Plano</legend><div className="pastillas">{(Object.keys(NOMBRE_PLANO) as Plano[]).map((p) => <label key={p} className="pastilla"><input type="radio" name="plano" value={p} defaultChecked={f.plano === p} />{NOMBRE_PLANO[p]}</label>)}</div></fieldset>
        <Campo nombre="alternativo" rotulo="Qué se ve en la foto" opcional maxLength={200} defaultValue={f.alternativo} ayuda="Lo escucha quien no puede verla. Vacío, se dice el nombre y el color." />
        <button type="submit" name="accion" value="foto" className="boton principal">Guardar la foto</button>
        <div className="editar-mover">
          {n > 0 && <button type="button" className="texto-boton" onClick={() => cambiar(0)}>Poner primera</button>}
          {n > 1 && <button type="button" className="texto-boton" onClick={() => cambiar(n - 1)}>Mover antes</button>}
          {n < total - 1 && <button type="button" className="texto-boton" onClick={() => cambiar(n + 1)}>Mover después</button>}
          <button type="submit" name="accion" value="quitar-foto" className="texto-boton">Quitar la foto</button>
        </div>
      </Form>
    </Hoja>
  );
}
