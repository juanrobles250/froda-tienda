import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import type { Rol } from '../../aplicacion/puertos.ts';
import type { Rubro } from '../../dominio/catalogo.ts';
import { enlaceWhatsApp } from '../../dominio/pedido.ts';
import lockup from '../lockup-marfil.svg?url&no-inline';
import { abre, CambioDePagina, cierra, Hoja } from './hoja.tsx';
import { IconoBolsa, IconoCerrar, IconoMenu } from './iconos.tsx';
import { Logotipo } from './logo.tsx';
import { FotoPrenda } from './foto.tsx';

export interface DatosMarco { modoPrueba: boolean; abierta: boolean; /** No abrió al público y quien la visita no es del equipo: quedan el logo y lo que la ley pide a mano. */ cerrada: boolean; /** Sin quien mande los mails, las clientas no pueden crear una cuenta (R44). */ conMails: boolean; whatsapp: string; instagram: string; /** Se puede pedir una cita. */ citas: boolean; enBolsa: number; conCuenta: boolean; rol: Rol | null; dibujar: boolean; rubros: Rubro[] }

export function Encabezado({ modoPrueba, abierta, cerrada, conMails, citas, enBolsa, conCuenta, dibujar }: DatosMarco) {
  const { pathname } = useLocation();
  return (
    <>
      <CambioDePagina ruta={pathname} />
      <a href="#contenido" className="saltar">Ir al contenido</a>
      {/* La Disposición 954/2025 pide el botón de arrepentimiento a la vista apenas se entra. */}
      <section className="cinta ancho" aria-label="Avisos">
        <p>{modoPrueba ? 'Tienda de prueba' : abierta || cerrada ? 'Indumentaria femenina' : 'Cerrada al público'}</p>
        <Link to="/arrepentimiento">Botón de arrepentimiento</Link>
      </section>
      <header className="encabezado">
        <div className="enc-lado">
          {!cerrada && <>
            <button className="enc-icono solo-angosto" aria-label="Menú" {...abre('menu')}><IconoMenu /></button>
            <NavLink to="/prendas" end className="enc-enlace solo-ancho">La selección</NavLink>
            <NavLink to="/como-comprar" className="enc-enlace solo-ancho">Cómo comprar</NavLink>
            {citas && <NavLink to="/cita" className="enc-enlace solo-ancho">Pedir una cita</NavLink>}
          </>}
        </div>
        <Link to={cerrada ? '/pronto' : '/'} className="enc-logo" aria-label="FRODA, inicio"><Logotipo dibujar={dibujar} /></Link>
        <div className="enc-lado">
          {!cerrada && (conMails || conCuenta) && <NavLink to="/cuenta" className="enc-enlace solo-ancho">{conCuenta ? 'Mi cuenta' : 'Entrar'}</NavLink>}
          {!cerrada && <Bolsa n={enBolsa} />}
        </div>
      </header>
    </>
  );
}

/** El número va adentro de la bolsa. Al sumar una prenda, da un salto. */
function Bolsa({ n }: { n: number }) {
  const antes = useRef(n);
  const [cambia, setCambia] = useState(0);
  useEffect(() => { if (n > antes.current) setCambia((c) => c + 1); antes.current = n; }, [n]);
  return (
    <NavLink to="/bolsa" className="enc-icono enc-bolsa" aria-label={n === 0 ? 'Bolsa' : `Bolsa, ${n} ${n === 1 ? 'prenda' : 'prendas'}`}>
      <IconoBolsa />
      {n > 0 && <span key={cambia} className={cambia ? 'enc-cuantas cambia' : 'enc-cuantas'}>{n}</span>}
    </NavLink>
  );
}

export function Menu({ whatsapp, instagram, citas, conCuenta, conMails, rol, rubros, enBolsa }: DatosMarco) {
  return (
    <Hoja id="menu" borde="izquierda" nombre="Menú" clase="menu">
      <div className="encabezado menu-cabeza">
        <div className="enc-lado"><button className="enc-icono" aria-label="Cerrar" {...cierra('menu')}><IconoCerrar lado="izquierda" /></button></div>
        <span className="enc-logo"><Logotipo /></span>
        <div className="enc-lado"><Bolsa n={enBolsa} /></div>
      </div>
      <nav aria-label="Principal" className="menu-interior">
        <ul className="menu-grande">
          <li><Link to="/prendas">Toda la selección</Link></li>
          {rubros.map((r) => <li key={r.nombre}><Link to={`/prendas?tipo=${encodeURIComponent(r.nombre)}`}>{r.nombre}</Link></li>)}
        </ul>
        {rubros.length > 0 && <FotosDelMenu rubros={rubros} />}
        <ul className="menu-chico">
          {citas && <li><Link to="/cita">Pedir una cita</Link></li>}
          {(conMails || conCuenta) && <li><Link to="/cuenta">{conCuenta ? 'Mi cuenta' : 'Entrar a mi cuenta'}</Link></li>}
          <li><Link to="/como-comprar">Cómo comprar</Link></li>
          <li><Link to="/cambios">Cambios y devoluciones</Link></li>
          <li><Link to="/consultas">Consultas y reclamos</Link></li>
          {whatsapp && <li><a href={enlaceWhatsApp(whatsapp, 'Hola, les escribo desde la tienda.')}>WhatsApp</a></li>}
          {instagram && <li><a href={`https://www.instagram.com/${instagram}/`}>Instagram</a></li>}
          {rol && <li><Link to="/panel">El panel</Link></li>}
        </ul>
      </nav>
    </Hoja>
  );
}

/** Al costado de la lista, dos fotos de la selección: el menú también muestra ropa. */
function FotosDelMenu({ rubros }: { rubros: Rubro[] }) {
  return (
    <div className="menu-fotos" aria-hidden="true">
      {rubros.slice(-2).reverse().map(({ prenda }) => <Link key={prenda.id} to={`/prendas/${prenda.slug}`} tabIndex={-1}><FotoPrenda foto={prenda.foto} prenda={prenda} lugar="media" adorno /></Link>)}
    </div>
  );
}

/** En la compra el pie va corto: ahí lo único que importa es terminar. Sin cuentas para las clientas, al final queda la entrada del equipo. */
export function Pie({ whatsapp, instagram, citas, conCuenta, conMails, cerrada, corto }: DatosMarco & { corto: boolean }) {
  return (
    <footer className="pie sobre-bordo">
      <div className="pie-arriba">
        <img className="pie-logo" src={lockup} width={200} height={66} alt="FRODA, indumentaria femenina" loading="lazy" />
        {!corto && <nav aria-label="Más de FRODA">
          <ul>
            {!cerrada && <li><Link to="/prendas">La selección</Link></li>}
            {!cerrada && citas && <li><Link to="/cita">Pedir una cita</Link></li>}
            {!cerrada && <li><Link to="/como-comprar">Cómo comprar</Link></li>}
            <li><Link to="/cambios">Cambios y devoluciones</Link></li>
            <li><Link to="/arrepentimiento">Botón de arrepentimiento</Link></li>
            <li><Link to="/consultas">Consultas y reclamos</Link></li>
            <li><Link to="/privacidad">Privacidad</Link></li>
            {(conMails || conCuenta) && <li><Link to="/cuenta">{conCuenta ? 'Mi cuenta' : 'Entrar a mi cuenta'}</Link></li>}
            {whatsapp && <li><a href={enlaceWhatsApp(whatsapp, 'Hola, les escribo desde la tienda.')}>WhatsApp</a></li>}
            {instagram && <li><a href={`https://www.instagram.com/${instagram}/`}>Instagram</a></li>}
            {!conMails && !conCuenta && <li><Link to="/panel">Equipo</Link></li>}
          </ul>
        </nav>}
      </div>
      <p className="pie-legal">FRODA&nbsp;· [RAZÓN SOCIAL]&nbsp;· CUIT [CUIT]&nbsp;· [DOMICILIO LEGAL]</p>
    </footer>
  );
}
