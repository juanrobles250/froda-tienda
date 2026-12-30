import 'react';

declare module 'react' {
  // Botones que abren y cierran paneles sin programa. React los pasa tal cual.
  interface ButtonHTMLAttributes<T> { command?: 'show-modal' | 'close'; commandfor?: string }
  interface CSSProperties { [variable: `--${string}`]: string | number | undefined }
}
