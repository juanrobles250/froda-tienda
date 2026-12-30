// Íconos de la pestaña y del teléfono, a partir del avatar de la marca.
// Uso: node semilla/iconos.mjs <carpeta 01-logos/svg>
import { copyFileSync } from 'node:fs';
import sharp from 'sharp';
const avatar = `${process.argv[2]}/froda-avatar-square-bordo-rosa.svg`;
copyFileSync(avatar, 'public/icono.svg');
for (const n of [180, 192, 512]) await sharp(avatar, { density: 300 }).resize(n, n).png({ palette: true }).toFile(`public/icono-${n}.png`);
