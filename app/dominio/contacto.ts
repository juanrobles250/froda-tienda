export interface Direccion { calle: string; piso: string; localidad: string; provincia: string; codigoPostal: string; indicaciones: string }
export interface Contacto { nombre: string; mail: string; telefono: string }
export type Errores<T> = Partial<Record<keyof T, string>>;

export const PROVINCIAS = ['Buenos Aires', 'Catamarca', 'Chaco', 'Chubut', 'Ciudad Autónoma de Buenos Aires', 'Córdoba', 'Corrientes', 'Entre Ríos',
  'Formosa', 'Jujuy', 'La Pampa', 'La Rioja', 'Mendoza', 'Misiones', 'Neuquén', 'Río Negro', 'Salta', 'San Juan', 'San Luis', 'Santa Cruz', 'Santa Fe',
  'Santiago del Estero', 'Tierra del Fuego', 'Tucumán'];

export const esMail = (m: string): boolean => /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(m) && m.length <= 200;
export const soloNumeros = (t: string): string => t.replace(/\D/g, '');

/** El número como lo pide WhatsApp: 549 y la característica, sin el 0 ni el 15. Si no se entiende, `null`. */
export function telefonoWhatsApp(t: string): string | null {
  let n = soloNumeros(t).replace(/^00/, '').replace(/^(549?)?0?(?=(\d{10}|\d{12})$)/, '');
  if (n.length === 12) n = n.replace(/^(11|\d{3,4}?)15/, '$1'); // La característica tiene dos números solo en Buenos Aires.
  return /^(11|[23]\d)\d{8}$/.test(n) ? `549${n}` : null;
}

export function revisarContacto(c: Contacto): Errores<Contacto> {
  const e: Errores<Contacto> = {};
  if (c.nombre.trim().length < 2) e.nombre = 'Escribí tu nombre y apellido.';
  else if (c.nombre.length > 120) e.nombre = 'El nombre es demasiado largo.';
  if (!esMail(c.mail.trim())) e.mail = 'Revisá el mail: tiene que ser como nombre@correo.com.';
  const n = soloNumeros(c.telefono).length;
  if (n < 8 || n > 15) e.telefono = 'Escribí el teléfono con la característica, solo números.';
  return e;
}

export function revisarDireccion(d: Direccion): Errores<Direccion> {
  const e: Errores<Direccion> = {};
  if (!d.calle.trim()) e.calle = 'Escribí la calle y el número.';
  if (!d.localidad.trim()) e.localidad = 'Escribí la localidad.';
  if (!PROVINCIAS.includes(d.provincia)) e.provincia = 'Elegí la provincia.';
  return e;
}

export const CLAVE_MINIMA = 10;
export const revisarClave = (clave: string): string | undefined => {
  if (clave.length < CLAVE_MINIMA) return `La contraseña tiene que tener ${CLAVE_MINIMA} caracteres o más.`;
  if (clave.length > 200) return 'La contraseña es demasiado larga.';
  return new Set(clave).size < 4 ? 'Elegí una contraseña menos repetida.' : undefined;
};
