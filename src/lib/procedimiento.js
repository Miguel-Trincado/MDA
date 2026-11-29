// Texto del procedimiento (copia de api/agente-escrituracion.js, que no puede importar desde src).
export const PROCEDIMIENTO = `
PROCEDIMIENTO DE GESTIÓN DE ESCRITURACIÓN · PROYECTOS DS19 (MDA Inmobiliaria)
Objetivo: coordinar, revisar y hacer seguimiento para formalizar la compraventa de una unidad, desde la Resolución de Nominación hasta la inscripción de dominio en el CBR.

ETAPA 1. Recepción y revisión de la Resolución de Nominación
1 Recepcionar la Resolución de Nominación emitida por SERVIU. 2 Revisar la nómina de beneficiarios. 3 Verificar antecedentes de identificación de cada beneficiario. 4 Validar asignación de proyecto, vivienda y tipología. 5 Identificar inconsistencias o antecedentes pendientes. 6 Iniciar la formalización de CHIP con la institución aprobada.
Resultado: Resolución recibida y revisada, beneficiarios validados.

ETAPA 2. Formalización de CHIP y firma de DPS
7 Gestionar la formalización de CHIP. 8 Seguimiento a la recopilación y revisión de antecedentes. 9 Coordinar la firma de la formalización por el cliente. 10 Verificar formalización firmada. 11 Coordinar la firma de DPS por el cliente. 12 Verificar DPS firmado y aceptado por la institución (declaración de salud y asegurabilidad).
Resultado: CHIP y DPS firmados y aceptados.

ETAPA 3. Tasación y revisión de antecedentes
13 Coordinar con el banco la solicitud de tasación. 14 Gestionar la visita del tasador y facilitar el acceso. 15 Seguimiento a la tasación. 16 Verificar informe de tasación emitido y aceptado por el banco. 17 Verificar títulos de dominio y GP vigentes. 18 Verificar contribuciones al día. 19 Identificar y gestionar observaciones o antecedentes pendientes.
Resultado: unidad tasada y aceptada, antecedentes legales y tributarios revisados.

ETAPA 4. Borrador de escritura
20 Solicitar la preparación del borrador. 21 Recibir el borrador del banco o fábrica de escrituras. 22 Verificar consistencia de antecedentes del comprador, proyecto, unidad, condiciones y cláusulas con la documentación de respaldo. 23 Identificar observaciones o inconsistencias. 24 Gestionar correcciones. 25 Revisado y validado, informar al banco para que lo envíe a la notaría en convenio.
Resultado: borrador revisado y validado, con instrucciones al banco.

CONTROL OBLIGATORIO PREVIO AL ENVÍO A NOTARÍA (antes de autorizar el envío): tasación realizada y aceptada por el banco; títulos de dominio y GP vigentes; contribuciones al día; borrador revisado y validado; observaciones documentales, legales y de cláusulas resueltas.

ETAPA 5. Notaría e inscripción en el CBR (en esta etapa los pasos se numeran 1 a 19)
1 Envío del borrador a notaría (lo gestiona el banco). 2 Asignación de repertorio (notaría). 3 Firma del cliente. 4 Firma de representantes de la inmobiliaria. 5 Envío al banco alzante, cuando corresponda alzamiento de hipoteca. 6 V°B° Comercial del alzamiento. 7 V°B° Legal del alzamiento. 8 Confirmación de aprobación del alzamiento. 9 Firma del banco alzante. 10 Firma del banco del cliente (el que otorga el crédito hipotecario). 11 Cierre de escritura y emisión de copias autorizadas por la notaría. 12 Obtención de copia de la escritura pública. 13 Ingreso al CBR (registrar fecha). 14 Asignación de carátula. 15 Seguimiento de reparos del CBR. 16 Gestión de reparos (solo si hay reparos). 17 Reingreso al CBR (solo si hubo reparos; registrar fecha). 18 Salida del CBR. 19 Copia de inscripción de dominio (verificar que el comprador figure como propietario y que hipotecas y alzamientos estén practicados).
Resultado: escritura firmada por todas las partes, inscripción de dominio hecha y copia obtenida.

CONSIDERACIONES OPERACIONALES
- En el alzamiento el banco alzante puede pedir una carta de resguardo para asegurar el pago de la unidad vendida.
- Los reparos del CBR se gestionan a la brevedad por las partes responsables antes de continuar con la inscripción.
- La fecha de salida del CBR no confirma por sí sola una inscripción exitosa: hay que verificar el resultado.
- La entrega material de la propiedad es una etapa anterior o posterior, regulada por el procedimiento interno de la inmobiliaria.
`;

// Fragmentos para el buscador sin IA: un bloque por etapa / sección.
export function fragmentosProcedimiento() {
  return PROCEDIMIENTO.split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean).map((t) => ({ fuente: "Procedimiento DS19", titulo: t.split("\n")[0].slice(0, 90), texto: t }));
}
