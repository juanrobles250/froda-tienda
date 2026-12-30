// Las pruebas corren con la hora de verdad, salvo en dos casos. Es la hora de Tucumán.
// - Como si fuera otro momento: RELOJ=2027-01-01T10:00 npm run prueba:navegador
// - Desde las 23.30, como si fueran las 22: una corrida que cruza la medianoche vería cambiar el día a mitad de camino.
// Corre el reloj de la tienda, el de su base y el de las pruebas. El del navegador sigue en la hora real.
const Real = Date;
if (!process.env.RELOJ_DESDE) {
  // Lo decide el primer programa y lo heredan los que se abren después: todos corren el reloj lo mismo.
  process.env.RELOJ_DESDE = String(Real.now());
  const [dia, hora] = new Real(Real.now() - 3 * 3_600_000).toISOString().split('T');
  if (hora >= '23:30') process.env.RELOJ ||= `${dia}T22:00`;
}
if (process.env.RELOJ) {
  const corrido = Real.parse(`${process.env.RELOJ}:00-03:00`) - Number(process.env.RELOJ_DESDE);
  if (Number.isNaN(corrido)) throw new Error(`No entiendo RELOJ=${process.env.RELOJ}. Va así: 2027-01-01T10:00.`);
  globalThis.Date = class extends Real {
    constructor(...a) { super(...(a.length ? a : [Real.now() + corrido])); }
    static now() { return Real.now() + corrido; }
  };
}
