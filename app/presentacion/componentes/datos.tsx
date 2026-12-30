import { Fragment, type ReactNode } from 'react';

/** Datos cortos en un renglón, separados por un punto. Si no entran, se corta entre uno y otro, nunca al medio. */
export const Datos = ({ de }: { de: ReactNode[] }) => de.filter(Boolean).map((x, i, todos) => <Fragment key={i}>{i > 0 && ' '}<span className="dato">{x}{i < todos.length - 1 && '\u00A0·'}</span></Fragment>);
