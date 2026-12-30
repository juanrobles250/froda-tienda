// Lo que puede hacer el equipo en el panel, por partes. Quien no es del equipo recibe la falla `sin_permiso`;
// lo que es solo de administradoras, `solo_administradora`. Lo controla la base en cada operación.
import type { DiaLibre, Especial, Franja } from '../dominio/cita.ts';
import type { TipoEnLaCuenta } from '../dominio/cuenta.ts';
import type { Ajustes, Zona } from '../dominio/entrega.ts';
import type { Direccion } from '../dominio/contacto.ts';
import type { Planilla } from '../dominio/exportar.ts';
import type { Compra, TipoDeMovimiento, TipoDePago } from '../dominio/finanzas.ts';
import type { Estado, Pago } from '../dominio/pedido.ts';
import type { Foto, Prenda, TalleContado, Viaje } from '../dominio/prenda.ts';
import type { Canal, PrendaParaVender, Salida } from '../dominio/venta.ts';
import type { CitaVista, PedidoVisto, Rol } from './puertos.ts';

// Prendas ---------------------------------------------------------------

export interface TalleEditado { id: string | null; nombre: string | null; medidas: string; libres: number; libresVistas: number }
/** Lo que solo ve el equipo. */
export interface DatosInternos { proveedor: string; costo: number | null; notas: string }
export type ViajeNuevo = Omit<Viaje, 'id'>;
export interface PrendaEditada extends Partial<DatosInternos> {
  /** `nueva` es el número con el que nace: repetir el guardado no crea otra. `version` es la que se estaba mirando. */
  id: string | null; nueva?: string | null; version?: string | null;
  /** Uno de los que hay, o uno nuevo que se crea junto con ella. */
  viaje?: string | null; viajeNuevo?: ViajeNuevo;
  /** Es otro color de esa prenda. Solo al cargarla. */
  colorDe?: string;
  slug: string; nombre: string; descripcion: string; tipo: string; color: string; precio: number | null; talles: TalleEditado[]; combina: string[];
}
/** El `codigo` de cada talle es el de su etiqueta. `modelo` es el mismo en todos los colores. `referencia` es la foto que tenía en el panel anterior: no sale en la tienda. */
export interface PrendaDelEquipo extends Omit<Prenda, 'talles'>, DatosInternos { codigo: string; modelo: string; viaje: Viaje | null; referencia: Foto | null; talles: (TalleContado & { codigo: string })[] }
/** Una que volvió con una falla: no se cuenta para vender hasta que se arregle. */
export interface PrendaConFalla { linea: string; talle: string | null; volvio: string; venta: string; numero: number }
/** Otro color del mismo modelo. */
export interface OtroColor { id: string; codigo: string; nombre: string; color: string; precio: number | null; estado: Prenda['estado']; libres: number; foto: Foto | null }
export interface PrendaDelPanel extends PrendaDelEquipo { combina: string[]; colores: OtroColor[]; conPedidos: boolean; version: string; fallas: PrendaConFalla[] }
/** Lo que muestra la lista del stock. Lo demás está en la ficha de cada una. El costo lo recibe solo quien administra. */
export interface PrendaEnStock extends Pick<PrendaDelEquipo, 'id' | 'codigo' | 'modelo' | 'nombre' | 'tipo' | 'color' | 'precio' | 'estado' | 'proveedor' | 'costo'> {
  foto: Foto | null; /** Solo si no tiene fotos propias. */ referencia: Foto | null; viaje: string | null; talles: Pick<PrendaDelEquipo['talles'][number], 'id' | 'codigo' | 'nombre' | 'unidades' | 'vendidas' | 'reservadas'>[];
}
export interface ViajeDelPanel extends Viaje { version: string; prendas: number; unidades: number; libres: number }
export interface PanelDePrendas {
  prendas(): Promise<PrendaEnStock[]>;
  prenda(id: string): Promise<PrendaDelPanel | null>;
  guardarPrenda(p: PrendaEditada): Promise<{ id: string; slug: string }>;
  publicar(id: string): Promise<void>;
  retirar(id: string): Promise<void>;
  borrarPrenda(id: string): Promise<Foto[]>;
  arreglarFalla(linea: string): Promise<void>;
  /** Las dos son el mismo modelo, en otro color. */
  unirColor(id: string, con: string): Promise<void>;
  separarColor(id: string): Promise<void>;
  viajes(): Promise<ViajeDelPanel[]>;
  guardarViaje(v: ViajeNuevo & { id: string | null; version: string | null }): Promise<{ id: string }>;
  borrarViaje(id: string): Promise<void>;
  /** Solo a las que todavía no tienen. Devuelve a cuántas. */
  ponerPrecios(p: UnaVez & { precios: { id: string; precio: number }[] }): Promise<number>;
  sumarFoto(prenda: string, f: Omit<Foto, 'id' | 'focoX' | 'focoY'>): Promise<Foto>;
  cambiarFoto(f: Pick<Foto, 'alternativo' | 'focoX' | 'focoY' | 'plano'> & { id: string }): Promise<void>;
  ordenarFotos(prenda: string, ids: string[]): Promise<void>;
  quitarFoto(id: string): Promise<Foto & { enPedidos: boolean }>;
}

// Ventas ----------------------------------------------------------------

/** Repetir una operación con el mismo `intento` contesta lo mismo que la primera vez y no la hace de nuevo. */
export interface UnaVez { intento: string }
export interface Cobro { monto: number; medio: string }
export interface ClientaNueva { nombre: string; telefono: string; instagram: string; aceptaDatos: boolean }
export interface VentaNueva extends UnaVez {
  canal: Exclude<Canal, 'web'>; fecha: string | null; lineas: { talle: string; precio: number }[]; descuento: number; entrega: Salida;
  /** Vacío: se arregla después. */
  envio: number | null; envioForma: string; direccion: Direccion | null; notas: string; ficha: string | null; clienta: ClientaNueva | null; pagos: Cobro[];
  /** Cuánto se paga con lo que ella tenía a favor en otras compras. */
  aFavor?: number;
  /** Una reserva sin seña se suelta sola al terminar este día. */
  hasta: string | null;
}
export interface Venta extends Omit<PedidoVisto, 'pago'> {
  id: string; canal: Canal; pago: Pago | null; fecha: string; entregadaEl: string | null; cambioHasta: string | null;
}
export interface LineaDeVenta { id: string; talleId: string | null; prendaId: string | null; nombre: string; color: string; talle: string | null; precio: number | null; foto: Foto | null; devueltaEl: string | null; devolucion: 'vuelve' | 'falla' | null }
export interface PagoAnotado {
  id: string; fecha: string; tipo: TipoDePago; monto: number; detalle: string; quien: string | null;
  /** Lo que le suma a lo cobrado de esta venta: una devolución, y lo que se usó en otra, restan. */
  neto: number;
  /** Vacío: no entró plata, pasó de otra venta. */
  medio: string | null;
  /** Las otras ventas en las que se anotó junto con esta. Si se quita, se quita de todas. */
  con: { id: string; numero: number; monto: number; dio: boolean }[];
}
export interface VentaEntera extends Venta {
  version: string; mail: string; telefono: string; direccion: Direccion | null; pagadoEn: string | null; envioForma: string; notas: string; cobrado: number;
  /** La clienta ya tiene algo de esta venta, o va en camino. */
  huboEntrega: boolean;
  /** Lo que ella tiene a favor en sus otras compras. */
  aFavor: number;
  ficha: { id: string; nombre: string } | null; lineas: LineaDeVenta[]; pagos: PagoAnotado[]; historia: { cuando: string; que: string; quien: string | null }[];
}
export type VerVentas = 'todas' | 'reservas' | 'preparar' | 'camino' | 'deben' | 'cambio' | 'canceladas';
export interface CambioDePrendas extends UnaVez {
  id: string; version: string; devueltas: { linea: string; como: 'vuelve' | 'falla' }[]; nuevas: { talle: string; precio: number }[]; sale: 'llevada' | 'envio'; cobro: Cobro | null; reintegro: Cobro | null;
}
export interface VentaCorregida {
  id: string; version: string; canal: Canal; fecha: string | null; descuento: number; envio: number | null; envioForma: string; notas: string; entregadaEl: string | null; ficha: string | null; clienta: ClientaNueva | null;
}
/** Lo que la pantalla mostraba como cobrado. Si ya no es eso, la otra anotó o sacó un pago en el medio y hay que mirar de nuevo. */
export interface ComoSeVeia { cobrado: number }
export interface PanelDeVentas {
  hoy(): Promise<Hoy>;
  ventas(filtro: { ver?: VerVentas; buscar?: string; prenda?: string }): Promise<Venta[]>;
  venta(id: string): Promise<VentaEntera | null>;
  paraVender(): Promise<PrendaParaVender[]>;
  registrar(v: VentaNueva): Promise<{ id: string; numero: number }>;
  corregir(v: VentaCorregida): Promise<void>;
  /** Cobra todo lo que falta. */
  marcarPagado(id: string, igual: boolean, medio?: string): Promise<void>;
  /** `aFavor`: la reserva venció y la prenda ya la tiene otra. La plata se anota igual, a favor de la clienta. */
  cobrar(c: UnaVez & ComoSeVeia & Cobro & { id: string; fecha: string | null; reintegro?: boolean; igual?: boolean; aFavor?: boolean }): Promise<{ saldo: number }>;
  quitarPago(id: string): Promise<void>;
  /** `igual`: aunque todavía se deba una parte. */
  avanzar(id: string, hacia: Estado, igual?: boolean): Promise<void>;
  cambiarPrendas(c: CambioDePrendas): Promise<{ saldo: number | null }>;
  /** `fallas` son las que volvieron con una falla. Sin `reintegro`, lo cobrado queda a favor de la clienta. */
  cancelar(c: UnaVez & ComoSeVeia & { id: string; fallas: string[]; reintegro: Cobro | null }): Promise<{ saldo: number }>;
  extender(e: UnaVez & { id: string; minutos: number }): Promise<{ hasta: string | null }>;
}
export interface Hoy {
  dia: string; reservado: number; pagado: number; preparado: number; enCamino: number; arrepentimientos: number; publicadas: number; borradores: number; ultimaCopia: string | null; desde: string;
  vendido: number; ventas: Venta[]; porCobrar: Venta[]; aFavor: Venta[]; cambios: Venta[]; citas: Cita[]; citasPorVenir: number;
}

// Citas -----------------------------------------------------------------

export interface Cita extends CitaVista {
  id: string; version: string; telefono: string; canal: Canal; mensaje: string; notas: string; vino: boolean | null;
  /** La ficha de quien ya compró con ese teléfono. */
  ficha: string | null;
}
export interface CitaEntera extends Cita { historia: { cuando: string; que: string; quien: string | null }[] }
export interface CitaEditada extends UnaVez {
  id: string | null; version: string | null; inicio: string; nombre: string; telefono: string; canal: Canal | null; notas: string;
  /** Aunque a esa hora ya haya alguien. */
  igual?: boolean;
}
export interface Agenda { minutos: number | null; lugares: number; antesHoras: number; dias: number; semana: Franja[]; especiales: Especial[] }
export type VerCitas = 'proximas' | 'pasadas' | 'canceladas';
export interface PanelDeCitas {
  citas(ver: VerCitas): Promise<Cita[]>;
  cita(id: string): Promise<CitaEntera | null>;
  /** Los horarios libres. Al mover una cita, `menos` es ella misma: su lugar cuenta como libre. */
  libres(menos?: string): Promise<DiaLibre[]>;
  guardarCita(c: CitaEditada): Promise<{ id: string }>;
  anularCita(id: string): Promise<void>;
  marcarCita(id: string, vino: boolean | null): Promise<void>;
  agenda(): Promise<Agenda & { version: string }>;
  guardarAgenda(a: Agenda & { version: string }): Promise<void>;
}

// Clientas --------------------------------------------------------------

export interface FichaDeClienta {
  id: string; nombre: string; telefono: string; instagram: string; mail: string; localidad: string; talles: string; notas: string; aceptaDatos: boolean; compras: number; comprado: number; ultima: string | null;
}
/** Lo que muestra la lista. */
export type ClientaEnLista = Pick<FichaDeClienta, 'id' | 'nombre' | 'telefono' | 'instagram' | 'compras' | 'comprado' | 'ultima'> & { debe: number; aFavor: number };
export interface FichaEntera extends FichaDeClienta { version: string; ventas: Venta[]; citas: Cita[]; debe: number; aFavor: number;
  /** Con qué mail entra a la tienda, si se creó una cuenta. */
  web: { mail: string; desde: string } | null }
export type ClientaEditada = Omit<FichaDeClienta, 'id' | 'compras' | 'comprado' | 'ultima'> & { id: string | null; nueva: string | null; version: string | null };
export interface PanelDeClientas {
  clientas(): Promise<ClientaEnLista[]>;
  clienta(id: string): Promise<FichaEntera | null>;
  guardarClienta(c: ClientaEditada): Promise<{ id: string }>;
  borrarClienta(id: string): Promise<void>;
}

// Cuentas ---------------------------------------------------------------

/** Una clienta con plata pendiente. `desde` es la fecha de la compra más vieja. */
export interface CuentaPendiente { id: string; nombre: string; monto: number; compras: number; desde: string }
/** Quien debe en una compra y tiene a favor en otra está en las dos listas. `sinClienta`: ventas que no dicen de quién son. */
export interface Cuentas { deben: CuentaPendiente[]; aFavor: CuentaPendiente[]; sinClienta: Venta[] }
/** `mueve`: cuánto más debe desde entonces, o cuánto menos. `queda`: cómo estaba la cuenta después: más que cero debía, menos tenía a favor.
    En un pago, `ventas` dice cuánto fue a cada una; si se usó lo que tenía a favor, la última es la que se pagó con eso. */
export interface MovimientoDeCuenta {
  id: string; fecha: string; tipo: TipoEnLaCuenta; mueve: number; importe: number; queda: number; ventas: { id: string; numero: number; monto?: number; dio?: boolean }[]; detalle: string; medio: string | null; quien: string | null;
}
/** `ventas` son las que deben o tienen a favor, de la más vieja a la más nueva. `movimientos`, de lo último a lo primero. */
export interface CuentaDeClienta { id: string; nombre: string; telefono: string; ventas: Venta[]; movimientos: MovimientoDeCuenta[] }
/** Quien creó su cuenta en la tienda. La contraseña no la ve nadie: se guarda de una forma que no se puede leer. */
export interface CuentaWeb { id: string; mail: string; nombre: string; telefono: string; desde: string; pedidos: number; ficha: string | null }
/** Lo que mostraba la pantalla. Si ya no es eso, no se anota y hay que mirar de nuevo. */
export interface CuentaVista { debe: number }
export interface PanelDeCuentas {
  cuentas(): Promise<Cuentas>;
  cuenta(ficha: string): Promise<CuentaDeClienta | null>;
  /** Un pago que cubre lo que debe, desde la compra más vieja. */
  cobrarCuenta(c: UnaVez & CuentaVista & Cobro & { ficha: string; fecha: string | null }): Promise<void>;
  /** Lo que tiene a favor paga una venta, o lo que debe desde la compra más vieja. No mueve la caja. */
  usarAFavor(u: UnaVez & CuentaVista & { aFavor: number } & ({ venta: string } | { ficha: string })): Promise<void>;
  cuentasWeb(): Promise<CuentaWeb[]>;
}

// Plata -----------------------------------------------------------------

export interface Medio { id: string; nombre: string; web: Pago | null; activo: boolean }
export interface Movimiento {
  id: string; version: string; fecha: string; tipo: TipoDeMovimiento; monto: number; detalle: string; categoria: string; medioId: string; medio: string; quien: string | null;
  venta: { id: string; numero: number; nombre: string } | null;
}
export interface CierreDeCaja { id: string; fecha: string; cuando: string; esperado: number; contado: number; retirado: number; nota: string; quien: string | null }
/** `efectivo` es el medio que se cuenta al cerrar. */
export interface Caja { dia: string; medios: { id: string; nombre: string; activo: boolean; venia: number; entro: number; salio: number; hay: number }[]; efectivo: string; cierres: CierreDeCaja[]; movimientos: Movimiento[] }
export interface Finanzas {
  mes: string; ingresos: number; otros: number; gastos: number; vendido: number; ventas: number; prendas: number; costo: number; sinCosto: number;
  categorias: { nombre: string; monto: number }[]; anio: { mes: string; ingresos: number; gastos: number }[]; movimientos: Movimiento[];
}
export interface Gasto { id: string | null; version: string | null; fecha: string | null; categoria: string; detalle: string; monto: number; medio: string }
/** En un ajuste, `hay` es lo que se contó y `habia` lo que la pantalla decía que tenía que haber. */
export type MovimientoDeCaja = { medio: string; nota: string; fecha: string | null } & ({ tipo: 'retiro' | 'aporte'; monto: number } | { tipo: 'ajuste'; hay: number; habia: number });
export interface PanelDePlata {
  medios(): Promise<Medio[]>;
  /** `vistos`: los que mostraba la página al abrirla. */
  guardarMedios(m: { id: string | null; nombre: string; activo: boolean }[], vistos: Medio[]): Promise<void>;
  caja(cuantos?: number): Promise<Caja>;
  moverCaja(m: UnaVez & MovimientoDeCaja): Promise<{ monto: number }>;
  /** `hay` es el efectivo que se contó y `habia`, el que la pantalla decía que tenía que haber. */
  cerrarCaja(c: UnaVez & { hay: number; habia: number; retiro: number; nota: string }): Promise<{ diferencia: number; queda: number }>;
  finanzas(mes: string): Promise<Finanzas>;
  inversion(): Promise<Compra[]>;
  guardarGasto(g: UnaVez & Gasto): Promise<{ id: string }>;
  borrarGasto(id: string, version: string): Promise<void>;
  guardarIngreso(g: UnaVez & Omit<Gasto, 'id' | 'version' | 'categoria'>): Promise<void>;
  exportar(que: Planilla): Promise<unknown[][]>;
}

// Configuración ---------------------------------------------------------

export interface ZonaEditada extends Omit<Zona, 'id'> { id: string | null; activa: boolean }
export interface AjustesEditados extends Omit<Ajustes, 'zonas' | 'modoPrueba' | 'abierta' | 'maxPrendas' | 'citas'> { version: string; transferenciaDatos: string; zonasActivas: boolean; cambioDias: number; zonas: ZonaEditada[] }
export interface Arrepentimiento { id: string; codigo: string; pedido: string; nombre: string; mail: string; telefono: string; detalle: string; creadoEn: string; resueltoEn: string | null;
  /** El pedido con ese número, si existe, y si los datos son los mismos. El formulario lo puede mandar cualquiera. */
  pedidoId: string | null; mismoMail: boolean | null; mismoTelefono: boolean | null }
/** `entra`: ya eligió su contraseña. */
export interface PersonaDelEquipo { id: string; nombre: string; mail: string; rol: Rol; yo: boolean; entra: boolean }
export interface PanelDeAjustes {
  /** `ultimaCopia`: cuándo se guardó la última copia de seguridad. `desde`: cuándo se armó la base. */
  ajustes(): Promise<AjustesEditados & { modoPrueba: boolean; abierta: boolean; publicadas: number; ultimaCopia: string | null; desde: string }>;
  guardarAjustes(a: AjustesEditados): Promise<void>;
  arrepentimientos(): Promise<Arrepentimiento[]>;
  resolverArrepentimiento(id: string): Promise<void>;
  equipo(): Promise<PersonaDelEquipo[]>;
  /** Con mail, suma a alguien: si no tenía una cuenta, queda creada sin contraseña. Con id, le cambia el nombre o el rol. Dice quién es y si ya puede entrar. */
  guardarPersona(p: { id: string } & { nombre: string; rol: Rol } | { mail: string; nombre: string; rol: Rol }): Promise<{ id: string; entra: boolean }>;
  /** Guarda la huella de un enlace para que elija su contraseña. Sirve tres días y una vez, y deja sin efecto el anterior. */
  darAcceso(id: string, huella: string): Promise<void>;
  /** Abre la tienda al público, o la deja solo para el equipo. */
  abrirTienda(abierta: boolean): Promise<void>;
  sacarPersona(id: string): Promise<void>;
}

export interface Panel extends PanelDePrendas, PanelDeVentas, PanelDeCitas, PanelDeClientas, PanelDeCuentas, PanelDePlata, PanelDeAjustes {}
