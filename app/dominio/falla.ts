/** Algo que no se puede hacer por una regla del negocio. No es un error del programa. */
export class Falla extends Error {
  readonly motivo: string;
  readonly detalle: unknown;
  constructor(motivo: string, detalle?: unknown) {
    super(motivo);
    this.name = 'Falla';
    this.motivo = motivo;
    this.detalle = detalle;
  }
}
