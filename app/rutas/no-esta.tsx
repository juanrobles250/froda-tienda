export function loader(): never { throw new Response('No está', { status: 404 }); }
export default function NoEsta() { return null; }
