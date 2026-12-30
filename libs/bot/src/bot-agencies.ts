/**
 * Agencias de Gambarte en Bolivia.
 *
 * Tomadas de https://gambarte.com.bo (sección "AGENCIAS EN BOLIVIA") el
 * 29-12-2026. Las agencias de Chile quedan fuera a propósito: el bot atiende a
 * quien envía desde Bolivia.
 *
 * Están aquí como dato estático y no se consultan a la web en cada mensaje: la
 * página no expone una API, raspar HTML en caliente haría que el bot dependiera
 * de que el sitio esté arriba y de que no cambie su maquetación. Si cambian
 * direcciones u horarios, se actualiza este archivo.
 */
export interface Agency {
  /** Nombre tal como aparece en la web. */
  name: string;
  /** Ciudad, tal como la nombraría la persona. Agrupa el menú de agencias. */
  city: string;
  address: string;
  /** Horario; vacío cuando la web no lo publica. */
  hours?: string;
  /** Coordenadas del marcador del mapa de gambarte.com.bo. */
  lat: number;
  lng: number;
  /** Nombre con el que la agencia está registrada en Google Maps. */
  mapsName: string;
  /** Identificador de lugar de Google Maps (Place ID). */
  placeId: string;
}

/**
 * Enlace a la ficha de la agencia en Google Maps.
 *
 * En la web de Gambarte los "Ir a dirección" no son enlaces: son `onclick` que
 * recentran un mapa Leaflet, así que no hay URL que copiar. Pero las agencias sí
 * están registradas en Google Maps, y se buscaron una por una.
 *
 * Hoy se usa sólo como respaldo: si `sendLocation` rechaza el pin, se manda
 * este enlace en texto para que la persona no se quede sin la dirección.
 *
 * Se usa el **Place ID** y no una búsqueda por texto: buscar "Gambarte" a secas
 * devuelve también el *Estadio Feliciano Gambarte* (Argentina) y una *Casa de
 * cambios Gambarte* ajena, así que un cliente podía acabar en el sitio
 * equivocado. Con el id va directo a la ficha correcta, con horario, fotos y
 * "cómo llegar".
 */
export function mapUrl(agency: Agency): string {
  const query = encodeURIComponent(agency.mapsName);
  return `https://www.google.com/maps/search/?api=1&query=${query}&query_place_id=${agency.placeId}`;
}

export const boliviaAgencies: Agency[] = [
  {
    name: 'Oficina Central (La Paz)',
    city: 'La Paz',
    address: 'Calle Mercado N° 1335, Edificio America, PB Oficina 102, Zona Central.',
    lat: -16.498026507579784,
    lng: -68.1331379309858,
    mapsName: 'Gambarte Bolivia S.R.L. Casa Matriz',
    placeId: 'ChIJd4XOg9MhX5ERhRgsYDNzy2Y',
  },
  {
    name: 'Agencia Colón (La Paz)',
    city: 'La Paz',
    address: 'Calle Colón entre Mercado y Camacho, al lado de La Boliviana CIACRUZ.',
    hours: 'Lun a Sáb 08:00–18:00 · Dom 09:00–14:00',
    lat: -16.498348494969,
    lng: -68.13382187331516,
    mapsName: 'Gambarte Agencia Colón',
    placeId: 'ChIJI4xdnO4hX5ERYHPH6XNGfAo',
  },
  {
    // La web se contradice: el listado dice "Calle 4, esquina pasaje 2, local
    // 3080, frente al banco Mercantil, al lado Farmacia Siriri" y el globo del
    // mapa dice "entre calle 2 y 3 frente al Banco BNB N° 80 Local 3". Se
    // conserva el listado, que es la sección de agencias.
    name: 'Agencia 6 de Marzo (El Alto)',
    city: 'El Alto',
    address:
      'Av. 6 de Marzo, Calle 4, esquina pasaje 2, local 3080, frente al banco Mercantil, al lado Farmacia Siriri.',
    hours: 'Lun a Sáb 08:00–18:00',
    lat: -16.50624829495168,
    lng: -68.1634527868091,
    mapsName: 'Gambarte Agencia El Alto',
    placeId: 'ChIJk3hQzpnfXpERSW0aOkH_yXk',
  },
  {
    name: 'Agencia Oruro',
    city: 'Oruro',
    address:
      'Calle Adolfo Mier s/n entre Calle La Plata y Calle Presidente Montes, Banco Fassil, frente a la plaza 10 de Febrero.',
    hours: 'Lun a Sáb 08:00–18:00',
    lat: -17.969190045060653,
    lng: -67.11444102012882,
    mapsName: 'Gambarte Agencia Oruro',
    placeId: 'ChIJPzu_xPCx4pMRFipC__x-KtM',
  },
  {
    name: 'Agencia Yapacaní (Santa Cruz)',
    city: 'Yapacaní',
    address: 'Zona Central, Barrio Avaroa, Calle Libertad N° 237.',
    hours: 'Lun a Sáb 08:00–18:00',
    lat: -17.401816059119977,
    lng: -63.883027744470155,
    mapsName: 'Gambarte Agencia Yapacani',
    placeId: 'ChIJF1bm65bB75MR5-0TBAiQ4hU',
  },
  {
    name: 'Agencia Cochabamba',
    city: 'Cochabamba',
    address: 'Calle Esteban Arze entre Jordán y Calama, Galería Villarroel of. N° 38.',
    hours: 'Lun a Sáb 08:00–18:00',
    lat: -17.395193426720773,
    lng: -66.15603145767062,
    mapsName: 'Agencia Cochabamba - Gambarte Bolivia SRL',
    placeId: 'ChIJAQXYEO9z45MRYxwq04OxH1A',
  },
  {
    name: 'Agencia Uyuni (Potosí)',
    city: 'Uyuni',
    address: 'Avenida Potosí N° 28 entre Arce y Bolívar, Zona Central.',
    hours: 'Lun a Sáb 08:00–18:00 · Dom 09:00–14:00',
    lat: -20.46345937283308,
    lng: -66.82478623170225,
    mapsName: 'Gambarte Agencia Uyuni',
    placeId: 'ChIJJWT2bN67_5MRuWTS8-g6_ZQ',
  },
  {
    name: 'Agencia Santa Cruz',
    city: 'Santa Cruz',
    address: 'Calle 24 de Septiembre, esquina Florida, Galería Martel oficina N° 6.',
    hours: 'Lun a Sáb 08:00–18:00',
    lat: -17.781518078782835,
    lng: -63.18185837301187,
    mapsName: 'Gambarte Agencia Santa Cruz',
    placeId: 'ChIJGTjcfwrp8ZMR4-I3AouTOi8',
  },
  {
    name: 'Agencia Sucre (Chuquisaca)',
    city: 'Sucre',
    address: 'Calle España N° 113, Zona Central.',
    hours: 'Lun a Sáb 08:00–18:00',
    lat: -19.046410321705665,
    lng: -65.25769891534125,
    mapsName: 'Gambarte Agencia Sucre',
    placeId: 'ChIJTz7dvhzP-5MRQDn4KiYOGHY',
  },
];


/**
 * Ciudades con agencia, en el orden en que se ofrecen.
 *
 * El orden es por volumen esperado de consultas, no alfabético: quien escribe
 * desde La Paz o Santa Cruz debería encontrar su ciudad en la primera línea.
 * Se agrupa por **ciudad** y no por departamento a propósito: por departamento
 * serían 6 opciones en vez de 8, pero La Paz cargaría con tres agencias
 * (Central, Colón y 6 de Marzo) obligando a un segundo nivel de menú, y nadie
 * en El Alto piensa "departamento de La Paz" cuando busca una oficina.
 */
export const AGENCY_CITIES = [
  'La Paz',
  'El Alto',
  'Santa Cruz',
  'Cochabamba',
  'Oruro',
  'Sucre',
  'Uyuni',
  'Yapacaní',
] as const;

export type AgencyCity = (typeof AGENCY_CITIES)[number];

/** Agencias de una ciudad, en el orden en que están declaradas. */
export function agenciesByCity(city: string, agencies: Agency[] = boliviaAgencies): Agency[] {
  return agencies.filter((agency) => agency.city === city);
}

/**
 * Nombres alternativos con los que la gente escribe cada ciudad: abreviaturas
 * de uso corriente y el departamento, cuando se confunde con la ciudad.
 */
const CITY_ALIASES: Record<AgencyCity, string[]> = {
  'La Paz': ['lapaz', 'lpz', 'nuestra senora de la paz'],
  'El Alto': ['alto', 'elalto', '6 de marzo', 'seis de marzo'],
  'Santa Cruz': ['santacruz', 'scz', 'santa cruz de la sierra'],
  Cochabamba: ['cocha', 'cbba', 'cbb'],
  Oruro: [],
  Sucre: ['chuquisaca'],
  Uyuni: ['potosi'],
  Yapacaní: ['yapacani'],
};

/** Quita tildes, signos y espacios para comparar lo que escribió la persona. */
const flatten = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/**
 * Resuelve la ciudad desde el número de la lista **o** desde el nombre escrito.
 *
 * Acepta las dos formas porque quien ya sabe su ciudad no debería tener que
 * leer una lista para encontrar su número: "4", "Cochabamba" y "cocha" llevan
 * al mismo sitio.
 */
export function resolveCity(input: string): AgencyCity | undefined {
  const clean = flatten(input);
  if (!clean) return undefined;

  // Por número de la lista.
  if (/^\d+$/.test(clean)) {
    return AGENCY_CITIES[Number(clean) - 1];
  }

  // Por nombre exacto.
  const exact = AGENCY_CITIES.find((city) => flatten(city) === clean);
  if (exact) return exact;

  // Por alias.
  const byAlias = AGENCY_CITIES.find((city) =>
    CITY_ALIASES[city].some((alias) => flatten(alias) === clean),
  );
  if (byAlias) return byAlias;

  // Por prefijo, para los recortes ("cochab", "santa cru"). Se exige un mínimo
  // de 4 letras y una sola coincidencia: con menos, "s" valdría por Santa Cruz
  // y por Sucre a la vez.
  if (clean.length >= 4) {
    const candidates = AGENCY_CITIES.filter(
      (city) =>
        flatten(city).startsWith(clean) ||
        CITY_ALIASES[city].some((alias) => flatten(alias).startsWith(clean)),
    );
    if (candidates.length === 1) return candidates[0];
  }

  return undefined;
}

/** Menú de ciudades, en dos columnas para que no ocupe ocho líneas. */
export function buildCityMenu(): string {
  const half = Math.ceil(AGENCY_CITIES.length / 2);
  const rows: string[] = [];
  for (let i = 0; i < half; i += 1) {
    const left = `${i + 1}. ${AGENCY_CITIES[i]}`;
    const rightIndex = i + half;
    const right = AGENCY_CITIES[rightIndex]
      ? `${rightIndex + 1}. ${AGENCY_CITIES[rightIndex]}`
      : '';
    // Se rellena a ancho fijo para que la segunda columna quede alineada; en
    // WhatsApp solo cuadra dentro de un bloque monoespaciado.
    rows.push(right ? `${left.padEnd(16)}${right}` : left);
  }

  return (
    '🏢 *Nuestras agencias en Bolivia*\n\n' +
    '¿En qué ciudad estás?\n\n' +
    '```\n' +
    rows.join('\n') +
    '\n```\n' +
    '_Responde con el número o escribe tu ciudad._'
  );
}

/**
 * Detalle de las agencias de una ciudad, para acompañar al pin.
 *
 * El pin ya lleva nombre y dirección, así que aquí va lo único que el pin no
 * muestra: el horario de atención.
 *
 * No se incluye el enlace de Google Maps. WhatsApp le genera una tarjeta de
 * vista previa genérica ("Google Maps · Busca negocios locales…") que no
 * muestra la agencia, empuja el contenido real hacia abajo y deja la URL cruda
 * partida en varias líneas. El enlace sólo aparece como respaldo cuando el pin
 * no se pudo enviar (ver `sendLocation` en evolution-bot-client.ts).
 */
export function buildCityDetail(city: AgencyCity, agencies: Agency[] = boliviaAgencies): string {
  const matches = agenciesByCity(city, agencies);
  const blocks = matches.map((agency) => {
    const lines = [`📍 *${agency.name}*`, agency.address];
    if (agency.hours) lines.push(`🕒 ${agency.hours}`);
    return lines.join('\n');
  });

  const header =
    matches.length > 1
      ? `🏢 *${city}* — ${matches.length} agencias\n\n`
      : `🏢 *${city}*\n\n`;

  return header + blocks.join('\n\n');
}
