import { useState } from 'react';
import { Campo } from './campos.tsx';

/** La contraseña se puede mostrar: escribir a ciegas en un teléfono es la causa más común de error. */
export function CampoClave({ nueva = false, error }: { nueva?: boolean; error?: string | undefined }) {
  const [ver, setVer] = useState(false);
  return (
    <div className="campo-clave">
      <Campo nombre="clave" rotulo="Contraseña" type={ver ? 'text' : 'password'} autoComplete={nueva ? 'new-password' : 'current-password'} autoCapitalize="none" spellCheck={false} maxLength={200} error={error}
        {...(nueva ? { ayuda: 'Diez caracteres o más. Puede ser una frase.' } : {})} />
      <button type="button" className="texto-boton" aria-pressed={ver} onClick={() => setVer(!ver)}>{ver ? 'Ocultar' : 'Mostrar'}</button>
    </div>
  );
}
