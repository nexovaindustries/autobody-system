import { VehicleZone, Subcomponent } from '@autobody/shared';
import type { CategoriaPieza } from '@/lib/baremo';
import { ZONAS_PESADOS } from './vehicleZonesPesados';

export type TipoVehiculo = 'LIVIANO' | 'VAN' | 'TRACTO' | 'BUS' | 'CAMION';
export const TIPOS_VEHICULO: { id: TipoVehiculo; label: string }[] = [
  { id: 'LIVIANO', label: 'Auto / Camioneta' },
  { id: 'VAN', label: 'Van / Minivan' },
  { id: 'TRACTO', label: 'Tracto' },
  { id: 'BUS', label: 'Bus' },
  { id: 'CAMION', label: 'Camión' },
];

/**
 * Catálogo de zonas y piezas para la proforma (autos y camionetas).
 * - view top/front/rear: zonas que se marcan en el diagrama del vehículo.
 * - view extra: zonas sin dibujo (estructura, eléctrico, cabina, ruedas, tolva...),
 *   se eligen desde la lista "Otras zonas".
 * `cat` indica la fila del baremo de horas hombre; los ids de piezas que ya
 * existían se mantienen para no romper proformas antiguas.
 */

const p = (id: string, label: string, cat?: CategoriaPieza): Subcomponent => ({ id, label, ...(cat ? { cat } : {}) });

// Puerta: mismas piezas en las cuatro (el espejo y el cilindro de llave solo en las delanteras)
function puerta(code: string, delantera: boolean, piloto = false): Subcomponent[] {
  return [
    p(`panel-ext-${code}`, 'Panel exterior de puerta', 'puerta'),
    p(`marco-${code}`, 'Marco / Moldura de puerta', 'pieza_pequena'),
    p(`moldura-ext-${code}`, 'Moldura / protector lateral exterior', 'pieza_pequena'),
    p(`barra-impacto-${code}`, 'Barra de protección lateral (interna)', 'refuerzo'),
    p(`manija-ext-${code}`, 'Manija exterior'),
    p(`manija-int-${code}`, 'Manija interior'),
    ...(piloto ? [p(`cilindro-${code}`, 'Cilindro de llave / chapa exterior')] : []),
    p(`cerradura-${code}`, 'Cerradura / Chapas'),
    p(`actuador-seguro-${code}`, 'Actuador de seguro eléctrico', 'electrico'),
    p(`vidrio-${code}`, 'Vidrio / Luna', 'vidrio'),
    p(`canal-luna-${code}`, 'Canal / guía de luna', 'pieza_pequena'),
    p(`elevador-${code}`, 'Mecanismo elevador de luna'),
    p(`motor-luna-${code}`, 'Motor de luna eléctrico', 'electrico'),
    p(`switch-luna-${code}`, 'Botonera / switch de lunas', 'electrico'),
    p(`parlante-${code}`, 'Parlante', 'electrico'),
    p(`cableado-${code}`, 'Arnés / cableado de puerta', 'electrico'),
    p(`bisagra-sup-${code}`, 'Bisagra superior'),
    p(`bisagra-inf-${code}`, 'Bisagra inferior'),
    p(`pernos-bisagra-${code}`, 'Pernos de bisagras', 'tornilleria'),
    p(`limitador-${code}`, 'Limitador / retenedor de puerta'),
    ...(delantera ? [p(`espejo-${code}`, 'Espejo retrovisor lateral')] : []),
    p(`tapizado-${code}`, 'Tapizado interior', 'interior'),
    p(`clips-tapiz-${code}`, 'Clips / grapas de tapizado', 'tornilleria'),
    p(`burletes-${code}`, 'Sellado / Burletes', 'interior'),
  ];
}

function faroDelantero(code: string): Subcomponent[] {
  return [
    p(`conjunto-faro-${code}`, 'Conjunto de faro completo', 'optica'),
    p(`lente-faro-${code}`, 'Lente / Cristal', 'optica'),
    p(`carcasa-faro-${code}`, 'Carcasa / Housing', 'optica'),
    p(`bombilla-${code}`, 'Bombilla / Módulo LED', 'electrico'),
    p(`balastro-${code}`, 'Balastro / módulo xenón o LED', 'electrico'),
    p(`direccional-faro-${code}`, 'Direccional / luz de posición', 'optica'),
    p(`nivelador-faro-${code}`, 'Motor de nivelación del faro', 'electrico'),
    p(`cableado-faro-${code}`, 'Conector / cableado del faro', 'electrico'),
    p(`soporte-faro-${code}`, 'Soporte de montaje'),
    p(`pernos-faro-${code}`, 'Pernos de fijación', 'tornilleria'),
  ];
}

function faroTrasero(code: string): Subcomponent[] {
  return [
    p(`conjunto-faro-${code}`, 'Conjunto de faro trasero completo', 'optica'),
    p(`lente-faro-${code}`, 'Lente / Cristal', 'optica'),
    p(`carcasa-faro-${code}`, 'Carcasa / Housing', 'optica'),
    p(`portafocos-${code}`, 'Portafocos / socket', 'electrico'),
    p(`bombillas-${code}`, 'Bombillas / LED', 'electrico'),
    p(`cableado-faro-${code}`, 'Cableado del faro', 'electrico'),
    p(`empaque-faro-${code}`, 'Empaque / sello', 'interior'),
    p(`soporte-faro-${code}`, 'Soporte de montaje'),
    p(`pernos-faro-${code}`, 'Pernos / tuercas de fijación', 'tornilleria'),
  ];
}

function espejo(code: string): Subcomponent[] {
  return [
    p(`carcasa-espejo-${code}`, 'Carcasa exterior', 'pieza_pequena'),
    p(`tapa-espejo-${code}`, 'Tapa / cubierta pintada', 'pieza_pequena'),
    p(`luna-espejo-${code}`, 'Luna del espejo', 'vidrio'),
    p(`direccional-espejo-${code}`, 'Direccional del espejo', 'optica'),
    p(`motor-espejo-${code}`, 'Motor de ajuste eléctrico', 'electrico'),
    p(`cableado-espejo-${code}`, 'Cableado del espejo', 'electrico'),
    p(`base-espejo-${code}`, 'Base de montaje'),
    p(`pernos-espejo-${code}`, 'Pernos de fijación', 'tornilleria'),
  ];
}

function aletaDelantera(code: string): Subcomponent[] {
  return [
    p(`panel-aleta-${code}`, 'Panel exterior de aleta', 'aleta_delantera'),
    p(`moldura-aleta-${code}`, 'Moldura / Protector', 'pieza_pequena'),
    p(`emblema-aleta-${code}`, 'Emblema lateral', 'pieza_pequena'),
    p(`direccional-lat-${code}`, 'Direccional lateral', 'optica'),
    p(`pasaruedas-${code}`, 'Guardabarros / Pasaruedas', 'pieza_pequena'),
    p(`forro-aleta-${code}`, 'Forro interno de plástico', 'pieza_pequena'),
    p(`soporte-aleta-${code}`, 'Soporte / refuerzo de aleta', 'refuerzo'),
    p(`pernos-aleta-${code}`, 'Pernos de fijación', 'tornilleria'),
    p(`clips-aleta-${code}`, 'Clips / grapas del forro', 'tornilleria'),
  ];
}

function aletaTrasera(code: string): Subcomponent[] {
  return [
    p(`panel-aleta-${code}`, 'Panel exterior de aleta (costado)', 'aleta_trasera'),
    p(`moldura-aleta-${code}`, 'Moldura / Protector', 'pieza_pequena'),
    p(`pasaruedas-${code}`, 'Guardabarros / Pasaruedas', 'pieza_pequena'),
    p(`pasarueda-int-${code}`, 'Pasarueda interior (estructura)', 'estructura'),
    p(`forro-aleta-${code}`, 'Forro interno de plástico', 'pieza_pequena'),
    p(`luna-cuarto-${code}`, 'Vidrio lateral trasero / cuarto', 'vidrio'),
    p(`tapa-combustible-${code}`, 'Tapa de combustible (si aplica)', 'pieza_pequena'),
    p(`pernos-aleta-${code}`, 'Pernos / clips de fijación', 'tornilleria'),
  ];
}

function rueda(code: string, label: string): Subcomponent[] {
  return [
    p(`aro-${code}`, `Aro (rin) ${label}`, 'suspension'),
    p(`llanta-${code}`, `Llanta / neumático ${label}`, 'suspension'),
    p(`amortiguador-${code}`, `Amortiguador ${label}`, 'suspension'),
  ];
}

const ZONAS_LIVIANOS: VehicleZone[] = [
  // ─── VISTA SUPERIOR ───
  {
    id: 'techo',
    label: 'Techo',
    view: 'top',
    subcomponents: [
      p('panel-techo', 'Panel exterior del techo', 'techo'),
      p('refuerzo-techo', 'Arcos / refuerzos del techo', 'estructura'),
      p('riel-techo-izq', 'Riel izquierdo', 'pieza_pequena'),
      p('riel-techo-der', 'Riel derecho', 'pieza_pequena'),
      p('canaleta-techo', 'Canaletas / goteras laterales', 'pieza_pequena'),
      p('barras-techo', 'Barras portaequipaje', 'pieza_pequena'),
      p('antena-techo', 'Antena', 'electrico'),
      p('sunroof-techo', 'Sunroof / quemacocos (vidrio y mecanismo)', 'vidrio'),
      p('tercera-luz', 'Tercera luz de freno', 'optica'),
      p('luz-techo', 'Luz interior de techo', 'electrico'),
      p('cableado-techo', 'Cableado de techo (luces / antena)', 'electrico'),
      p('aislante-techo', 'Aislante acústico', 'interior'),
      p('tapiz-techo', 'Tapizado interior de techo', 'interior'),
      p('clips-techo', 'Clips / grapas del tapiz', 'tornilleria'),
    ],
  },
  {
    id: 'capo',
    label: 'Capó',
    view: 'top',
    subcomponents: [
      p('panel-capo', 'Panel exterior del capó', 'capo_maletero'),
      p('refuerzo-capo', 'Refuerzo interno', 'refuerzo'),
      p('bisagra-capo-izq', 'Bisagra izquierda'),
      p('bisagra-capo-der', 'Bisagra derecha'),
      p('pernos-capo', 'Pernos de bisagras', 'tornilleria'),
      p('amortiguador-capo', 'Amortiguadores / varilla de soporte'),
      p('seguro-capo', 'Seguro / Pestillo'),
      p('cable-apertura-capo', 'Cable de apertura'),
      p('topes-capo', 'Topes de goma', 'tornilleria'),
      p('eyectores-capo', 'Eyectores / aspersores de agua', 'pieza_pequena'),
      p('manguera-eyector', 'Manguera de eyectores', 'pieza_pequena'),
      p('emblema-capo', 'Emblema', 'pieza_pequena'),
      p('moldura-capo', 'Moldura / deflector', 'pieza_pequena'),
      p('burlete-capo', 'Burlete / sello', 'interior'),
      p('aislante-capo', 'Aislante acústico/térmico', 'interior'),
    ],
  },
  {
    id: 'maletero',
    label: 'Maletero / Compuerta trasera',
    view: 'top',
    subcomponents: [
      p('panel-maletero', 'Panel exterior del maletero', 'capo_maletero'),
      p('refuerzo-maletero', 'Refuerzo interno', 'refuerzo'),
      p('bisagra-maletero-izq', 'Bisagra izquierda'),
      p('bisagra-maletero-der', 'Bisagra derecha'),
      p('pernos-maletero', 'Pernos de bisagras', 'tornilleria'),
      p('amortiguador-maletero', 'Amortiguadores de gas / resortes'),
      p('cerradura-maletero', 'Cerradura / Cerrojo'),
      p('actuador-maletero', 'Actuador / cable de apertura', 'electrico'),
      p('spoiler-maletero', 'Spoiler / alerón', 'pieza_pequena'),
      p('limpia-luneta', 'Limpiaparabrisas trasero (motor y brazo)', 'electrico'),
      p('luz-placa', 'Luz de placa', 'electrico'),
      p('portaplaca-tra', 'Portaplaca', 'pieza_pequena'),
      p('cableado-maletero', 'Cableado de la compuerta', 'electrico'),
      p('moldura-maletero', 'Moldura perimetral', 'pieza_pequena'),
      p('emblema-trasero', 'Emblema / Logo trasero', 'pieza_pequena'),
      p('burlete-maletero', 'Burlete / sello', 'interior'),
      p('tapiz-maletero', 'Tapizado / alfombra del maletero', 'interior'),
      p('piso-maletero', 'Piso del maletero', 'estructura'),
    ],
  },
  { id: 'puerta-del-izq', label: 'Puerta Delantera Izquierda (Piloto)', view: 'top', subcomponents: puerta('pdi', true, true) },
  { id: 'puerta-del-der', label: 'Puerta Delantera Derecha (Copiloto)', view: 'top', subcomponents: puerta('pdd', true) },
  { id: 'puerta-tra-izq', label: 'Puerta Trasera Izquierda', view: 'top', subcomponents: puerta('pti', false) },
  { id: 'puerta-tra-der', label: 'Puerta Trasera Derecha', view: 'top', subcomponents: puerta('ptd', false) },
  { id: 'aleta-del-izq', label: 'Aleta Delantera Izquierda', view: 'top', subcomponents: aletaDelantera('di') },
  { id: 'aleta-del-der', label: 'Aleta Delantera Derecha', view: 'top', subcomponents: aletaDelantera('dd') },
  { id: 'aleta-tra-izq', label: 'Aleta Trasera Izquierda', view: 'top', subcomponents: aletaTrasera('ti') },
  { id: 'aleta-tra-der', label: 'Aleta Trasera Derecha', view: 'top', subcomponents: aletaTrasera('td') },

  // ─── VISTA FRONTAL ───
  {
    id: 'bumper-del',
    label: 'Parachoque Delantero',
    view: 'front',
    subcomponents: [
      p('cuerpo-bumper-del', 'Cuerpo principal del bumper', 'parachoques'),
      p('spoiler-del', 'Spoiler inferior / Respón', 'pieza_pequena'),
      p('moldura-bumper-del-izq', 'Moldura izquierda', 'pieza_pequena'),
      p('moldura-bumper-del-der', 'Moldura derecha', 'pieza_pequena'),
      p('alma-bumper-del', 'Alma / viga de impacto', 'refuerzo'),
      p('absorbedor-del', 'Absorbedor de impacto (espuma)', 'pieza_pequena'),
      p('soporte-bumper-del', 'Soporte interno (refuerzo)', 'refuerzo'),
      p('guias-bumper-del', 'Guías / soportes laterales', 'pieza_pequena'),
      p('rejilla-bumper-del', 'Rejilla integrada', 'pieza_pequena'),
      p('neblinero-del-izq', 'Faro neblinero izquierdo', 'optica'),
      p('neblinero-del-der', 'Faro neblinero derecho', 'optica'),
      p('marco-neblinero', 'Marcos / rejillas de neblineros', 'pieza_pequena'),
      p('sensor-park-del', 'Sensor de aparcamiento', 'electrico'),
      p('lavafaros', 'Lavafaros', 'pieza_pequena'),
      p('cableado-bumper-del', 'Cableado (neblineros / sensores)', 'electrico'),
      p('tapa-remolque-del', 'Tapa de gancho de remolque', 'pieza_pequena'),
      p('portaplaca-del', 'Portaplaca delantero', 'pieza_pequena'),
      p('emblema-frontal', 'Emblema / Logo frontal', 'pieza_pequena'),
      p('pernos-bumper-del', 'Pernos y tornillos', 'tornilleria'),
      p('clips-bumper-del', 'Clips / grapas', 'tornilleria'),
    ],
  },
  {
    id: 'grille',
    label: 'Rejilla / Parrilla (Grille)',
    view: 'front',
    subcomponents: [
      p('grille-central', 'Rejilla central', 'pieza_pequena'),
      p('grille-inferior', 'Rejilla inferior', 'pieza_pequena'),
      p('moldura-grille', 'Marco / Moldura de rejilla', 'pieza_pequena'),
      p('emblema-grille', 'Emblema de la rejilla', 'pieza_pequena'),
      p('sensor-radar', 'Sensor / radar frontal (ADAS)', 'electrico'),
      p('camara-frontal', 'Cámara frontal', 'electrico'),
      p('clips-grille', 'Clips / soportes de rejilla', 'tornilleria'),
    ],
  },
  { id: 'faro-del-izq', label: 'Faro Delantero Izquierdo', view: 'front', subcomponents: faroDelantero('di') },
  { id: 'faro-del-der', label: 'Faro Delantero Derecho', view: 'front', subcomponents: faroDelantero('dd') },
  { id: 'espejo-izq', label: 'Espejo Retrovisor Izquierdo', view: 'front', subcomponents: espejo('izq') },
  { id: 'espejo-der', label: 'Espejo Retrovisor Derecho', view: 'front', subcomponents: espejo('der') },

  // ─── VISTA TRASERA ───
  {
    id: 'bumper-tra',
    label: 'Parachoque Trasero',
    view: 'rear',
    subcomponents: [
      p('cuerpo-bumper-tra', 'Cuerpo principal del bumper', 'parachoques'),
      p('spoiler-tra', 'Spoiler inferior / difusor', 'pieza_pequena'),
      p('moldura-bumper-tra-izq', 'Moldura izquierda', 'pieza_pequena'),
      p('moldura-bumper-tra-der', 'Moldura derecha', 'pieza_pequena'),
      p('alma-bumper-tra', 'Alma / viga de impacto', 'refuerzo'),
      p('absorbedor-tra', 'Absorbedor de impacto (espuma)', 'pieza_pequena'),
      p('soporte-bumper-tra', 'Soporte interno (refuerzo)', 'refuerzo'),
      p('guias-bumper-tra', 'Guías / soportes laterales', 'pieza_pequena'),
      p('reflectivos-tra', 'Catadióptricos / reflectivos', 'optica'),
      p('neblinero-tra', 'Neblinero / luz de retroceso', 'optica'),
      p('sensor-park-tra', 'Sensor de aparcamiento', 'electrico'),
      p('camara-tra', 'Cámara de retroceso', 'electrico'),
      p('cableado-bumper-tra', 'Cableado (sensores / cámara / luces)', 'electrico'),
      p('tiro-arrastre', 'Enganche / tiro de arrastre'),
      p('pernos-bumper-tra', 'Pernos y tornillos', 'tornilleria'),
      p('clips-bumper-tra', 'Clips / grapas', 'tornilleria'),
    ],
  },
  { id: 'faro-tra-izq', label: 'Faro Trasero Izquierdo', view: 'rear', subcomponents: faroTrasero('ti') },
  { id: 'faro-tra-der', label: 'Faro Trasero Derecho', view: 'rear', subcomponents: faroTrasero('td') },

  // ─── OTRAS ZONAS (sin dibujo) ───
  {
    id: 'vidrios',
    label: 'Parabrisas, vidrios y limpiaparabrisas',
    view: 'extra',
    subcomponents: [
      p('parabrisas', 'Parabrisas', 'vidrio'),
      p('luneta', 'Luneta / vidrio trasero', 'vidrio'),
      p('moldura-parabrisas', 'Moldura del parabrisas', 'pieza_pequena'),
      p('uretano', 'Uretano / sellador de vidrios', 'tornilleria'),
      p('sensor-lluvia', 'Sensor de lluvia / luz', 'electrico'),
      p('camara-parabrisas', 'Cámara / sensor en parabrisas (ADAS)', 'electrico'),
      p('plumillas', 'Plumillas', 'tornilleria'),
      p('brazos-limpia', 'Brazos limpiaparabrisas', 'pieza_pequena'),
      p('motor-limpia', 'Motor limpiaparabrisas', 'electrico'),
      p('varillaje-limpia', 'Varillaje / mecanismo del limpiaparabrisas'),
      p('cowl', 'Rejilla / bandeja de agua (cowl)', 'pieza_pequena'),
      p('tanque-lavaparabrisas', 'Depósito de agua lavaparabrisas', 'pieza_pequena'),
      p('bomba-lavaparabrisas', 'Bomba de agua lavaparabrisas', 'electrico'),
      p('mangueras-lavaparabrisas', 'Mangueras del lavaparabrisas', 'pieza_pequena'),
    ],
  },
  {
    id: 'frente-estructura',
    label: 'Frente / Estructura delantera',
    view: 'extra',
    subcomponents: [
      p('soporte-radiador', 'Soporte de radiador (frontal / costilla)', 'estructura'),
      p('travesano-sup', 'Travesaño superior del frente', 'estructura'),
      p('travesano-inf', 'Travesaño inferior del frente', 'estructura'),
      p('larguero-del-izq', 'Larguero delantero izquierdo', 'estructura'),
      p('larguero-del-der', 'Larguero delantero derecho', 'estructura'),
      p('punta-chasis-izq', 'Punta de chasis izquierda', 'estructura'),
      p('punta-chasis-der', 'Punta de chasis derecha', 'estructura'),
      p('torre-amort-izq', 'Torre de amortiguador izquierda', 'estructura'),
      p('torre-amort-der', 'Torre de amortiguador derecha', 'estructura'),
      p('guardafango-int-izq', 'Guardafango interior izquierdo', 'estructura'),
      p('guardafango-int-der', 'Guardafango interior derecho', 'estructura'),
      p('cortafuego', 'Panel cortafuego / tablero exterior', 'estructura'),
      p('bocina', 'Bocina / claxon', 'electrico'),
      p('pernos-frente', 'Pernos / tornillería del frente', 'tornilleria'),
    ],
  },
  {
    id: 'enfriamiento',
    label: 'Enfriamiento y aire acondicionado',
    view: 'extra',
    subcomponents: [
      p('radiador', 'Radiador', 'enfriamiento'),
      p('condensador', 'Condensador de A/C', 'enfriamiento'),
      p('electroventilador', 'Electroventilador', 'enfriamiento'),
      p('intercooler', 'Intercooler (si aplica)', 'enfriamiento'),
      p('deposito-refrigerante', 'Depósito de refrigerante', 'pieza_pequena'),
      p('mangueras-radiador', 'Mangueras del radiador', 'pieza_pequena'),
      p('refrigerante', 'Refrigerante (relleno)', 'tornilleria'),
      p('canerias-ac', 'Cañerías de A/C', 'enfriamiento'),
      p('carga-gas-ac', 'Vacío y carga de gas A/C', 'enfriamiento'),
      p('deflectores-radiador', 'Deflectores / ductos de aire', 'pieza_pequena'),
    ],
  },
  {
    id: 'electrico',
    label: 'Sistema eléctrico',
    view: 'extra',
    subcomponents: [
      p('caja-fusibles-motor', 'Caja de fusibles del motor', 'electrico'),
      p('caja-fusibles-cabina', 'Caja de fusibles de cabina', 'electrico'),
      p('fusibles', 'Fusibles', 'tornilleria'),
      p('reles', 'Relés', 'electrico'),
      p('arnes-motor', 'Arnés principal del motor', 'electrico'),
      p('arnes-luces-del', 'Arnés de luces delanteras', 'electrico'),
      p('arnes-luces-tra', 'Arnés de luces traseras', 'electrico'),
      p('arnes-carroceria', 'Arnés de carrocería / piso', 'electrico'),
      p('conectores', 'Conectores / terminales', 'tornilleria'),
      p('bateria', 'Batería', 'electrico'),
      p('cables-bateria', 'Cables y bornes de batería', 'electrico'),
      p('bandeja-bateria', 'Bandeja / soporte de batería', 'pieza_pequena'),
      p('sensores-impacto', 'Sensores de impacto (airbag)', 'electrico'),
      p('modulo-airbag', 'Módulo / computadora de airbag', 'seguridad_pasiva'),
      p('escaneo', 'Escaneo y borrado de códigos', 'electrico'),
    ],
  },
  {
    id: 'cabina',
    label: 'Interior / Cabina',
    view: 'extra',
    subcomponents: [
      p('tablero', 'Tablero', 'interior'),
      p('panel-instrumentos', 'Panel de instrumentos', 'electrico'),
      p('airbag-conductor', 'Airbag del conductor (timón)', 'seguridad_pasiva'),
      p('airbag-pasajero', 'Airbag del pasajero (tablero)', 'seguridad_pasiva'),
      p('airbags-laterales', 'Airbags laterales / de cortina', 'seguridad_pasiva'),
      p('airbag-rodilla', 'Airbag de rodilla', 'seguridad_pasiva'),
      p('cinturones', 'Cinturones de seguridad / pretensores', 'seguridad_pasiva'),
      p('timon', 'Timón (volante)', 'interior'),
      p('columna-direccion', 'Columna de dirección', 'suspension'),
      p('asientos', 'Asientos', 'interior'),
      p('consola', 'Consola central', 'interior'),
      p('alfombra', 'Alfombra / piso de cabina', 'interior'),
      p('tapiz-parantes', 'Tapizado de parantes', 'interior'),
      p('parasoles', 'Parasoles', 'interior'),
      p('espejo-interior', 'Espejo retrovisor interior', 'pieza_pequena'),
      p('manijas-techo', 'Manijas interiores de techo', 'tornilleria'),
    ],
  },
  {
    id: 'estructura-lateral',
    label: 'Estructura lateral y piso',
    view: 'extra',
    subcomponents: [
      p('parante-a-izq', 'Parante A izquierdo', 'estructura'),
      p('parante-a-der', 'Parante A derecho', 'estructura'),
      p('parante-b-izq', 'Parante B izquierdo', 'estructura'),
      p('parante-b-der', 'Parante B derecho', 'estructura'),
      p('parante-c-izq', 'Parante C izquierdo', 'estructura'),
      p('parante-c-der', 'Parante C derecho', 'estructura'),
      p('zocalo-izq', 'Zócalo izquierdo', 'estructura'),
      p('zocalo-der', 'Zócalo derecho', 'estructura'),
      p('estribo-izq', 'Estribo izquierdo', 'pieza_pequena'),
      p('estribo-der', 'Estribo derecho', 'pieza_pequena'),
      p('piso-cabina', 'Piso de cabina', 'estructura'),
      p('piso-trasero', 'Piso trasero', 'estructura'),
      p('larguero-tra-izq', 'Larguero trasero izquierdo', 'estructura'),
      p('larguero-tra-der', 'Larguero trasero derecho', 'estructura'),
      p('panel-trasero', 'Panel trasero (posterior)', 'estructura'),
      p('travesanos-piso', 'Travesaños de piso', 'estructura'),
      p('medicion-carroceria', 'Medición / tiro en banco de carrocería', 'estructura'),
    ],
  },
  {
    id: 'ruedas',
    label: 'Ruedas y suspensión',
    view: 'extra',
    subcomponents: [
      ...rueda('di', 'delantero izquierdo'),
      ...rueda('dd', 'delantero derecho'),
      ...rueda('ti', 'trasero izquierdo'),
      ...rueda('td', 'trasero derecho'),
      p('tapas-aro', 'Copas / tapas de aro', 'tornilleria'),
      p('pernos-rueda', 'Pernos / tuercas de rueda', 'tornilleria'),
      p('sensor-tpms', 'Válvula / sensor de presión (TPMS)', 'electrico'),
      p('brazo-suspension', 'Brazo de suspensión / trapecio', 'suspension'),
      p('mangueta', 'Mangueta', 'suspension'),
      p('rotula', 'Rótula', 'suspension'),
      p('terminal-direccion', 'Terminal / barra de dirección', 'suspension'),
      p('barra-estabilizadora', 'Barra estabilizadora', 'suspension'),
      p('ballestas', 'Muelles / ballestas (camioneta)', 'suspension'),
      p('puente-trasero', 'Eje / puente trasero', 'suspension'),
      p('alineamiento', 'Alineamiento', 'suspension'),
      p('balanceo', 'Balanceo', 'tornilleria'),
    ],
  },
  {
    id: 'tolva',
    label: 'Tolva / Caja de carga (camioneta)',
    view: 'extra',
    subcomponents: [
      p('tolva-completa', 'Tolva completa', 'tolva'),
      p('tolva-lateral-izq', 'Pared lateral izquierda de tolva', 'tolva'),
      p('tolva-lateral-der', 'Pared lateral derecha de tolva', 'tolva'),
      p('tolva-frontal', 'Pared frontal de tolva', 'tolva'),
      p('tolva-piso', 'Piso de tolva', 'tolva'),
      p('compuerta-tolva', 'Compuerta trasera (tailgate)', 'capo_maletero'),
      p('bisagras-compuerta', 'Bisagras de compuerta'),
      p('cables-compuerta', 'Cables / cadenas de compuerta'),
      p('cerradura-compuerta', 'Cerradura y manija de compuerta'),
      p('guardafango-tolva', 'Guardafangos de tolva', 'pieza_pequena'),
      p('bedliner', 'Protector de tolva (bedliner)', 'interior'),
      p('roll-bar', 'Barra antivuelco (roll bar)', 'pieza_pequena'),
      p('cubretolva', 'Cubretolva / tapa', 'pieza_pequena'),
      p('ganchos-amarre', 'Ganchos de amarre', 'tornilleria'),
      p('luces-tolva', 'Luces de tolva / tercera luz', 'electrico'),
      p('pernos-tolva', 'Pernos de tolva a chasis', 'tornilleria'),
    ],
  },
  {
    id: 'chasis',
    label: 'Chasis (camioneta / SUV)',
    view: 'extra',
    subcomponents: [
      p('chasis-larguero-izq', 'Larguero de chasis izquierdo', 'estructura'),
      p('chasis-larguero-der', 'Larguero de chasis derecho', 'estructura'),
      p('chasis-travesanos', 'Travesaños del chasis', 'estructura'),
      p('soportes-cabina', 'Soportes / tacos de cabina', 'refuerzo'),
      p('soportes-tolva', 'Soportes de tolva', 'refuerzo'),
      p('defensa-chasis', 'Defensa / parachoque de chasis', 'refuerzo'),
      p('ganchos-remolque', 'Ganchos de remolque', 'pieza_pequena'),
      p('protector-carter', 'Protector de cárter', 'pieza_pequena'),
      p('tanque-combustible', 'Tanque de combustible y soportes', 'enfriamiento'),
      p('pernos-chasis', 'Pernos del chasis', 'tornilleria'),
    ],
  },
];

export const VEHICLE_ZONES_CONFIG: VehicleZone[] = [...ZONAS_LIVIANOS, ...ZONAS_PESADOS];

export const ZONE_BY_ID = Object.fromEntries(VEHICLE_ZONES_CONFIG.map(z => [z.id, z]));

/** Zonas que se eligen de lista (sin diagrama) para un tipo de vehículo. */
export const zonasDeLista = (tipo: TipoVehiculo) =>
  VEHICLE_ZONES_CONFIG.filter(z => z.view === 'extra' && (z.vehiculo ?? 'LIVIANO') === tipo);
export const ZONES_BY_VIEW = {
  top: VEHICLE_ZONES_CONFIG.filter(z => z.view === 'top'),
  front: VEHICLE_ZONES_CONFIG.filter(z => z.view === 'front'),
  rear: VEHICLE_ZONES_CONFIG.filter(z => z.view === 'rear'),
  extra: VEHICLE_ZONES_CONFIG.filter(z => z.view === 'extra' && (z.vehiculo ?? 'LIVIANO') === 'LIVIANO'),
};

/** Paños declarados por pieza (hojas de taller): mandan sobre los de la categoría. */
export const PANOS_POR_PIEZA: Record<string, number> = {
  // Autos y camionetas (hoja de taller): parante A medio paño, zócalo un paño
  'parante-a-izq': 0.5, 'parante-a-der': 0.5, 'zocalo-izq': 1, 'zocalo-der': 1,
  ...Object.fromEntries(VEHICLE_ZONES_CONFIG.flatMap(z => z.subcomponents.filter(s => s.panos !== undefined).map(s => [s.id, s.panos as number]))),
};

/** Categoría del baremo declarada en el catálogo para cada pieza (por id). */
export const CATEGORIA_POR_PIEZA: Record<string, string> = Object.fromEntries(
  VEHICLE_ZONES_CONFIG.flatMap(z => z.subcomponents.filter(s => (s as any).cat).map(s => [s.id, (s as any).cat as string]))
);
