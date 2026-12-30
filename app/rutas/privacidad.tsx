import type { Route } from './+types/privacidad';

export const meta: Route.MetaFunction = () => [{ title: 'Cómo cuidamos tus datos · FRODA' }];

/** Borrador: antes de publicar lo tiene que revisar un abogado. */
export default function Privacidad() {
  return (
    <div className="pagina texto">
      <h1 className="titulo">Cómo cuidamos tus datos</h1>
      <p className="bajada">Te pedimos solo lo que hace falta para venderte y entregarte la prenda.</p>
      <h2 className="subtitulo">Qué guardamos</h2>
      <p>Tu nombre, mail y teléfono, y la dirección si elegís envío. Si creás una cuenta, también tus pedidos y tu contraseña, que se guarda cifrada. En FRODA vemos que tenés cuenta, con qué mail y desde cuándo; tu contraseña no la puede ver nadie. Cuando pagás, anotamos tu compra con tu nombre y tu teléfono en nuestra lista de clientas, y ahí llevamos lo que quede por pagar o a tu favor.</p>
      <p>Si pedís una cita, tu nombre, tu teléfono y lo que nos cuentes que estás buscando. Lo borramos a los [PLAZO] de la fecha de la cita.</p>
      <p>Si usás el botón de arrepentimiento, lo que escribas ahí, para responderte.</p>
      <p>Para frenar abusos, cuando reservás o pedís una cita también guardamos una huella de tu conexión a internet. No dice quién sos ni dónde estás, y la borramos cuando ya no hace falta.</p>
      <p>No guardamos comprobantes de pago ni datos de tarjetas. No te seguimos ni compartimos tus datos para publicidad.</p>
      <h2 className="subtitulo">Para qué los usamos</h2>
      <p>Para preparar tu pedido, avisarte cómo sigue y responderte si nos escribís. Al servicio que hace el envío le pasamos solo lo necesario para entregarlo.</p>
      <h2 className="subtitulo">Qué deja la tienda en tu teléfono</h2>
      <p>Lo que sumaste a la bolsa, un número para encontrar tu pedido si se corta internet al confirmar, si ya viste la animación del logo y, cuando entrás a tu cuenta, tu sesión. Nada más.</p>
      <h2 className="subtitulo">Tus derechos</h2>
      <p>Podés pedirnos que te mostremos, corrijamos o borremos tus datos. Si tenés cuenta, la podés borrar vos desde ahí. Los pedidos ya hechos quedan sin tu nombre por el tiempo que exige la ley. Si reservaste y no pagaste, borramos los datos de ese pedido a los [PLAZO].</p>
      <p>Responsable de los datos: [RAZÓN SOCIAL], [DOMICILIO LEGAL], [MAIL DE ATENCIÓN].</p>
      <p>La Agencia de Acceso a la Información Pública, órgano de control de la Ley 25.326, atiende las denuncias y los reclamos por incumplimiento de las normas de protección de datos personales.</p>
    </div>
  );
}
