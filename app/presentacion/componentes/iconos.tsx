import type { ReactNode } from 'react';

/** Trazo fino y parejo, del mismo grosor que las serifas del logo a ese tamaño. Son adorno: el nombre va en el botón o el enlace.
    `corrido` arrima el dibujo a un costado, para que la tinta quede justo en el margen de la página y no un poco adentro. */
const Icono = ({ corrido = 0, children }: { corrido?: number; children: ReactNode }) => (
  <svg className="icono" viewBox={`${corrido} 0 24 24`} width={24} height={24} fill="none" stroke="currentColor" strokeWidth={1.25} aria-hidden="true">{children}</svg>
);
export const IconoMenu = () => <Icono><path d="M0 8.5h22M0 15.5h22" /></Icono>;
export const IconoCerrar = ({ lado = 'derecha' }: { lado?: 'izquierda' | 'derecha' }) => <Icono corrido={lado === 'izquierda' ? 4 : -4}><path d="m4.5 4.5 15 15M19.5 4.5l-15 15" /></Icono>;
export const IconoBolsa = () => <Icono corrido={-2.85}><path d="M4.5 7.5h15l1 14h-17zM8.5 7.5V6a3.5 3.5 0 0 1 7 0v1.5" /></Icono>;
// Los de la barra del panel: el día, la bolsa, la etiqueta colgante, la percha y la lista.
export const IconoHoy = () => <Icono><circle cx={12} cy={12} r={4} /><path d="M12 2.5V5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" /></Icono>;
export const IconoVentas = () => <Icono><path d="M4.5 7.5h15l1 14h-17zM8.5 7.5V6a3.5 3.5 0 0 1 7 0v1.5" /></Icono>;
export const IconoVender = () => <Icono><path d="M8 2.5h8L19.5 7v14.5h-15V7z" /><circle cx={12} cy={7.25} r={1.5} /></Icono>;
export const IconoStock = () => <Icono><path d="M9.75 6A2.25 2.25 0 1 1 12 8.25V10M12 10l9.4 7.2c.9.7.4 2.3-.9 2.3h-17c-1.3 0-1.8-1.6-.9-2.3z" /></Icono>;
export const IconoMas = () => <Icono><path d="M3.5 6.5h17M3.5 12h17M3.5 17.5h10" /></Icono>;
export const IconoFlecha = () => <Icono corrido={-1.6}><path d="M2 12h19.5M15 5.5l6.5 6.5-6.5 6.5" /></Icono>;
export const IconoFiltros = () => <Icono corrido={2}><path d="M2 8h12M20 8h2M2 16h2M10 16h12" /><circle cx={17} cy={8} r={2.75} /><circle cx={7} cy={16} r={2.75} /></Icono>;
export const IconoEscanear = () => <Icono><path d="M2.5 8V2.5H8M16 2.5h5.5V8M21.5 16v5.5H16M8 21.5H2.5V16M2.5 12h19" /></Icono>;
