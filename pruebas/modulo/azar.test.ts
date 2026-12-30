// Un equipo y la web trabajando al azar, contra un modelo propio que no usa ninguna cuenta de la tienda (R16 a R22 y R27).
// Antes de cada operación el modelo dice qué tiene que contestar la base; después, el stock, cada venta, la caja y las finanzas tienen que dar lo mismo.
// Si algo no coincide, muestra los últimos pasos. Una tanda más larga: SEMILLAS=100-130 PASOS=300.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Estado } from '../../app/dominio/pedido.ts';
import { azar, DIA, diaDe, finDelDia, HORA, masDias, MIN, pasos, semillas, suma } from './azar.ts';
import { noCoinciden } from './controles.ts';
import { equipoDe } from './equipo.ts';
import { compra, motivo, mundoLocal, type Creado } from './preparar.ts';

interface Prenda { id: string; nombre: string; precio: number; costo: number | null; comprada: string | null; publicada: boolean }
interface Talle { id: string; nombre: string; prenda: Prenda; unidades: number }
interface Linea { id: string; talle: Talle; precio: number; costo: number | null; volvio: null | 'vuelve' | 'falla' }
/** Negativo: plata que se devolvió, o que se usó en otra venta. Sin medio: pasó de una venta a otra y no tocó la caja. `junto` es lo que se anotó de una vez en más de una venta. */
interface Pago { id: string; monto: number; medio: string | null; fecha: string; junto?: string | undefined }
interface Venta {
  id: string; numero: number; web: boolean; retiro: boolean; estado: Estado; lineas: Linea[]; descuento: number; envio: number | null; pagos: Pago[]; fecha: string;
  /** `tenia` es el último plazo con fecha; `salio`, si alguna vez se entregó algo; `alCancelar`, lo que sumaban las prendas en ese momento. */
  vence: number; tenia: number | null; salio: boolean; entregada: string | null; ficha: string | null; alCancelar: number | null;
  /** Cuándo se hizo y cuánto valía ese día. `deQuien`: la ficha que coincide con el teléfono de una compra web, antes de pagarla. */
  creada: number; valia: number; deQuien: string | null;
}
const PAGAS: Estado[] = ['pagado', 'preparado', 'enviado', 'listo', 'entregado'];
const VIEJA = '2020-01-01T00:00:00.000Z'; // Una versión que ya no es: lo que manda una pantalla que quedó atrasada.

class Modelo {
  ahora = Date.parse('2026-11-27T14:00:00Z');
  prendas: Prenda[] = []; talles: Talle[] = []; ventas: Venta[] = [];
  otros: Pago[] = []; caja: Omit<Pago, 'id'>[] = []; gastos: (Pago & { categoria: string })[] = [];
  hoy = () => diaDe(this.ahora);
  estado = (v: Venta): Estado => (v.estado === 'reservado' && v.vence <= this.ahora ? 'vencido' : v.estado);
  sigue = (v: Venta) => !['vencido', 'cancelado'].includes(this.estado(v));
  quedan = (v: Venta) => v.lineas.filter((l) => !l.volvio);
  subtotal = (v: Venta) => v.alCancelar ?? suma(this.quedan(v).map((l) => l.precio));
  total = (v: Venta) => this.subtotal(v) - v.descuento + (v.envio ?? 0);
  cobrado = (v: Venta) => suma(v.pagos.map((p) => p.monto));
  saldo = (v: Venta) => (this.sigue(v) ? this.total(v) : 0) - this.cobrado(v);
  /** Las que deben (`signo` 1) o tienen a favor (-1), de la más vieja a la más nueva. Una reserva web sin pagar no es una deuda. */
  pendientes = (f: string | null, signo: number) => this.ventas.filter((v) => v.ficha === f && Math.sign(this.saldo(v)) === signo && (signo < 0 || !(v.web && v.estado === 'reservado' && this.cobrado(v) === 0)))
    .sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.creada - b.creada));
  hay = (f: string | null, signo: number) => Math.abs(suma(this.pendientes(f, signo).map(this.saldo)));
  /** Lo que tiene a favor en otras pasa a estas ventas, de la más vieja a la más nueva. Se anota junto. */
  pasar(f: string, a: Venta[], monto: number): Venta[] {
    const p = { id: '', medio: null, fecha: this.hoy(), junto: randomUUID() }, tocadas: Venta[] = [];
    for (const [ventas, signo] of [[this.pendientes(f, -1), -1], [a, 1]] as const) {
      let resta = monto;
      for (const v of ventas) {
        const cuanto = Math.min(resta, signo * this.saldo(v)); if (!cuanto) break;
        v.pagos.push({ ...p, monto: signo * cuanto }); resta -= cuanto; tocadas.push(v);
      }
    }
    return tocadas;
  }
  tomadas = (t: Talle, f: (v: Venta) => boolean = () => true) => suma(this.ventas.filter((v) => this.sigue(v) && f(v)).map((v) => this.quedan(v).filter((l) => l.talle === t).length));
  libres = (t: Talle) => t.unidades - this.tomadas(t);
  conFalla = (g: Prenda) => suma(this.ventas.map((v) => v.lineas.filter((l) => l.talle.prenda === g && l.volvio === 'falla').length));
  /** Si hay para llevarse estas, contando las que vuelven en la misma operación. */
  alcanza(ids: Talle[], vuelven: { talle: Talle; como: 'vuelve' | 'falla' }[] = []): boolean {
    return [...new Set(ids)].every((t) => ids.filter((x) => x === t).length <= this.libres(t) + vuelven.filter((l) => l.talle === t && l.como === 'vuelve').length);
  }
  /** Una reserva cuando cambia lo cobrado o el total: paga entera es una venta; con seña no vence. */
  alDia(v: Venta, fecha: string) {
    if (v.estado !== 'reservado') return;
    const c = this.cobrado(v);
    if (c >= this.total(v) && (c > 0 || this.total(v) === 0)) { v.estado = 'pagado'; v.fecha = fecha; } else if (c > 0) v.vence = Infinity;
  }
  movimientos = () => [...this.ventas.flatMap((v) => v.pagos), ...this.otros, ...this.gastos.map((g) => ({ ...g, monto: -g.monto })), ...this.caja].filter((p) => p.medio !== null);
}

async function correr(semilla: number, cuantos: number) {
  const m = await mundoLocal(), e = await equipoDe(m), { panel } = e, z = azar(semilla), M = new Modelo();
  const diario: string[] = [], medios = [e.efectivo, e.transferencia];
  const monto = (a: number, b: number) => z.entre(a * 100, b * 100);
  const reloj = (ms: number) => { M.ahora = ms; return m.hora(new Date(ms)); };
  await reloj(M.ahora);

  for (let i = 0; i < 14; i++) {
    const g: Prenda = { id: '', nombre: `Prenda ${i}`, precio: monto(10_000, 90_000), costo: z.si(0.75) ? monto(4_000, 40_000) : null, comprada: z.uno(['2026-10-05', '2026-11-20', null]), publicada: true };
    const [nombres, unidades] = [i === 5 ? ['S', 'M'] : ['M'], i < 3 ? 2 : i === 3 ? 6 : 1];
    const p = await m.prenda({ nombre: g.nombre, precio: g.precio, talles: nombres, unidades });
    await panel.guardarPrenda(e.formulario((await panel.prenda(p.id))!, { costo: g.costo, ...(g.comprada ? { viaje: undefined, viajeNuevo: { nombre: `Del ${g.comprada}`, fecha: g.comprada } } : {}) }));
    g.id = p.id; M.prendas.push(g); p.talles.forEach((id, n) => M.talles.push({ id, nombre: nombres[n]!, prenda: g, unidades }));
  }
  const fichas: string[] = [];
  for (let i = 0; i < 3; i++) fichas.push((await panel.guardarClienta({ id: null, nueva: null, version: null, nombre: `Clienta ${i}`, telefono: `381400000${i}`, mail: '', instagram: '', localidad: '', talles: '', notas: '', aceptaDatos: false })).id);

  /** Hace la operación y controla que conteste lo que el modelo esperaba. */
  const probar = async (que: string, espera: string, tarea: () => Promise<unknown>): Promise<boolean> => {
    const r = await motivo(tarea());
    diario.push(`${diario.length + 1}. ${new Date(M.ahora).toISOString()} ${que} → ${r}`);
    if (r !== espera) throw new Error(`Semilla ${semilla}. Se esperaba "${espera}".\n${diario.slice(-14).join('\n')}`);
    return r === 'ok';
  };
  /** Copia de la base los números de cada fila nueva y la ficha. Los importes los pone el modelo, y tienen que estar. */
  const numerar = async (v: Venta) => {
    const real = (await panel.venta(v.id))!, sueltos = [...real.pagos];
    v.lineas.forEach((l, i) => { l.id = real.lineas[i]!.id; });
    for (const p of v.pagos) {
      const i = sueltos.findIndex((x) => x.neto === p.monto && x.fecha === p.fecha && !!x.con.length === !!p.junto && x.medio === (p.medio === null ? null : p.medio === e.efectivo ? 'Efectivo' : 'Transferencia'));
      if (i < 0) throw new Error(`Semilla ${semilla}. No está el pago de ${p.monto} en la venta ${v.numero}.\n${diario.slice(-14).join('\n')}`);
      p.id = sueltos.splice(i, 1)[0]!.id;
    }
    expect(sueltos).toEqual([]);
    v.ficha = real.ficha?.id ?? null;
  };
  const linea = (talle: Talle, precio: number): Linea => ({ id: '', talle, precio, costo: talle.prenda.costo, volvio: null });
  const elegir = (f: (v: Venta) => boolean = () => true) => { const l = M.ventas.filter(f); return l.length ? (z.si(0.6) ? z.uno(l.slice(-8)) : z.uno(l)) : undefined; };
  const algunas = (n: number[]) => z.varios(z.si(0.7) ? M.talles.filter((t) => M.libres(t) > 0) : M.talles, z.uno(n));
  const otroDia = (seguro: number, hasta: number) => (z.si(seguro) ? null : masDias(M.hoy(), -z.entre(1, hasta)));
  const atrasada = () => z.si(0.06);
  const todas = () => [...new Set([...fichas, ...M.ventas.map((v) => v.ficha).filter((f) => f !== null)])];
  /** Casi siempre, una clienta en la que la operación tenga sentido. Si no, cualquiera. */
  const una = (sirve: (f: string) => boolean, de = todas()) => { const l = de.filter(sirve); return z.uno(l.length && z.si(0.9) ? l : de); };
  const gastoReal = async (g: Pago) => (await panel.finanzas(g.fecha.slice(0, 7))).movimientos.find((x) => x.id === g.id)!;

  const OPS: Record<string, () => Promise<void>> = {
    async venta() {
      let ts = algunas([1, 1, 1, 2, 3]); if (!ts.length) return;
      if (z.si(0.1)) ts = [...ts, ts[0]!];
      const precios = ts.map((t) => (z.si(0.8) ? t.prenda.precio : monto(5_000, 90_000)));
      const sub = suma(precios), descuento = z.si(0.6) ? 0 : z.si(0.05) ? sub : z.entre(0, Math.floor(sub * 0.3));
      const entrega = z.uno(['llevada', 'llevada', 'retira', 'envio'] as const), envio = entrega === 'envio' ? (z.si(0.4) ? null : monto(1_000, 8_000)) : 0;
      const total = sub - descuento + (envio ?? 0), cobra = z.si(0.5) ? total : z.si(0.5) ? 0 : z.entre(0, total);
      const ficha = z.si(total === cobra ? 0.5 : 0.9) ? una((x) => M.hay(x, -1) > 0, fichas) : null, aFavor = ficha && z.si(0.7) ? Math.min(cobra, M.hay(ficha, -1)) : 0, entra = cobra - aFavor;
      const pagos = entra <= 0 ? [] : entra > 10 && z.si(0.3) ? [{ monto: Math.floor(entra / 3), medio: medios[0]! }, { monto: entra - Math.floor(entra / 3), medio: medios[1]! }] : [{ monto: entra, medio: z.uno(medios) }];
      const hasta = entrega !== 'llevada' && z.si(0.5) ? masDias(M.hoy(), z.entre(0, 3)) : null, fecha = otroDia(0.75, 40), F = fecha ?? M.hoy();
      const datos = e.venta([], { lineas: ts.map((t, i) => ({ talle: t.id, precio: precios[i]! })), descuento, entrega, envio: entrega === 'envio' ? envio : null, pagos, aFavor, hasta, fecha, ficha, clienta: null });
      let hecha = { id: '', numero: 0 };
      if (!await probar(`venta ${entrega}, total ${total}, cobra ${cobra} (${aFavor} a favor), hasta ${hasta}, fecha ${fecha}`, !M.alcanza(ts) ? 'ocupada' : !ficha && cobra !== total ? 'falta_clienta' : 'ok', async () => { hecha = await panel.registrar(datos); })) return;
      if (z.si(0.3)) expect((await panel.registrar(datos)).id).toBe(hecha.id); // El mismo envío, repetido.
      const plazo = hasta ? finDelDia(hasta) : null;
      const v: Venta = {
        ...hecha, web: false, retiro: entrega !== 'envio', estado: entrega === 'llevada' ? 'entregado' : cobra >= total ? 'pagado' : 'reservado', lineas: ts.map((t, i) => linea(t, precios[i]!)), descuento, envio,
        pagos: pagos.map((p) => ({ ...p, id: '', fecha: F })), fecha: F, vence: cobra > 0 ? Infinity : plazo ?? Infinity, tenia: plazo, salio: entrega === 'llevada', entregada: entrega === 'llevada' ? F : null, ficha, alCancelar: null, creada: M.ahora, valia: total, deQuien: null,
      };
      const tocadas = ficha ? M.pasar(ficha, [v], aFavor) : [];
      M.ventas.push(v); for (const x of [v, ...tocadas]) await numerar(x);
    },
    async web() {
      const ts = algunas([1, 1, 2]); if (!ts.length) return;
      // A veces, con el teléfono de una que ya tiene ficha. Con el mismo teléfono no entran más de dos sin pagar.
      const n = z.entre(0, 2), de = z.si(0.3) && M.ventas.filter((v) => v.deQuien === fichas[n] && M.estado(v) === 'reservado').length < 2 ? n : null;
      const retiro = z.si(0.6), espera = ts.some((t) => !t.prenda.publicada) || !M.alcanza(ts) ? 'agotada' : 'ok';
      const datos = compra(ts.map((t) => t.id), { totalVisto: suma(ts.map((t) => t.prenda.precio)), entrega: retiro ? 'retiro' : 'coordinar', direccion: retiro ? null : { calle: 'Calle 1', localidad: 'Tucumán', provincia: 'Tucumán' }, ...(de === null ? {} : { telefono: `381400000${de}` }) });
      let c!: Creado;
      if (!await probar(`web, ${ts.length} prendas`, espera, async () => { c = await m.base.llamar<Creado>('crear_pedido', datos, 'servidor'); })) return;
      if (z.si(0.3)) expect(await m.base.llamar('crear_pedido', datos, 'servidor')).toMatchObject({ numero: c.numero, repetido: true, distinto: false });
      const v: Venta = {
        id: await e.idWeb(c.numero), numero: c.numero, web: true, retiro, estado: 'reservado', lineas: ts.map((t) => linea(t, t.prenda.precio)), descuento: 0, envio: retiro ? 0 : null, pagos: [], fecha: M.hoy(),
        vence: M.ahora + HORA, tenia: M.ahora + HORA, salio: false, entregada: null, ficha: null, alCancelar: null, creada: M.ahora, valia: suma(ts.map((t) => t.prenda.precio)), deQuien: de === null ? null : fichas[de]!,
      };
      M.ventas.push(v); await numerar(v);
    },
    async cobrar() {
      const v = elegir((x) => z.si(0.2) || (x.estado !== 'cancelado' && M.total(x) > M.cobrado(x))); if (!v) return;
      const falta = M.total(v) - M.cobrado(v), cuanto = z.si(0.1) ? Math.max(1, falta + 1) : z.si(0.6) ? Math.max(1, falta) : z.entre(1, Math.max(1, falta));
      const vencida = !M.sigue(v), ocupada = vencida && !M.alcanza(M.quedan(v).map((l) => l.talle)), vieja = atrasada(), fecha = otroDia(0.8, 20);
      const datos = { intento: randomUUID(), id: v.id, cobrado: M.cobrado(v) + (vieja ? 1 : 0), monto: cuanto, medio: z.uno(medios), fecha };
      const insiste = ocupada ? { aFavor: true } : { igual: true };
      const espera = (insistio: boolean) => (v.estado === 'cancelado' ? 'paso_no_permitido' : vieja ? 'cambio_en_el_medio' : vencida && !insistio ? (ocupada ? 'vencido_ocupado' : 'vencido_libre') : cuanto > falta ? 'cobro_de_mas' : 'ok');
      const que = `cobrar ${v.numero} (${M.estado(v)}) ${cuanto} de ${falta}`;
      let entro = await probar(que, espera(false), () => panel.cobrar(datos));
      if (!entro && espera(false).startsWith('vencido_') && z.si(0.8)) entro = await probar(`${que}, insiste`, espera(true), () => panel.cobrar({ ...datos, ...insiste }));
      if (!entro) return;
      if (z.si(0.3)) await panel.cobrar({ ...datos, ...(vencida ? insiste : {}) });
      v.pagos.push({ id: '', monto: cuanto, medio: datos.medio, fecha: fecha ?? M.hoy() });
      if (ocupada) v.estado = 'vencido'; else { if (vencida) { v.estado = 'reservado'; v.vence = Infinity; } M.alDia(v, fecha ?? M.hoy()); }
      await numerar(v);
    },
    async marcar() {
      const v = elegir((x) => x.web && (z.si(0.1) || ['reservado', 'vencido'].includes(x.estado))); if (!v) return;
      const falta = M.total(v) - M.cobrado(v), vencida = M.estado(v) === 'vencido', igual = z.si(0.5);
      const espera = !['reservado', 'vencido'].includes(v.estado) ? 'paso_no_permitido' : vencida && !M.alcanza(M.quedan(v).map((l) => l.talle)) ? 'vencido_ocupado' : vencida && !igual ? 'vencido_libre' : 'ok';
      if (!await probar(`marcar pagado ${v.numero} (${M.estado(v)})`, espera, () => panel.marcarPagado(v.id, igual))) return;
      if (falta > 0) v.pagos.push({ id: '', monto: falta, medio: e.transferencia, fecha: M.hoy() });
      v.estado = 'pagado'; v.fecha = M.hoy(); await numerar(v);
    },
    async quitarPago() {
      const v = elegir((x) => x.pagos.length > 0); if (!v) return;
      const p = z.uno(v.pagos), es = (x: Pago) => x === p || (!!p.junto && x.junto === p.junto), ventas = M.ventas.filter((x) => x.pagos.some(es)); // Lo que se anotó junto se quita de todas.
      const queda = (x: Venta) => suma(x.pagos.filter((y) => !es(y)).map((y) => y.monto));
      if (!await probar(`quitar un pago de ${ventas.map((x) => `${x.numero} (${M.estado(x)}, queda ${queda(x)})`).join(' y ')}: ${p.monto}`, ventas.some((x) => queda(x) < 0) ? 'primero_el_reintegro' : 'ok', () => panel.quitarPago(p.id))) return;
      for (const x of ventas) {
        x.pagos = x.pagos.filter((y) => !es(y));
        if (x.estado !== 'reservado' && !(x.estado === 'pagado' && M.saldo(x) > 0 && !x.salio)) continue;
        x.estado = 'reservado';
        x.vence = queda(x) > 0 ? Infinity : x.web ? Math.max(x.tenia!, M.ahora + HORA) : x.tenia === null ? Infinity : Math.max(x.tenia, finDelDia(M.hoy()));
        if (x.vence !== Infinity) x.tenia = x.vence;
        M.alDia(x, M.hoy());
      }
    },
    async cobrarCuenta() {
      const f = una((x) => M.pendientes(x, 1).length > z.uno([0, 1])), deben = M.pendientes(f, 1), debe = M.hay(f, 1); if (!debe && z.si(0.9)) return;
      const cuanto = z.si(0.1) ? debe + 1 : z.si(0.4) ? Math.max(1, debe) : z.entre(1, Math.max(1, debe)), vieja = atrasada(), fecha = otroDia(0.8, 20), medio = z.uno(medios);
      const datos = { intento: randomUUID(), ficha: f, monto: cuanto, medio, fecha, debe: debe + (vieja ? 1 : 0) };
      if (!await probar(`cobrar ${cuanto} de los ${debe} que debe en ${deben.map((v) => v.numero)}`, vieja ? 'cambio_en_el_medio' : cuanto > debe ? 'cobro_de_mas' : 'ok', () => panel.cobrarCuenta(datos))) return;
      if (z.si(0.3)) await panel.cobrarCuenta(datos);
      const junto = cuanto > M.saldo(deben[0]!) ? randomUUID() : undefined;
      let resta = cuanto;
      for (const v of deben) {
        const va = Math.min(resta, M.saldo(v)); if (!va) break;
        v.pagos.push({ id: '', monto: va, medio, fecha: fecha ?? M.hoy(), junto }); resta -= va;
        M.alDia(v, fecha ?? M.hoy());
      }
      for (const v of deben) await numerar(v);
    },
    async usarAFavor() {
      const en = z.si(0.5) ? elegir((x) => { const suya = x.ficha ?? x.deQuien; return !!suya && M.sigue(x) && M.saldo(x) > 0 && M.hay(suya, -1) > 0; }) : undefined, f = en ? (en.ficha ?? en.deQuien)! : una((x) => M.hay(x, 1) > 0 && M.hay(x, -1) > 0);
      const deben = en ? [en] : M.pendientes(f, 1), debe = suma(deben.map(M.saldo)), hay = M.hay(f, -1), vieja = atrasada(); if ((!debe || !hay) && z.si(0.9)) return;
      const datos = { intento: randomUUID(), ...(en ? { venta: en.id } : { ficha: f }), debe, aFavor: hay + (vieja ? 1 : 0) };
      if (!await probar(`usar ${hay} a favor en ${deben.map((v) => `${v.numero} (${M.estado(v)})`)}, que deben ${debe}`, vieja || !debe || !hay ? 'cambio_en_el_medio' : 'ok', () => panel.usarAFavor(datos))) return;
      if (z.si(0.3)) await panel.usarAFavor(datos);
      const tocadas = new Set<Venta>(deben);
      if (en) en.ficha = f;
      for (const x of M.pasar(f, deben, Math.min(debe, hay))) { tocadas.add(x); if (deben.includes(x)) M.alDia(x, M.hoy()); }
      for (const v of tocadas) await numerar(v);
    },
    async aNombreDe() {
      const v = elegir((x) => !x.web && M.sigue(x)); if (!v) return;
      const ficha = z.si(0.2) ? null : z.uno(fichas), espera = ficha !== v.ficha && v.pagos.some((p) => p.junto) ? 'pago_compartido' : !ficha && M.saldo(v) ? 'falta_clienta' : 'ok';
      if (!await probar(`poner ${v.numero} a nombre de ${ficha && 'otra'}`, espera, () => e.corregir(v.id, { ficha }))) return;
      v.ficha = ficha; M.alDia(v, M.hoy()); await numerar(v);
    },
    async avanzar() {
      const v = elegir(); if (!v) return;
      const hacia = z.uno(['preparado', 'enviado', 'listo', 'entregado'] as const), igual = z.si(0.6), antes = M.estado(v);
      const puede = { preparado: antes === 'pagado', enviado: antes === 'preparado' && !v.retiro, listo: antes === 'preparado' && v.retiro, entregado: ['reservado', 'pagado', 'preparado', 'enviado', 'listo'].includes(antes) }[hacia];
      const espera = !puede ? 'paso_no_permitido' : ['enviado', 'entregado'].includes(hacia) && antes !== 'enviado' && M.saldo(v) > 0 && !igual ? 'con_saldo' : 'ok';
      if (!await probar(`avanzar ${v.numero} (${antes}) a ${hacia}`, espera, () => panel.avanzar(v.id, hacia, igual))) return;
      if (antes === 'reservado') v.fecha = M.hoy();
      if (hacia === 'enviado' || hacia === 'entregado') v.salio = true;
      if (hacia === 'entregado') v.entregada = M.hoy();
      v.estado = hacia; await numerar(v);
    },
    async cambio() {
      const v = elegir((x) => z.si(0.1) || (M.sigue(x) && M.estado(x) !== 'enviado')); if (!v) return;
      const antes = M.estado(v), quedan = M.quedan(v), vuelven = z.varios(quedan, z.uno([0, 1, 1, 1, 2])).map((de) => ({ de, talle: de.talle, como: z.si(0.2) ? 'falla' as const : 'vuelve' as const }));
      const nuevas = algunas([0, 1, 1, 1, 2]); if (z.si(0.1) && vuelven[0]) nuevas.push(vuelven[0].talle); // La misma que devuelve.
      if (!vuelven.length && !nuevas.length) return;
      const precios = nuevas.map((t) => (z.si(0.8) ? t.prenda.precio : monto(5_000, 90_000))), sale = z.uno(['llevada', 'llevada', 'envio'] as const), manda = antes === 'entregado' && nuevas.length > 0 && sale === 'envio';
      const valia = suma(quedan.map((l) => l.precio)), vale = valia - suma(vuelven.map((l) => l.de.precio)) + suma(precios), descuento = vale >= valia ? v.descuento : Math.round((v.descuento * vale) / valia);
      const saldo = vale - descuento + (v.envio ?? 0) - M.cobrado(v), plata = saldo !== 0 && z.si(0.7) ? { monto: z.si(0.7) ? Math.abs(saldo) : z.entre(1, Math.abs(saldo)), medio: z.uno(medios) } : null, vieja = atrasada();
      const datos = await e.cambio(v.id, { devueltas: vuelven.map((l) => ({ linea: l.de.id, como: l.como })), nuevas: nuevas.map((t, i) => ({ talle: t.id, precio: precios[i]! })), sale, cobro: saldo > 0 ? plata : null, reintegro: saldo < 0 ? plata : null, ...(vieja ? { version: VIEJA } : {}) });
      const espera = !M.sigue(v) || antes === 'enviado' ? 'paso_no_permitido' : vieja ? 'cambio_en_el_medio' : !nuevas.length && vuelven.length === quedan.length ? 'devuelve_todo' : !M.alcanza(nuevas, vuelven) ? 'ocupada' : !v.ficha && !v.web && Math.abs(saldo) !== (plata?.monto ?? 0) ? 'falta_clienta' : 'ok';
      if (!await probar(`cambio en ${v.numero} (${antes}): vuelven ${vuelven.map((l) => l.como)}, salen ${nuevas.length} (${sale}), saldo ${saldo}, plata ${plata?.monto ?? 0}`, espera, () => panel.cambiarPrendas(datos))) return;
      if (z.si(0.3)) await panel.cambiarPrendas(datos);
      for (const l of vuelven) { l.de.volvio = l.como; if (l.como === 'falla') l.talle.unidades--; }
      v.lineas.push(...nuevas.map((t, i) => linea(t, precios[i]!))); v.descuento = descuento;
      if (manda) { v.estado = 'pagado'; v.entregada = null; if (v.retiro) { v.retiro = false; v.envio = null; } } else if (antes === 'entregado' && nuevas.length) v.entregada = M.hoy();
      if (plata) v.pagos.push({ id: '', monto: saldo > 0 ? plata.monto : -plata.monto, medio: plata.medio, fecha: M.hoy() });
      M.alDia(v, M.hoy()); await numerar(v);
    },
    async cancelar() {
      const v = elegir((x) => M.estado(x) !== 'vencido' || x.estado === 'vencido'); if (!v) return;
      const cobrado = M.cobrado(v), reintegro = cobrado > 0 && z.si(0.45) ? { monto: z.si(0.8) ? cobrado : z.entre(1, cobrado), medio: z.uno(medios) } : null, vieja = atrasada();
      const fallas = v.estado === 'entregado' && z.si(0.2) ? z.varios(M.quedan(v), 1) : [], datos = { intento: randomUUID(), id: v.id, cobrado: cobrado + (vieja ? 1 : 0), fallas: fallas.map((l) => l.id), reintegro };
      const espera = !M.sigue(v) ? 'paso_no_permitido' : vieja ? 'cambio_en_el_medio' : !v.ficha && !v.web && cobrado !== (reintegro?.monto ?? 0) ? 'falta_clienta' : 'ok';
      if (!await probar(`cancelar ${v.numero} (${M.estado(v)}): cobrado ${cobrado}, devuelve ${reintegro?.monto ?? 0}, con falla ${fallas.length}`, espera, () => panel.cancelar(datos))) return;
      if (z.si(0.3)) await panel.cancelar(datos);
      v.alCancelar = M.subtotal(v); v.estado = 'cancelado';
      for (const l of fallas) { l.volvio = 'falla'; l.talle.unidades--; }
      if (reintegro) v.pagos.push({ id: '', monto: -reintegro.monto, medio: reintegro.medio, fecha: M.hoy() });
      await numerar(v);
    },
    async arreglar() {
      const l = z.uno(M.ventas.flatMap((v) => v.lineas).filter((x) => x.volvio === 'falla')); if (!l) return;
      await probar('se arregló una que había vuelto con falla', 'ok', () => panel.arreglarFalla(l.id));
      if (z.si(0.4)) await panel.arreglarFalla(l.id); // La otra también lo anota: es una sola.
      l.volvio = 'vuelve'; l.talle.unidades++;
    },
    async corregir() {
      const v = elegir(M.sigue); if (!v) return;
      const descuento = z.si(0.5) ? v.descuento : z.entre(0, Math.floor(M.subtotal(v) * 0.4)), envio = v.retiro ? 0 : z.si(0.5) ? v.envio : monto(1_000, 8_000), fecha = v.web ? null : otroDia(0.7, 40), vieja = atrasada();
      const espera = vieja ? 'cambio_en_el_medio' : !v.ficha && !v.web && M.subtotal(v) - descuento + (envio ?? 0) !== M.cobrado(v) ? 'falta_clienta' : 'ok';
      if (!await probar(`corregir ${v.numero} (${v.estado}): descuento ${descuento}, envío ${envio}, fecha ${fecha}`, espera, () => e.corregir(v.id, { descuento, envio, fecha, ...(vieja ? { version: VIEJA } : {}) }))) return;
      v.descuento = descuento; v.envio = envio; if (fecha) v.fecha = fecha;
      M.alDia(v, fecha ?? M.hoy()); await numerar(v);
    },
    async devolverPlata() {
      const v = elegir((x) => M.saldo(x) < 0); if (!v) return;
      const favor = -M.saldo(v), cuanto = z.si(0.1) ? favor + 1 : z.si(0.7) ? favor : z.entre(1, favor), medio = z.uno(medios), vieja = atrasada();
      if (!await probar(`devolver plata de ${v.numero} (${M.estado(v)}): ${cuanto} de ${favor}`, vieja ? 'cambio_en_el_medio' : cuanto > favor ? 'reintegro_de_mas' : 'ok', () => e.cobrar(v.id, cuanto, { medio, reintegro: true, ...(vieja ? { cobrado: M.cobrado(v) + 1 } : {}) }))) return;
      v.pagos.push({ id: '', monto: -cuanto, medio, fecha: M.hoy() }); await numerar(v);
    },
    async extender() {
      const v = elegir((x) => z.si(0.1) || M.estado(x) === 'reservado'); if (!v) return;
      const minutos = z.uno([60, 1440]);
      if (!await probar(`dar más tiempo a ${v.numero} (${M.estado(v)})`, M.estado(v) === 'reservado' ? 'ok' : 'paso_no_permitido', () => panel.extender({ intento: randomUUID(), id: v.id, minutos }))) return;
      v.vence += minutos * MIN; if (v.vence !== Infinity) v.tenia = v.vence;
    },
    async gasto() {
      const g = M.gastos.length && z.si(0.5) ? z.uno(M.gastos) : undefined, vieja = !!g && atrasada(), version = g ? (vieja ? VIEJA : (await gastoReal(g)).version) : null, espera = vieja ? 'cambio_en_el_medio' : 'ok';
      if (g && z.si(0.4)) { if (await probar(`borrar un gasto del ${g.fecha}`, espera, () => panel.borrarGasto(g.id, version!))) M.gastos.splice(M.gastos.indexOf(g), 1); return; }
      const d = { monto: monto(500, 60_000), medio: z.uno(medios), fecha: z.si(0.5) ? M.hoy() : masDias(M.hoy(), -z.entre(1, 45)), categoria: z.uno(['Envíos', 'Packaging', 'Alquiler']) };
      let id = '';
      if (!await probar(`${g ? 'corregir' : 'cargar'} un gasto del ${d.fecha}`, espera, async () => { ({ id } = await panel.guardarGasto({ intento: randomUUID(), id: g?.id ?? null, version, detalle: 'Prueba', ...d })); })) return;
      if (g) Object.assign(g, d); else M.gastos.push({ id, ...d });
    },
    async caja() {
      const medio = z.uno(medios), tipo = z.uno(['retiro', 'aporte', 'ajuste'] as const), fecha = otroDia(0.7, 20), cuanto = monto(1_000, 50_000), hay = suma(M.movimientos().filter((x) => x.medio === medio).map((x) => x.monto)), vieja = tipo === 'ajuste' && z.si(0.2);
      if (!await probar(`caja: ${tipo}, ${fecha}`, vieja ? 'caja_cambio' : 'ok', () => panel.moverCaja({ intento: randomUUID(), medio, nota: '', fecha, ...(tipo === 'ajuste' ? { tipo, hay: cuanto, habia: hay + (vieja ? 1 : 0) } : { tipo, monto: cuanto }) }))) return;
      const mueve = tipo === 'ajuste' ? cuanto - hay : tipo === 'retiro' ? -cuanto : cuanto;
      if (mueve) M.caja.push({ monto: mueve, medio, fecha: fecha ?? M.hoy() });
    },
    async cierre() {
      const habia = suma(M.movimientos().filter((x) => x.medio === e.efectivo).map((x) => x.monto)), vieja = z.si(0.2), hay = Math.max(0, z.si(0.5) ? habia : habia + monto(-5_000, 5_000)), retiro = z.si(0.4) ? 0 : z.si(0.1) ? hay + 100 : z.entre(0, hay);
      const hecho = await probar(`cerrar la caja: había ${habia}, se contó ${hay}, se retira ${retiro}`, retiro > hay ? 'retiro_de_mas' : vieja ? 'caja_cambio' : 'ok', () => panel.cerrarCaja({ intento: randomUUID(), hay, habia: habia + (vieja ? 1 : 0), retiro, nota: '' }));
      if (!hecho) return;
      for (const mueve of [hay - habia, -retiro]) if (mueve) M.caja.push({ monto: mueve, medio: e.efectivo, fecha: M.hoy() });
    },
    async ingreso() {
      const x = M.otros.length && z.si(0.3) ? z.uno(M.otros) : undefined;
      if (x) { if (await probar('sacar otro ingreso', 'ok', () => panel.quitarPago(x.id))) M.otros.splice(M.otros.indexOf(x), 1); return; }
      const d = { medio: z.uno(medios), monto: monto(1_000, 20_000), fecha: masDias(M.hoy(), -z.entre(0, 35)) };
      if (!await probar(`otro ingreso del ${d.fecha}`, 'ok', () => panel.guardarIngreso({ intento: randomUUID(), detalle: 'Prueba', ...d }))) return;
      M.otros.push({ ...d, id: (await panel.finanzas(d.fecha.slice(0, 7))).movimientos.find((y) => y.tipo === 'otro' && !M.otros.some((o) => o.id === y.id))!.id });
    },
    async prenda() {
      const g = z.uno(M.prendas), ts = M.talles.filter((t) => t.prenda === g), vieja = atrasada();
      if (z.si(0.2)) { if (await probar(`${g.publicada ? 'sacar de la tienda' : 'publicar'} ${g.nombre}`, 'ok', () => (g.publicada ? panel.retirar(g.id) : panel.publicar(g.id)))) g.publicada = !g.publicada; return; }
      const [precio, costo] = [z.si(0.5) ? g.precio : monto(10_000, 90_000), z.si(0.6) ? g.costo : monto(4_000, 40_000)], mueve = ts.map((t) => (z.si(0.25) ? 1 : z.si(0.15) && M.libres(t) > 0 ? -1 : 0));
      const f = e.formulario((await panel.prenda(g.id))!, { precio, costo, ...(vieja ? { version: VIEJA } : {}) });
      f.talles.forEach((t, i) => { t.libres += mueve[i]!; });
      if (!await probar(`guardar ${g.nombre}, unidades ${mueve}`, vieja ? 'cambio_en_el_medio' : 'ok', () => panel.guardarPrenda(f))) return;
      g.precio = precio; g.costo = costo; ts.forEach((t, i) => { t.unidades += mueve[i]!; });
    },
    async limpiar() { await probar('limpiar las vencidas', 'ok', () => m.base.llamar('liberar_vencidas', {}, 'servidor')); for (const v of M.ventas) v.estado = M.estado(v); },
    async tiempo() { await reloj(M.ahora + (z.si(0.6) ? z.entre(5, 90) * MIN : z.si(0.65) ? z.entre(3, 20) * HORA + z.entre(0, 59) * MIN : z.entre(1, 4) * DIA)); },
  };

  async function comparar() {
    const donde = `Semilla ${semilla}, ${new Date(M.ahora).toISOString()}\n${diario.slice(-12).join('\n')}`, H = M.hoy(), numeros = (l: { numero: number }[]) => l.map((v) => v.numero).sort((a, b) => a - b);
    const [ventas, stock, hoy, caja, fichasDe, inversion, cobros, gastos, movidas, catalogo] = [
      await panel.exportar('ventas'), await panel.exportar('stock'), await panel.hoy(), await panel.caja(500), await panel.clientas(), await panel.inversion(), await panel.exportar('cobros'), await panel.exportar('gastos'), await panel.exportar('caja'),
      await m.base.llamar<{ id: string; precio: number; talles: { id: string; libres: number; reservada: boolean }[] }[]>('catalogo')];
    expect(ventas.map((f) => [f[0], f[1], f[3], f[6], f[7], f[8], f[9], f[10], f[11], f[13]]), donde).toEqual([...M.ventas].sort((x, y) => x.numero - y.numero)
      .map((v) => [v.numero, v.fecha, M.estado(v), M.subtotal(v), v.descuento, v.envio, M.total(v), M.cobrado(v), M.saldo(v), v.entregada]));
    // El stock: nada se pierde ni aparece. Y la web ofrece lo que hay, ni una de más.
    const paga = (v: Venta) => PAGAS.includes(v.estado), filas = (l: unknown[][]) => l.map((f) => f.join('/')).sort();
    expect(filas(stock.map((f) => [f[1], f[4], f[6], f[7], f[8]])), donde).toEqual(filas(M.talles.map((t) => [t.prenda.nombre, t.nombre, M.libres(t), M.tomadas(t, (v) => !paga(v)), M.tomadas(t, paga)])));
    expect(filas(catalogo.flatMap((g) => g.talles.map((t) => [t.id, g.precio, t.libres, t.reservada]))), donde).toEqual(filas(M.prendas.filter((g) => g.publicada && M.talles.some((t) => t.prenda === g && t.unidades > M.tomadas(t, paga)))
      .flatMap((g) => M.talles.filter((t) => t.prenda === g).map((t) => [t.id, g.precio, Math.min(4, M.libres(t)), M.tomadas(t, (v) => !paga(v)) > 0]))));
    // Hoy.
    const pagas = (f: (dia: string) => boolean) => M.ventas.filter((v) => paga(v) && f(v.fecha)), vendido = (l: Venta[]) => suma(l.map((v) => M.subtotal(v) - v.descuento));
    expect({ dia: hoy.dia, vendido: hoy.vendido, ventas: numeros(hoy.ventas), reservado: hoy.reservado, aFavor: numeros(hoy.aFavor), porCobrar: numeros(hoy.porCobrar), cambios: numeros(hoy.cambios) }, donde).toEqual({
      dia: H, vendido: vendido(pagas((d) => d === H)), ventas: numeros(pagas((d) => d === H)), reservado: M.ventas.filter((v) => M.estado(v) === 'reservado').length, aFavor: numeros(M.ventas.filter((v) => M.saldo(v) < 0)),
      porCobrar: numeros(M.ventas.filter((v) => M.sigue(v) && M.saldo(v) > 0 && !(v.web && v.estado === 'reservado' && M.cobrado(v) === 0))), cambios: numeros(M.ventas.filter((v) => v.estado === 'entregado' && masDias(v.entregada!, 10) >= H)),
    });
    // La caja, medio por medio.
    for (const medio of medios) {
      const l = M.movimientos().filter((x) => x.medio === medio), deHoy = l.filter((x) => x.fecha === H), { venia, entro, salio, hay } = caja.medios.find((x) => x.id === medio)!;
      expect({ venia, entro, salio, hay }, donde).toEqual({ venia: suma(l.filter((x) => x.fecha < H).map((x) => x.monto)), entro: suma(deHoy.map((x) => Math.max(0, x.monto))), salio: suma(deHoy.map((x) => Math.max(0, -x.monto))), hay: suma(l.map((x) => x.monto)) });
    }
    // Finanzas, mes por mes.
    for (const mes of ['2026-10', '2026-11', '2026-12']) {
      const f = await panel.finanzas(mes), l = pagas((d) => d.startsWith(mes)), costos = l.flatMap(M.quedan).map((x) => x.costo ?? x.talle.prenda.costo), del = (p: Omit<Pago, 'id'>[]) => suma(p.filter((x) => x.medio !== null && x.fecha.startsWith(mes)).map((x) => x.monto));
      const [ingresos, gastado] = [del([...M.ventas.flatMap((v) => v.pagos), ...M.otros]), del(M.gastos)];
      expect({ ingresos: f.ingresos, otros: f.otros, gastos: f.gastos, vendido: f.vendido, ventas: f.ventas, prendas: f.prendas, costo: f.costo, sinCosto: f.sinCosto, categorias: suma(f.categorias.map((c) => c.monto)), movimientos: suma(f.movimientos.map((x) => x.monto)), anio: f.anio.find((x) => x.mes === mes) }, donde).toEqual({
        ingresos, otros: del(M.otros), gastos: gastado, vendido: vendido(l), ventas: l.length, prendas: costos.length, costo: suma(costos.map((c) => c ?? 0)), sinCosto: costos.filter((c) => c === null).length, categorias: gastado, movimientos: ingresos - gastado, anio: { mes, ingresos, gastos: gastado },
      });
    }
    // Las clientas.
    for (const f of fichasDe) {
      const l = M.ventas.filter((v) => v.ficha === f.id && paga(v));
      expect({ compras: f.compras, comprado: f.comprado, ultima: f.ultima }, donde).toEqual({ compras: l.length, comprado: vendido(l), ultima: l.map((v) => v.fecha).sort().at(-1) ?? null });
    }
    // Las cuentas: lo que debe cada una y lo que tiene a favor, igual en la lista, en la sección, en su cuenta y en el último renglón del detalle.
    const cuentas = await panel.cuentas();
    for (const f of fichasDe) {
      const debe = M.hay(f.id, 1), aFavor = M.hay(f.id, -1), en = (l: typeof cuentas.deben) => l.find((x) => x.id === f.id)?.monto ?? 0;
      expect([f.debe, f.aFavor, en(cuentas.deben), en(cuentas.aFavor)], donde).toEqual([debe, aFavor, debe, aFavor]);
      if (!fichas.includes(f.id)) continue;
      const { ventas: suyas, movimientos: l } = (await panel.cuenta(f.id))!;
      expect(suyas.map((v) => v.numero), donde).toEqual([...M.pendientes(f.id, 1), ...M.pendientes(f.id, -1)].sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.creada - b.creada)).map((v) => v.numero));
      expect(l[0]?.queda ?? 0, donde).toBe(debe - aFavor);
      l.forEach((x, i) => expect(x.queda, donde).toBe((l[i + 1]?.queda ?? 0) + x.mueve));
      for (const x of l) {
        if (x.tipo === 'compra' || x.tipo === 'reserva') expect([x.ventas[0]!.numero, x.importe], donde).toEqual([x.ventas[0]!.numero, M.ventas.find((v) => v.numero === x.ventas[0]!.numero)!.valia]);
        if (x.tipo === 'uso') expect(x.mueve, donde).toBe(0);
      }
    }
    expect(numeros(cuentas.sinClienta), donde).toEqual(numeros([...M.pendientes(null, 1), ...M.pendientes(null, -1)]));
    // Lo invertido y lo recuperado, por compra. El reparto del descuento entre prendas redondea al centavo.
    for (const c of inversion) {
      const ps = M.prendas.filter((g) => g.comprada === (c.viaje?.fecha ?? null)), de = (g: Prenda) => M.talles.filter((t) => t.prenda === g), entraron = (g: Prenda) => suma(de(g).map((t) => t.unidades)) + M.conFalla(g);
      const neto = (f: (v: Venta) => boolean) => suma(M.ventas.filter((v) => M.sigue(v) && f(v)).flatMap((v) => M.quedan(v).filter((l) => ps.includes(l.talle.prenda)).map((l) => (l.precio * (M.subtotal(v) - v.descuento)) / M.subtotal(v))));
      expect({ unidades: c.unidades, invertido: c.invertido, libres: c.libres }, donde).toEqual({ unidades: suma(ps.map(entraron)), invertido: suma(ps.map((g) => (g.costo ?? 0) * entraron(g))), libres: suma(ps.flatMap(de).map(M.libres)) });
      expect(Math.abs(c.recuperado - neto(paga)), donde).toBeLessThan(200);
      expect(Math.abs(c.reservado - neto((v) => !paga(v))), donde).toBeLessThan(200);
    }
    // Las planillas de la plata y las reglas de siempre.
    expect([suma(cobros.map((f) => Number(f[4]))), suma(gastos.map((f) => Number(f[3]))), suma(movidas.map((f) => Number(f[2])))], donde).toEqual([suma([...M.ventas.flatMap((v) => v.pagos), ...M.otros].map((p) => p.monto)), suma(M.gastos.map((g) => g.monto)), suma(M.caja.map((c) => c.monto))]);
    expect(await noCoinciden(m.conexion), donde).toEqual({});
  }

  const bolsa = Object.entries({ venta: 5, web: 5, cobrar: 4, cobrarCuenta: 3, usarAFavor: 5, aNombreDe: 2, marcar: 3, quitarPago: 3, avanzar: 5, cambio: 6, cancelar: 3, arreglar: 1, corregir: 3, devolverPlata: 2, extender: 1, gasto: 2, caja: 1, cierre: 1, ingreso: 1, prenda: 3, limpiar: 1, tiempo: 6 }).flatMap(([k, n]) => Array<string>(n).fill(k));
  await comparar();
  for (let i = 1; i <= cuantos; i++) {
    await reloj(M.ahora + 1000); // Cada operación lleva su tiempo: dos cambios seguidos no tienen la misma versión.
    await OPS[z.uno(bolsa)]!();
    if (i % 4 === 0 || i === cuantos) await comparar();
  }
  await m.cerrar();
  return diario.length;
}

describe('R16 a R22 y R27 · operaciones al azar contra un modelo propio', () => {
  for (const semilla of semillas([11, 22, 33, 44])) it(`semilla ${semilla}: el stock, las ventas, la caja y las finanzas dan lo mismo`, async () => { expect(await correr(semilla, pasos(200))).toBeGreaterThan(0); }, 300_000);
});
