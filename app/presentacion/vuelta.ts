// El stock, como se lo dejó: al volver de una ficha siguen los mismos filtros. Sirve para completar muchas prendas seguidas.
let ultima = '';
export const recordarStock = (busqueda: string): void => { ultima = busqueda; };
export const volverAlStock = (): string => `/panel/prendas${ultima}`;
