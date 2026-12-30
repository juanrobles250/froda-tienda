// Lo que la aplicación necesita de afuera. Quien lo implementa está en `infraestructura`.
import type { DiaLibre } from '../dominio/cita.ts';
import type { Ajustes } from '../dominio/entrega.ts';
import type { Direccion } from '../dominio/contacto.ts';
import type { Entrega, Estado, Pago } from '../dominio/pedido.ts';
import type { Foto, Prenda } from '../dominio/prenda.ts';

export interface Ficha extends Prenda { combina: Prenda[]; /** Los otros colores del mismo modelo que se pueden comprar. */ colores: Prenda[] }
export interface Linea { talleId: string; prenda: Prenda }

/** El borde con el panel de gestión. Cuando se integre el definitivo, se cambia quien implementa esto y nada más. */
export interface Inventario {
  catalogo(): Promise<Prenda[]>;
  ficha(slug: string): Promise<Ficha | null>;
  lineas(talles: string[]): Promise<Linea[]>;
  /** El enlace de la prenda que tiene ese código en la etiqueta. Vacío: no está en la tienda. */
  porCodigo(codigo: string): Promise<string | null>;
}

export interface PedidoNuevo {
  intento: string; talles: string[]; nombre: string; mail: string; telefono: string; entrega: Entrega; zona: string | null;
  direccion: Direccion | null; pago: Pago; totalVisto: number | null; clienta: string | null; conexion: string;
}
export interface PrendaDePedido { nombre: string; color: string; talle: string | null; precio: number | null; foto: Foto | null; slug: string | null; devuelta: boolean }
export interface PedidoVisto {
  numero: number; codigo: string; estado: Estado; nombre: string; entrega: Entrega; zona: string | null; pago: Pago;
  subtotal: number | null; descuento: number; envio: number | null; total: number | null;
  /** Lo que falta cobrar. Negativo: plata a favor de la clienta. */
  saldo: number | null;
  /** Vacío: no vence sola, porque ya hay una parte paga. */
  venceEn: string | null;
  creadoEn: string; conCuenta: boolean; prendas: PrendaDePedido[];
}
export interface Pedidos {
  /** Si ya estaba guardado de un intento anterior, `distinto` dice si lo que se manda ahora no es lo mismo. */
  crear(p: PedidoNuevo): Promise<{ numero: number; codigo: string; repetido: boolean; distinto?: boolean }>;
  /** El que quedó guardado con ese intento, si llegó a entrar. `sigue`: no venció ni se canceló. */
  delIntento(intento: string): Promise<{ codigo: string; sigue: boolean; talles: string[] } | null>;
  /** Con el mail de la cuenta que lo mira, dice si el pedido se hizo con ese mismo. */
  ver(codigo: string, mail?: string): Promise<(PedidoVisto & { mismoMail: boolean }) | null>;
  datosParaPagar(codigo: string): Promise<string | null>;
  liberarVencidas(): Promise<number>;
}

export interface Tienda {
  ajustes(): Promise<Ajustes>;
  /** El mismo formulario dos veces, con el mismo `intento`, es un solo pedido. */
  pedirArrepentimiento(p: { intento: string | null; pedido: string; nombre: string; mail: string; telefono: string; detalle: string }): Promise<{ codigo: string; creadoEn: string }>;
  /** Cuenta un intento y dice si todavía se permite. */
  permitido(clave: string, maximo: number, segundos: number): Promise<boolean>;
}

export interface CitaNueva { intento: string; inicio: string; nombre: string; telefono: string; mensaje: string; prenda: string | null; clienta: string | null; conexion: string }
export interface CitaVista { codigo: string; inicio: string; minutos: number; nombre: string; cancelo: 'clienta' | 'equipo' | null; prenda: Prenda | null }
export interface Citas {
  /** Sin `minutos`, el equipo todavía no cargó los horarios. */
  libres(): Promise<{ minutos: number | null; dias: DiaLibre[] }>;
  /** `distinta`: ya estaba tomada por un intento anterior, y en otro horario. */
  pedir(c: CitaNueva): Promise<{ codigo: string; distinta: boolean }>;
  ver(codigo: string): Promise<CitaVista | null>;
  cancelar(codigo: string): Promise<void>;
}

export type TipoAviso = 'confirmado' | 'pagado' | 'enviado' | 'listo' | 'arrepentimiento' | 'arrepentimiento_equipo' | 'cita' | 'cita_cancelada';
export interface Aviso { id: string; tipo: TipoAviso; para: string; pedido: PedidoVisto | null; arrepentimiento: { codigo: string; nombre: string; pedido: string } | null; cita: { id: string; inicio: string } | null }
/** `tomar` aparta los que entrega: otra pasada a la vez no los vuelve a mandar. */
export interface Avisos { tomar(): Promise<Aviso[]>; resultado(id: string, problema?: string): Promise<void> }

export interface Carta { para: string; asunto: string; titulo: string; parrafos: string[]; boton?: { texto: string; url: string } }
export interface Correo { enviar(c: Carta): Promise<void> }

export interface DepositoFotos {
  guardar(nombre: string, bytes: Uint8Array): Promise<void>;
  leer(nombre: string): Promise<Uint8Array | null>;
  borrar(nombres: string[]): Promise<void>;
}

export interface Persona { id: string; mail: string }
export interface Identidad {
  /** Manda un enlace para elegir la contraseña y contesta siempre igual, exista o no la cuenta.
      La contraseña se elige recién al abrirlo. Si se pidiera antes, alguien podría registrarse con el mail de otra y entrar con la suya cuando ella lo confirme. */
  registrar(mail: string, enlace: (ruta: string) => string): Promise<void>;
  pedirRecupero(mail: string, enlace: (ruta: string) => string): Promise<void>;
  /** El mail de quien elige su contraseña con ese enlace. `null`: venció o ya se usó. */
  deQuien(codigo: string): Promise<string | null>;
  /** Guarda la contraseña, cierra las sesiones viejas y abre una. Si el enlace le llegó por mail, además lo da por confirmado. `null`: el enlace venció o ya se usó. */
  elegirClave(codigo: string, clave: string): Promise<string | null>;
  /** La sesión, o `null` si el mail y la contraseña no coinciden. */
  ingresar(mail: string, clave: string): Promise<string | null>;
  quien(sesion: string): Promise<Persona | null>;
  salir(sesion: string): Promise<void>;
  borrar(id: string): Promise<void>;
}

export interface Perfil { nombre: string; telefono: string; direccion: Direccion | null }
export interface MiPedido { numero: number; codigo: string; estado: Estado; total: number | null; creadoEn: string; prendas: { nombre: string; talle: string | null; foto: Foto | null }[] }
/** `ventas` carga prendas, ventas y clientas. `administradora`, además, ve las finanzas y la caja, y maneja los ajustes y el equipo. */
export type Rol = 'administradora' | 'ventas';
/** Lo de una clienta, con sus propios permisos. */
export interface MiCuenta {
  /** Qué puede hacer en el panel. Vacío: no es del equipo. */
  rol(): Promise<Rol | null>;
  pedidos(): Promise<MiPedido[]>;
  /** Las que tiene por delante. */
  citas(): Promise<CitaVista[]>;
  perfil(): Promise<Perfil | null>;
  guardarPerfil(p: Perfil): Promise<void>;
  vincular(codigo: string): Promise<boolean>;
  olvidarme(): Promise<void>;
}
